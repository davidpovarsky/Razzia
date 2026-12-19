"use strict"
const http = require("node:http")
const crypto = require("node:crypto")
const {
  live,
  createSession,
  event,
  syncServerState,
  prepareMultiAnswer,
} = require("./tada-audio-logic.cjs")

const secret = process.env.TADA_PILOT_SECRET
if (!secret || secret.length < 32) throw Error("missing protected route secret")
const internalSecret = process.env.TADA_PILOT_INTERNAL_SECRET ?? secret
if (!internalSecret || internalSecret.length < 32)
  throw Error("missing protected backend secret")

const RAZZIA_API_URL =
  process.env.TADA_RAZZIA_API_URL ||
  "http://127.0.0.1:3001/api/games/pilot-phone"
const ACTIVE_INVITE_CODE = process.env.TADA_ACTIVE_INVITE_CODE || undefined
const ACTIVE_GAME_ID = process.env.TADA_ACTIVE_GAME_ID || undefined
const { createActivityReporter } = require("./tada-activity.cjs")
const reportActivity = createActivityReporter({
  endpoint: RAZZIA_API_URL.replace(/\/?$/, "/activity"),
  secret: internalSecret,
  enabled: process.env.TADAZZ_ACTIVITY_ENABLED === "true",
})
const GLOBAL_JOIN = process.env.TADA_YEMOT_GLOBAL_JOIN === "1"
const ROOM_CODE = /^[0-9]{6}$/
const RECOGNIZABLE_CALLER = /^(?:\+[1-9][0-9]{6,14}|[0-9]{7,15})$/
const MAX_CODE_ATTEMPTS = 3
const SUPPORT_ELIGIBLE_TIMEOUT_MS = 400
const SUPPORT_API_TIMEOUT_MS = 5000
const SUPPORT_MAX_RESPONSE_BYTES = 65536

const YEMOT_SUPPORT_ENABLED = process.env.TADA_YEMOT_SUPPORT_ENABLED === "1"
const YEMOT_SUPPORT_URL = parseLoopbackSupportUrl(
  process.env.TADA_YEMOT_SUPPORT_URL || process.env.TADA_AA_SUPPORT_URL || "",
)
const YEMOT_SUPPORT_GATEWAY_KEY =
  process.env.TADA_YEMOT_SUPPORT_GATEWAY_KEY ||
  process.env.TADA_AA_SUPPORT_GATEWAY_KEY ||
  ""

function parseLoopbackSupportUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null
  try {
    const parsed = new URL(raw.trim())
    if (
      parsed.protocol !== "http:" ||
      parsed.hostname !== "127.0.0.1" ||
      !parsed.port ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      (parsed.pathname !== "/" && parsed.pathname !== "")
    ) {
      return null
    }
    return parsed.origin
  } catch {
    return null
  }
}

function isRecognizableCaller(rawPhone) {
  if (typeof rawPhone !== "string") return false
  return RECOGNIZABLE_CALLER.test(rawPhone.trim())
}

function signSupportHeaders(key, path, raw) {
  const ts = String(Date.now())
  const nonce = crypto.randomBytes(16).toString("hex")
  const sig = crypto
    .createHmac("sha256", key)
    .update(`tadazz-support-v1\ngateway\nPOST\n${path}\n${ts}\n${nonce}\n`)
    .update(raw)
    .digest("hex")
  return {
    "content-type": "application/json",
    "x-tas-time": ts,
    "x-tas-nonce": nonce,
    "x-tas-signature": sig,
  }
}

async function callSupportBackend(path, payload, timeoutMs) {
  if (
    !YEMOT_SUPPORT_ENABLED ||
    !YEMOT_SUPPORT_URL ||
    YEMOT_SUPPORT_GATEWAY_KEY.length < 32
  ) {
    return { status: 0, ok: false, data: null }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const raw = Buffer.from(JSON.stringify(payload))
    const res = await fetch(YEMOT_SUPPORT_URL + path, {
      method: "POST",
      headers: signSupportHeaders(YEMOT_SUPPORT_GATEWAY_KEY, path, raw),
      body: raw,
      redirect: "error",
      signal: controller.signal,
    })
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > SUPPORT_MAX_RESPONSE_BYTES) {
      return { status: res.status, ok: false, data: null }
    }
    const data = JSON.parse(buf.toString("utf8"))
    return { status: res.status, ok: res.ok, data }
  } catch {
    return { status: 0, ok: false, data: null }
  } finally {
    clearTimeout(timer)
  }
}

