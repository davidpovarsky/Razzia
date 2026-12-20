import { createServer } from "node:http"
import { verify, safeId } from "./protocol.mjs"
import {
  crispEvents,
  metaEvents,
  resendEvents,
  createEchoTracker,
} from "./ingress.mjs"
import { reply } from "./knowledge.mjs"
import { createNativeChat } from "./native-chat.mjs"
import { timingSafeEqual, randomUUID } from "node:crypto"
const strict = (o, keys) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).every((k) => keys.includes(k))
function same(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length <= 256 &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
async function rawBody(req, max) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length

    if (size > max) {
      throw Error("oversized")
    }

    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}
function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Referrer-Policy": "no-referrer",
  })
  res.end(JSON.stringify(data))
}

export function createSupportServer({
  runtime,
  store,
  alerts,
  keys,
  crisp = {},
  meta = {},
  resend = {},
  send = {},
  retention = {},
  clock = Date.now,
}) {
  const nativeChat = createNativeChat(runtime)
  const echoTracker = createEchoTracker({ clock })
  const sendReply = async (channel, actor, text, rich) => {
    if (channel === "web") {
      echoTracker.remember({ actor, content: text })
    }

    return Boolean(
      await send[channel]?.(actor, text, {
        ...(channel === "web" && rich ? { picker:rich.picker, carousel:rich.carousel } : {}),
        onSent: (info) => {
          if (channel === "web") {
            echoTracker.remember(info)
          }
        },
      }),
    )
  }

  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 5000, maxHeaderSize: 8192 },
    async (req, res) => {
      try {
        const url = new URL(req.url, "http://localhost"),
          path = url.pathname

        if (req.method === "GET" && path === "/health") {
          return json(res, 200, {
            status: "ok",
            channels: {
              web: runtime.enabled("web"),
              whatsapp: runtime.enabled("whatsapp"),
              voice: runtime.enabled("voice"),
            },
            ...(runtime.publicCrisp ? { publicCrisp: true } : {}),
            alerts: {
              email: Boolean(resend.enabled),
              whatsapp: Boolean(meta.enabled),
            },
          })
        }

        if (req.method === "GET" && path === "/webhooks/whatsapp") {
          const challenge = url.searchParams.get("hub.challenge")

          if (
            meta.enabled === true &&
            url.searchParams.get("hub.mode") === "subscribe" &&
            same(url.searchParams.get("hub.verify_token"), meta.verifyToken) &&
            /^\d{1,64}$/.test(challenge ?? "")
          ) {
            res.writeHead(200, {
              "Content-Type": "text/plain",
              "Cache-Control": "no-store",
            })

            return res.end(challenge)
          }

          return json(res, 404, { error: "not-found" })
        }

        if (req.method !== "POST" || url.search) {
          return json(res, 404, { error: "not-found" })
        }

        const web =
          path === "/webhooks/crisp" ||
          path === "/webhooks/whatsapp" ||
          path === "/webhooks/resend"
        let max = 16384

        if (path === "/internal/voice/turn") {
          max = 300000
        } else if (web) {
          max = 262144
        }

        if (Number(req.headers["content-length"] ?? 0) > max) {
          return json(res, 413, { error: "too-large" })
        }

        const raw = await rawBody(req, max)

        if (web) {
          let events = undefined

          if (path.endsWith("crisp")) {
            events = crispEvents(raw, req.headers, {
              config: crisp,
              now: clock(),
              isBotEcho: (info) => echoTracker.isEcho(info),
            })
          } else if (path.endsWith("resend")) {
            events = resendEvents(raw, req.headers, {
              config: resend,
              now: clock(),
            })
          } else {
            events = metaEvents(raw, req.headers, {
              config: meta,
              now: clock(),
            })
          }

          if (events === null) {
            return json(res, 403, { error: "forbidden" })
          }

          for (const e of events) {
            if (e.kind === "receipt") {
              alerts.receipt({ ...e, providerAuthenticated: true })
            } else if (!runtime.enabled(e.channel)) {
              continue
            } else if (e.kind === "takeover") {
              if (e.channel === "web") {
                runtime.publicCrisp?.markOperator(e.actor)
              }
              store.takeover(e.channel, e.actor)
            } else if (e.kind === "unsupported") {
              if (!runtime.usesPublicCrisp?.(e.channel, e.actor)) {
                store.saveContact(e.channel, e.actor)
                store.intake(e.channel, e.actor, "unsupported_attachment")
              }
              store.enqueue({
                kind: "unsupported",
                channel: e.channel,
                actor: e.actor,
                eventId: e.eventId ?? randomUUID(),
                lang: e.lang ?? null,
              })
            } else if (e.kind === "message" && !store.enqueue(e)) {
              return json(res, 503, { error: "intake-busy" })
            }
          }

          return json(res, 200, { received: true })
        }

        let role = null

        if (path.startsWith("/internal/voice/")) {
          role = "gateway"
        } else if (
          path.startsWith("/internal/operator/") ||
          path === "/operator/privacy/export" ||
          path === "/operator/privacy/delete"
        ) {
          role = "operator"
        } else if (
          path === "/internal/issue" ||
          path === "/internal/customer-intake" ||
          [
            "/internal/native/state",
            "/internal/native/turn",
            "/internal/native/handoff",
            "/internal/native/end",
          ].includes(path)
        ) {
          role = "site"
        }

        if (
          !role ||
          !verify(keys[role], {
            role,
            path,
            raw,
            headers: req.headers,
            consume: (n, ts) => store.nonce(n, ts),
            now: clock(),
          })
        ) {
          return json(res, 404, { error: "not-found" })
        }

        let body = undefined

        try {
          body = JSON.parse(raw)
        } catch {
          return json(res, 400, { error: "invalid-request" })
        }

        if (path.startsWith("/internal/native/")) {
          if (!runtime.enabled("native")) {
            return json(res, 404, { error: "not-found" })
          }

          const action = path.slice("/internal/native/".length)
          const fields =
            action === "turn"
              ? [
                  "accountId",
                  "gameId",
                  "eventId",
                  "text",
                  "lang",
                  "navigationTargetIds",
                ]
              : ["accountId", "gameId"]

          if (
            !strict(body, fields) ||
            !safeId(body.accountId) ||
            !safeId(body.gameId)
          ) {
            return json(res, 400, { error: "invalid-request" })
          }

          const disconnected = new AbortController()
          res.once("close", () => disconnected.abort())
          const signal = AbortSignal.any([
            disconnected.signal,
            AbortSignal.timeout(13000),
          ])

          if (action !== "turn") {
            return json(res, 200, await nativeChat[action](body, { signal }))
          }

          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Accel-Buffering": "no",
          })
          const emit = (event, data) => {
            if (!signal.aborted && !res.destroyed) {
              res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            }
          }
          const answer = await nativeChat.turn(body, {
            signal,
            onProgress: (kind) => emit("progress", { kind }),
          })
          emit("answer", answer)

          return res.end()
        }

        if (
          path === "/internal/issue" &&
          strict(body, ["accountId", "gameId", "channel"])
        ) {
          return json(res, 200, await runtime.issue(body))
        }

        if (
          path === "/internal/customer-intake" &&
          strict(body, ["accountId", "gameId", "reason"]) &&
          safeId(body.accountId) &&
          safeId(body.gameId) &&
          ["payment", "access", "technical"].includes(body.reason)
        ) {
          return json(res, 200, {
            ok: store.customerIntake(
              body.accountId,
              body.gameId,
              `customer_${body.reason}`,
            ),
          })
        }

        if (
          path === "/internal/voice/eligible" &&
          strict(body, ["caller", "lineLanguage"]) &&
          typeof body.caller === "string" &&
          (body.lineLanguage === undefined ||
            body.lineLanguage === null ||
            ["he", "en"].includes(body.lineLanguage))
        ) {
          return json(
            res,
            200,
            await runtime.checkVoiceEligible({
              caller: body.caller,
              lineLanguage:
                body.lineLanguage === "he" || body.lineLanguage === "en"
                  ? body.lineLanguage
                  : undefined,
            }),
          )
        }

        if (
          path === "/internal/voice/begin-caller" &&
          strict(body, ["actor", "caller", "lang"]) &&
          safeId(body.actor) &&
          typeof body.caller === "string" &&
          ["he", "en"].includes(body.lang)
        ) {
          return json(
            res,
            200,
            await runtime.beginVoiceCaller({
              actor: body.actor,
              caller: body.caller,
              lang: body.lang,
            }),
          )
        }

        if (
          path === "/internal/voice/begin" &&
          strict(body, ["actor", "code"]) &&
          safeId(body.actor)
        ) {
          return json(res, 200, await runtime.beginVoice(body.actor, body.code))
        }

        if (
          path === "/internal/voice/turn" &&
          strict(body, ["actor", "eventId", "audio", "lang"]) &&
          typeof body.audio === "string" &&
          /^[A-Za-z0-9+/]+={0,2}$/.test(body.audio) &&
          ["he", "en"].includes(body.lang)
        ) {
          const r = await runtime.voiceTurn({
            ...body,
            wav: Buffer.from(body.audio, "base64"),
          })

          return json(
            res,
            200,
            r
              ? {
                  topic: r.topic,
                  handoff: Boolean(r.handoff),
                  ...(r.generated && r.audio
                    ? { generated: true, audio: r.audio }
                    : {}),
                  ...(r.returnToGame ? { returnToGame: true } : {}),
                }
              : { topic: "limit", handoff: true },
          )
        }

        if (
          path === "/internal/voice/end" &&
          strict(body, ["actor", "seconds"]) &&
          safeId(body.actor)
        ) {
          return json(res, 200, {
            ok: runtime.endVoice(body.actor, body.seconds),
          })
        }

        if (path === "/internal/operator/overview" && strict(body, [])) {
          const c = runtime.policy.config

          return json(res, 200, {
            ...store.overview(),
            channels: {
              web: runtime.enabled("web"),
              whatsapp: runtime.enabled("whatsapp"),
              voice: runtime.enabled("voice"),
              emailAlerts: Boolean(resend.enabled),
              whatsappAlerts: Boolean(meta.enabled),
            },
            limits: {
              dailyMicroUsd: c.globalDailyMicroUsd,
              monthlyMicroUsd: c.globalMonthlyMicroUsd,
              emergencyDailyMicroUsd: c.emergencyDailyReserveMicroUsd,
              emergencyMonthlyMicroUsd: c.emergencyMonthlyReserveMicroUsd,
              maxSessions: c.maxSessions,
            },
            usage: {
              day: runtime.policy.rollingUsage(86400000, clock()),
              month: runtime.policy.rollingUsage(30 * 86400000, clock()),
            },
          })
        }

        if (
          path === "/internal/operator/ack" &&
          strict(body, ["incidentId", "owner"]) &&
          safeId(body.incidentId)
        ) {
          return json(res, 200, {
            ok: alerts.acknowledge({ ...body, authenticatedOperator: true }),
          })
        }

        if (
          path === "/internal/operator/intake" &&
          strict(body, ["id", "action"]) &&
          safeId(body.id)
        ) {
          if (body.action === "contact") {
            return json(res, 200, { contact: store.operatorContact(body.id) })
          }

          if (body.action === "ack") {
            return json(res, 200, { ok: store.acknowledgeIntake(body.id) })
          }

          if (body.action === "takeover") {
            return json(res, 200, { ok: store.operatorTakeover(body.id) })
          }
        }

        if (
          (path === "/internal/operator/privacy/export" ||
            path === "/operator/privacy/export") &&
          strict(body, ["accountId"]) &&
          safeId(body.accountId)
        ) {
          return json(res, 200, {
            ok: true,
            export: store.exportAccount(body.accountId, runtime.identity),
          })
        }

        if (
          (path === "/internal/operator/privacy/delete" ||
            path === "/operator/privacy/delete") &&
          strict(body, ["accountId"]) &&
          safeId(body.accountId)
        ) {
          return json(res, 200, {
            ok: true,
            deleted: store.deleteAccount(body.accountId, runtime.identity),
          })
        }

        return json(res, 404, { error: "not-found" })
      } catch {
        if (!res.headersSent) {
          json(res, 503, { error: "support-unavailable" })
        } else {
          res.end()
        }
      }
    },
  )
  server.maxConnections = 64
  // Single worker per actor; claims and leases persist across restarts.
  let ticking = false
  async function tick() {
    if (ticking) {
      return
    }

    ticking = true

    try {
      const jobs = []
      for (let i = 0; i < 4; i += 1) {
        const j = store.claim()

        if (!j) {
          break
        }

        jobs.push(j)
      }
      await Promise.all(
        jobs.map(async (j) => {
          try {
            if (
              j.event?.kind === "unsupported" &&
              !runtime.usesPublicCrisp?.(j.event.channel, j.event.actor)
            ) {
              const binding = store.binding(j.event.channel, j.event.actor)

              if (binding?.human) {
                store.finish(j, "human")

                return
              }

              const lang =
                j.event.lang === "he" || binding?.lang === "he" ? "he" : "en"
              const sent = await sendReply(
                j.event.channel,
                j.event.actor,
                reply("attachment", lang),
              )
              store.finish(j, sent ? "done" : "uncertain")

              return
            }

            const answer = await runtime.handle(j.event)

            if (!answer) {
              store.finish(j, "human")

              return
            }

            // A queued bot response is never sent after explicit operator takeover,
            // except its final handoff message.
            const binding = store.binding(j.event.channel, j.event.actor)

            if (
              (binding?.human && !answer.handoff) ||
              (answer.publicCrisp &&
                !(await runtime.publicCrisp.canSend(j.event.actor, j.event.eventId)))
            ) {
              store.finish(j, "human")

              return
            }

            const sent = await sendReply(
              j.event.channel,
              j.event.actor,
              answer.text,
              answer.publicCrisp ? answer : undefined,
            )
            store.finish(j, sent ? "done" : "uncertain")
          } catch {
            store.finish(j, "failed")
          }
        }),
      )
      runtime.policy.pendingVoiceDisconnects()
      store.maintain({ ...retention, identity: runtime.identity })
      runtime.pruneContexts?.()
    } finally {
      ticking = false
    }
  }

  return { server, tick, echoTracker }
}