async function checkSupportEligible(rawPhone, lineLanguage) {
  if (!YEMOT_SUPPORT_ENABLED || !isRecognizableCaller(rawPhone)) {
    return { eligible: false }
  }
  const res = await callSupportBackend(
    "/internal/voice/eligible",
    {
      caller: rawPhone.trim(),
      lineLanguage: lineLanguage === "he" ? "he" : "en",
    },
    SUPPORT_ELIGIBLE_TIMEOUT_MS,
  )
  if (res.ok && res.data && res.data.eligible === true) {
    return res.data
  }
  return { eligible: false }
}

function activityCallFacts(id, session) {
  return {
    callId: id.slice(0, 24),
    provider: "yemot",
    ...(session?.language
      ? {
          language: session.language,
          lineId: session.language === "he" ? "israel-shared" : "uk-shared",
        }
      : {}),
    ...(session?.gameId ? { gameId: session.gameId } : {}),
  }
}
const GLOBAL_LINES = new Map([
  ["0772263533", "he"],
  ["972772263533", "he"],
  ["03306131984", "en"],
  ["443306131984", "en"],
])
const CODE_AUDIO = {
  he: {
    welcome: "900",
    retry: "901",
    unavailable: "902",
    welcomeSupport: "903",
    supportGreeting: "904",
    supportReturn: "905",
    supportHuman: "906",
    supportDenied: "907",
  },
  en: {
    welcome: "910",
    retry: "911",
    unavailable: "912",
    welcomeSupport: "913",
    supportGreeting: "914",
    supportReturn: "915",
    supportHuman: "916",
    supportDenied: "917",
  },
}

if (GLOBAL_JOIN && (ACTIVE_GAME_ID || ACTIVE_INVITE_CODE)) {
  throw Error("global phone entry conflicts with a fixed game override")
}

function codePrompt(session, retry = false) {
  const audioKey = retry
    ? "retry"
    : session.supportEligible && session.codeAttempts === 0
      ? "welcomeSupport"
      : "welcome"
  const clip = CODE_AUDIO[session.language][audioKey]
  // Keep partial codes and timeouts in the gateway so it can respond in the
  // called line's language. No integer conversion, which would lose leading zeroes.
  return (
    "read=f-/9/" +
    clip +
    "=" +
    session.codeKey +
    ",,6,1,15,No,no,no,,,,Ok,None,,no"
  )
}

function supportPrompt(session, clipKey = "supportGreeting") {
  const clip = CODE_AUDIO[session.language][clipKey]
  return (
    "read=f-/9/" +
    clip +
    "=" +
    session.supportActionKey +
    ",,1,1,15,No,no,no,,,,Ok,None,,no"
  )
}

function returnToGamePrompt(session, prefixKey = "supportReturn") {
  const prefix = CODE_AUDIO[session.language][prefixKey]
  const welcome = CODE_AUDIO[session.language].welcome
  return (
    "read=f-/9/" +
    prefix +
    ".f-/9/" +
    welcome +
    "=" +
    session.codeKey +
    ",,6,1,15,No,no,no,,,,Ok,None,,no"
  )
}

function unavailablePrompt(session) {
  return "id_list_message=f-/9/" + CODE_AUDIO[session.language].unavailable
}

function roomTarget(session, dialedNumber) {
  if (!GLOBAL_JOIN) return { dialedNumber }
  if (session?.gameId) return { gameId: session.gameId }
  if (session?.inviteCode) return { inviteCode: session.inviteCode }
  return null
}

const reply = (res, code, body) => {
  res.writeHead(code, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  })
  res.end(body)
}

async function callRazziaBackend(payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3500)
  try {
    const res = await fetch(RAZZIA_API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tada-pilot-secret": internalSecret,
      },
      body: JSON.stringify({
        ...payload,
        ...(ACTIVE_INVITE_CODE ? { inviteCode: ACTIVE_INVITE_CODE } : {}),
        ...(ACTIVE_GAME_ID ? { gameId: ACTIVE_GAME_ID } : {}),
      }),
      signal: controller.signal,
    })
    const data = await res.json().catch((error) => {
      if (controller.signal.aborted) throw error
      return null
    })
    return { status: res.status, ok: res.ok, data }
  } catch {
    return { status: 0, ok: false, data: null }
  } finally {
    clearTimeout(timer)
  }
}

async function reportSupportEndOnce(id, session) {
  if (!session?.supportBegan || session.supportEndReported) return
  session.supportEndReported = true
  const elapsed = Math.min(
    720,
    Math.max(
      0,
      Math.round(
        (Date.now() - (session.supportStartedAt || Date.now())) / 1000,
      ),
    ),
  )
  await callSupportBackend(
    "/internal/voice/end",
    { actor: id.slice(0, 24), seconds: elapsed },
    SUPPORT_API_TIMEOUT_MS,
  )
}

// Serialize one call's callbacks across backend awaits. A hangup closes the call
// immediately, then waits for any in-flight join before disconnecting it.
const callbackQueues = new Map()
const identityQueues = new Map()
const closedCalls = new Map()
const rosterBindings = new Map()
const REPLAY_TTL_MS = 10 * 60 * 1000
const statusCredential = crypto
  .createHash("sha256")
  .update(internalSecret)
  .digest()

function forgetSession(id) {
  const session = live.get(id)
  if (session?.bindingKey && rosterBindings.get(session.bindingKey) === id) {
    rosterBindings.delete(session.bindingKey)
  }
  live.delete(id)
}

function closeCall(id) {
  if (!closedCalls.has(id)) closedCalls.set(id, { closedAt: Date.now() })
  const gate = callbackQueues.get(id)
  if (gate) gate.closed = true
}

const server = http.createServer((req, res) => {
  let url
  try {
    url = new URL(req.url, "http://localhost")
  } catch {
    reply(res, 400, "invalid")
    return
  }
  if (url.pathname === "/health") {
    reply(res, 200, "TADA_PHONE_AUDIO_V1")
    return
  }
  if (url.pathname === "/activity/status" && req.method === "GET") {
    const supplied = crypto
      .createHash("sha256")
      .update(String(req.headers["x-tada-pilot-secret"] || ""))
      .digest()
    if (!crypto.timingSafeEqual(statusCredential, supplied)) {
      reply(res, 404, "Not found")
      return
    }
    const cleanupPending = [...closedCalls.values()].filter(
      (call) => call.cleaning || call.retry,
    ).length
    res.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    })
    res.end(
      JSON.stringify({
        service: "tadazz-phone-gateway",
        schemaVersion: 1,
        activeGatewaySessions: live.size,
        boundSessions: rosterBindings.size,
        pendingCallbacks: callbackQueues.size,
        cleanupPending,
        runtimeStateEmpty:
          live.size === 0 && callbackQueues.size === 0 && cleanupPending === 0,
        providerActiveCalls: null,
      }),
    )
    return
  }
  if (
    url.pathname !== "/yemot/" + secret ||
    !["GET", "POST"].includes(req.method)
  ) {
    reply(res, 404, "Not found")
    return
  }
  if (
    req.method === "POST" &&
    !String(req.headers["content-type"] || "").startsWith(
      "application/x-www-form-urlencoded",
    )
  ) {
    reply(res, 415, "unsupported")
    return
  }

  const chunks = []
  let total = 0
  req.on("data", (ch) => {
    total += ch.length
    if (total > 8192) {
      req.destroy()
      return
    }
    chunks.push(ch)
  })

  req.on("end", async () => {
    let releaseCall
    try {
      const params = new URLSearchParams(url.search)
      for (const [k, v] of new URLSearchParams(
        Buffer.concat(chunks).toString("utf8"),
      )) {
        params.set(k, v)
      }
      const rawId = params.get("ApiCallId") || ""
      if (!/^[\w-]{8,120}$/.test(rawId)) {
        reply(res, 200, "hangup")
        return
      }

      const rawPhone = params.get("ApiPhone") || params.get("apiphone") || ""
      const dialedNumber =
        (params.get("ApiDID") || "").replace(/\D/g, "") || undefined
      const calledNumber =
        (params.get("ApiRealDID") || "").replace(/\D/g, "") || dialedNumber
      const id = crypto.createHash("sha256").update(rawId).digest("hex")

      const isHangup =
        params.has("ApiHangupExtension") || params.get("hangup") === "yes"
      for (const [callId, closed] of closedCalls) {
        if (!closed.cleaning && Date.now() - closed.closedAt >= REPLAY_TTL_MS) {
          closedCalls.delete(callId)
        }
      }
      const closed = closedCalls.get(id)
      if (closed && !(isHangup && closed.retry && !closed.cleaning)) {
        reply(res, 200, "hangup")
        return
      }
      let gate = callbackQueues.get(id)
      if (!gate) {
        gate = { tail: Promise.resolve(), closed: false }
        callbackQueues.set(id, gate)
      }
      // The provider repeats its phone identity on callbacks. Serialize redials
      // of that identity too, so an earlier slow join cannot overtake the rebind.
      // Keep queue keys hashed; canonical roster binding below handles aliases
      // once the backend has confirmed their identity.
      const queuePhone = (
        rawPhone ||
        live.get(id)?.phoneRaw ||
        closed?.retry?.phone ||
        ""
      ).replace(/[\s()+-]/g, "")
      const identityKey = queuePhone
        ? "phone:" +
          crypto.createHash("sha256").update(queuePhone).digest("hex")
        : "call:" + id
      const previous = Promise.all([
        gate.tail,
        identityQueues.get(identityKey) || Promise.resolve(),
      ])
      let release
      const completion = new Promise((resolve) => (release = resolve))
      gate.tail = completion
      identityQueues.set(identityKey, completion)
      releaseCall = () => {
        release()
        if (gate.tail === completion) callbackQueues.delete(id)
        if (identityQueues.get(identityKey) === completion) {
          identityQueues.delete(identityKey)
        }
      }
      if (isHangup) {
        closeCall(id)
        closedCalls.get(id).cleaning = true
      }
      await previous
      if (gate.closed && !isHangup) {
        reply(res, 200, "hangup")
        return
      }

      if (isHangup) {
        const existing = live.get(id)
        forgetSession(id)
        if (existing?.supportBegan && !existing.supportEndReported) {
          await reportSupportEndOnce(id, existing)
        }
        const closure = closedCalls.get(id)
        const target = roomTarget(existing, dialedNumber)
        if (!closure.retry && !target) {
          closure.cleaning = false
          reply(res, 200, "hangup")
          return
        }
        const payload = closure.retry || {
          action: "hangup",
          ...target,
          callId: id.slice(0, 24),
          phone: rawPhone || existing?.phoneRaw || null,
          rosterPlayerId: existing?.rosterPlayerId || undefined,
        }
        const cleanup = await callRazziaBackend(payload)
        closure.retry =
          (cleanup.ok && cleanup.data?.ok === true) ||
          (GLOBAL_JOIN && cleanup.status === 404)
            ? null
            : payload
        closure.cleaning = false
        reply(res, 200, "hangup")
        return
      }

      if (live.size > 500) {
        for (const [k, v] of live) {
          if (Date.now() - v.lastSeen > 7200000) forgetSession(k)
        }
      }

      let s = live.get(id)
      if (!s) {
        const language = GLOBAL_LINES.get(calledNumber)
        if (GLOBAL_JOIN && !language) {
          reply(res, 200, "hangup")
          return
        }
        s = createSession({ phoneRaw: rawPhone || null })
        s.language = language
        s.mode = "game"
        s.supportEligible = false
        s.codeAttempts = 0
        s.codeSequence = 1
        s.codeKey = "gameCode1"
        live.set(id, s)
        if (
          GLOBAL_JOIN &&
          YEMOT_SUPPORT_ENABLED &&
          isRecognizableCaller(s.phoneRaw)
        ) {
          const elig = await checkSupportEligible(s.phoneRaw, s.language)
          if (gate.closed) {
            reply(res, 200, "hangup")
            return
          }
          if (elig?.eligible === true) {
            s.supportEligible = true
          }
        }
        reportActivity({
          name: "phone.inbound",
          ...activityCallFacts(id, s),
          ...(ACTIVE_INVITE_CODE ? { inviteCode: ACTIVE_INVITE_CODE } : {}),
          ...(ACTIVE_GAME_ID ? { gameId: ACTIVE_GAME_ID } : {}),
        })
      } else if (rawPhone && !s.phoneRaw) {
        s.phoneRaw = rawPhone
      }

      if (
        GLOBAL_JOIN &&
        (s.joinUncertain ||
          (calledNumber && GLOBAL_LINES.get(calledNumber) !== s.language))
      ) {
        reply(res, 200, "hangup")
        return
      }

      // Handle active Yemot AI Support mode for recognized licensed callers
      if (GLOBAL_JOIN && s.mode === "support") {
        const action = s.supportActionKey
          ? params.get(s.supportActionKey)
          : undefined
        if (action === "*") {
          await reportSupportEndOnce(id, s)
          if (gate.closed) {
            reply(res, 200, "hangup")
            return
          }
          s.mode = "game"
          s.supportEligible = false
          s.codeAttempts = 0
          s.codeSequence += 1
          s.codeKey = "gameCode" + s.codeSequence
          reply(res, 200, returnToGamePrompt(s, "supportReturn"))
          return
        }
        if (s.supportActionKey && params.has(s.supportActionKey)) {
          s.supportTurnSeq = (s.supportTurnSeq || 1) + 1
          s.supportActionKey = "supportAction" + s.supportTurnSeq
        }
        reply(res, 200, supportPrompt(s, "supportGreeting"))
        return
      }

      const joining = GLOBAL_JOIN && !s.gameId
      const retryCode = () => {
        if (s.codeAttempts < MAX_CODE_ATTEMPTS) {
          reply(res, 200, codePrompt(s, true))
          return
        }
        forgetSession(id)
        closeCall(id)
        reply(res, 200, unavailablePrompt(s))
      }
      if (joining) {
        if (!params.has(s.codeKey)) {
          reply(res, 200, codePrompt(s, s.codeAttempts > 0))
          if (s.codeAttempts === 0)
            reportActivity({
              name: "phone.playback",
              ...activityCallFacts(id, s),
              asset: "greeting",
              verification: "requested",
              occurrence: "greeting",
            })
          return
        }
        const code = params.get(s.codeKey)
        const canEnterSupport = s.supportEligible && s.codeAttempts === 0
        if (
          canEnterSupport &&
          (code === "1" || code === "" || code === "None")
        ) {
          s.mode = "support"
          s.supportStartedAt = Date.now()
          s.supportTurnSeq = 1
          s.supportActionKey = "supportAction1"
          s.supportEndReported = false
          s.supportBegan = false
          const beginRes = await callSupportBackend(
            "/internal/voice/begin-caller",
            {
              actor: id.slice(0, 24),
              caller: s.phoneRaw.trim(),
              lang: s.language === "he" ? "he" : "en",
            },
            SUPPORT_API_TIMEOUT_MS,
          )
          if (gate.closed) {
            reply(res, 200, "hangup")
            return
          }
          if (!beginRes.ok || beginRes.data?.ok !== true) {
            s.mode = "game"
            s.supportEligible = false
            s.codeSequence += 1
            s.codeKey = "gameCode" + s.codeSequence
            const fallbackClip = !beginRes.ok ? "supportHuman" : "supportDenied"
            reply(res, 200, returnToGamePrompt(s, fallbackClip))
            return
          }
          s.supportBegan = true
          reply(res, 200, supportPrompt(s, "supportGreeting"))
          return
        }
        s.codeAttempts += 1
        s.codeKey = "gameCode" + ++s.codeSequence
        if (!ROOM_CODE.test(code)) {
          retryCode()
          return
        }
        s.inviteCode = code
      }
      const target = roomTarget(s, dialedNumber)

      // 1. Poll / join authoritative Razzia server state
      const pollRes = await callRazziaBackend({
        action: "join_or_poll",
        ...target,
        callId: id.slice(0, 24),
        phone: s.phoneRaw,
        rosterPlayerId: s.rosterPlayerId || undefined,
      })
      if (!pollRes.ok && pollRes.status === 0)
        reportActivity({
          name: "phone.failed",
          ...activityCallFacts(id, s),
          reasonCode: "network",
        })
      if (gate.closed) {
        // Preserve the join identity for the queued hangup, but emit no digit
        // or audio from a callback that completed after the disconnect arrived.
        if (pollRes.data?.rosterPlayerId) {
          s.rosterPlayerId = pollRes.data.rosterPlayerId
        }
        reply(res, 200, "hangup")
        return
      }

      if (
        pollRes.status === 403 &&
        pollRes.data?.reason === "participant_limit"
      ) {
        forgetSession(id)
        closeCall(id)
        reply(res, 200, unavailablePrompt(s))
        return
      }

      if (GLOBAL_JOIN && !pollRes.ok) {
        if (joining && [403, 404].includes(pollRes.status)) {
          // An explicit rejection did not join anyone. Allow a different code.
          s.inviteCode = undefined
          retryCode()
          return
        }
        if (
          pollRes.status === 404 &&
          pollRes.data?.reason === "room_closed" &&
          s.gameId &&
          s.joinedConfirmed
        ) {
          // A server-confirmed previous room has ended. Require a fresh PIN.
          // Keep read keys monotonic so old callbacks cannot become new votes.
          const next = createSession({ phoneRaw: s.phoneRaw })
          next.language = s.language
          next.codeAttempts = 0
          next.codeSequence = s.codeSequence + 1
          next.codeKey = "gameCode" + next.codeSequence
          next.seq = s.seq + 1
          forgetSession(id)
          live.set(id, next)
          reply(res, 200, codePrompt(next))
          return
        }
        if (pollRes.status === 404) {
          forgetSession(id)
          closeCall(id)
          reply(res, 200, unavailablePrompt(s))
          return
        }
        // On an uncertain join result, retain its exact cleanup target until
        // the provider's hangup callback arrives. Never try a different room.
        s.joinUncertain = true
        reply(res, 200, "hangup")
        return
      }

      // If server explicitly rejects caller (e.g., phone_invite_only or locked), hang up cleanly
      if (
        pollRes.status === 403 &&
        pollRes.data &&
        (pollRes.data.reason === "phone_invite_only" ||
          pollRes.data.error === "errors:game.locked")
      ) {
        forgetSession(id)
        closeCall(id)
        console.log(
          "TADA_PHONE_CALLBACK",
          new Date().toISOString(),
          "invite_only_rejected",
          "sessions",
          live.size,
        )
        reply(res, 200, "hangup")
        return
      }

      const joinedConfirmed = Boolean(
        pollRes.ok && pollRes.data && pollRes.data.joined,
      )
      const serverData = pollRes.ok ? pollRes.data : null
      const targetGameId = serverData?.state?.gameId
      if (GLOBAL_JOIN) {
        if (
          !joinedConfirmed ||
          !targetGameId ||
          !serverData.rosterPlayerId ||
          (joining && serverData.state.inviteCode !== s.inviteCode) ||
          (!joining && targetGameId !== s.gameId)
        ) {
          s.joinUncertain = true
          reply(res, 200, "hangup")
          return
        }
        // Deliver the existing /9/001 exactly once via the normal confirmed
        // join path, without replaying the old /9/000 opening.
        if (joining) s.seq = Math.max(s.seq, 1)
      }
      const targetChanged = Boolean(
        s.gameId && targetGameId && s.gameId !== targetGameId,
      )
      if (targetChanged) {
        // A fresh host room supersedes the previous rehearsal. Keep the live call/read key,
        // but never carry the previous room's answer or question state across rooms.
        s.questionEpoch = null
        s.acceptingAnswers = false
        s.answered = false
        s.rosterPlayerId = null
        s.joinedConfirmed = false
        s.pendingVerdictCue = null
        s.lastDeliveredVerdictEpoch = 0
        if (rosterBindings.get(s.bindingKey) === id) {
          rosterBindings.delete(s.bindingKey)
        }
        s.bindingKey = null
      }
      if (targetGameId) s.gameId = targetGameId
      if (joinedConfirmed && targetGameId && serverData.rosterPlayerId) {
        const bindingKey = JSON.stringify([
          targetGameId,
          serverData.rosterPlayerId,
        ])
        const previousCall = rosterBindings.get(bindingKey)
        if (previousCall && previousCall !== id) {
          closeCall(previousCall)
          forgetSession(previousCall)
        }
        s.bindingKey = bindingKey
        rosterBindings.set(bindingKey, id)
      }

      // The generic keypad read can span multiple questions (provider timeout is 30s).
      // Bind each arriving digit to the fresh poll, never the previous read's epoch.
      // The backend still rejects an epoch change between this poll and submission.
      syncServerState(s, serverData)
      if (typeof serverData?.state?.answeredCurrentQuestion === "boolean") {
        s.answered = serverData.state.answeredCurrentQuestion
      }

      // 2. Map keypad 1..5 to answer indices 0..4 for the prompt's question epoch.
      const prevKey = s.seq ? "td" + s.seq : null
      const enteredDigit =
        prevKey && params.has(prevKey) ? params.get(prevKey) : undefined
      let answerOutcome = null
      const canProcessKey = joinedConfirmed && !joining && !targetChanged &&
        prevKey && !s.handled.has(prevKey)
      const multiAnswer = prepareMultiAnswer(s, serverData?.state,
        canProcessKey ? enteredDigit : undefined)

      const allowedAnswersCount =
        serverData &&
        serverData.state &&
        typeof serverData.state.answersCount === "number"
          ? serverData.state.answersCount
          : 5

      if (
        canProcessKey &&
        (multiAnswer || (serverData?.state?.isMultipleSelection !== true &&
          enteredDigit &&
          /^[1-5]$/.test(enteredDigit) &&
          Number.parseInt(enteredDigit, 10) <= allowedAnswersCount))
      ) {
        const zeroIdx = Number.parseInt(enteredDigit, 10) - 1
        const ansRes = await callRazziaBackend({
          action: "answer",
          ...roomTarget(s, dialedNumber),
          callId: id.slice(0, 24),
          phone: s.phoneRaw,
          rosterPlayerId:
            (serverData && serverData.rosterPlayerId) ||
            s.rosterPlayerId ||
            undefined,
          ...(multiAnswer ?? { answerIndex: zeroIdx }),
          epoch: serverData?.state?.epoch,
        })
        if (gate.closed) {
          reply(res, 200, "hangup")
          return
        }
        console.log(
          "TADA_PHONE_ANSWER",
          new Date().toISOString(),
          JSON.stringify({
            channel: dialedNumber ?? "unspecified",
            call: id.slice(0, 10),
            question: serverData?.state?.questionIndex,
            epoch: serverData?.state?.epoch,
            accepted: Boolean(ansRes.data?.accepted),
            reason:
              ansRes.data?.reason ?? (ansRes.ok ? null : "backend_unavailable"),
            status: ansRes.status,
          }),
        )
        if (ansRes.ok && ansRes.data) {
          answerOutcome = ansRes.data
        }
      }

      const judge = answerOutcome
        ? () => ({
            accepted: Boolean(answerOutcome.accepted),
            correct: answerOutcome.correct,
            verdictPending: Boolean(answerOutcome.verdictPending),
            isSurvey: Boolean(answerOutcome.isSurvey),
          })
        : null

      const result = event(s, judge, params, {
        joinedConfirmed,
        serverState: answerOutcome || serverData,
      })

      console.log(
        "TADA_PHONE_CALLBACK",
        new Date().toISOString(),
        result.event,
        "sessions",
        live.size,
      )
      reply(res, 200, result.body)
      if (
        result.event === "join_audio" ||
        result.event === "intro_awaiting_join"
      )
        reportActivity({
          name: "phone.playback",
          ...activityCallFacts(id, s),
          asset: "greeting",
          verification: "requested",
          occurrence: "greeting",
        })
      if (
        result.event === "join_audio" ||
        result.event === "join_confirmed_audio"
      )
        reportActivity({
          name: "phone.playback",
          ...activityCallFacts(id, s),
          asset: "join_music",
          verification: "requested",
          occurrence: "join_music",
        })
    } catch (e) {
      console.error("TADA_PHONE_EXCEPTION", e?.name)
      reply(res, 200, "hangup")
    } finally {
      releaseCall?.()
    }
  })
})

// Caddy reuses upstream connections for 120s. Node's default 5s timeout can
// reset a reused POST connection and turn an arriving vote into HTTP 502.
server.keepAliveTimeout = 180_000
server.headersTimeout = 185_000

if (require.main === module) {
  const port = Number(process.env.TADA_PILOT_PORT || 38991)
  server.listen(port, "127.0.0.1", () =>
    console.log("TADA_PHONE_AUDIO_V1_RUNNING"),
  )
}

module.exports = { server, callRazziaBackend }
