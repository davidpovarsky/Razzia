import { createHash, createHmac, timingSafeEqual, randomInt } from "node:crypto"
import { safeId, verifyCrisp } from "./protocol.mjs"
import { verifyMetaSignature, receiptKey } from "./transports.mjs"
const eventKey = (v) => createHash("sha256").update(String(v)).digest("hex")
const crispSession = (v) =>
  typeof v === "string" && /^session_[a-f0-9-]{36}$/i.test(v)
const phone = (v) => typeof v === "string" && /^[1-9]\d{7,14}$/.test(v)
const validFingerprint = (fp) =>
  (typeof fp === "number" && Number.isSafeInteger(fp)) ||
  (typeof fp === "string" && /^\d{1,18}$/.test(fp))

function parse(raw) {
  try {
    return JSON.parse(raw.toString("utf8"))
  } catch {
    return null
  }
}

export function createEchoTracker({
  ttlMs = 60000,
  maxEntries = 500,
  clock = Date.now,
} = {}) {
  const byFingerprint = new Map()
  const byContent = new Map()

  const prune = (now) => {
    for (const [k, at] of byFingerprint) {
      if (now - at > ttlMs) {
        byFingerprint.delete(k)
      }
    }
    for (const [k, at] of byContent) {
      if (now - at > ttlMs) {
        byContent.delete(k)
      }
    }

    while (byFingerprint.size > maxEntries) {
      const oldest = byFingerprint.keys().next().value

      if (oldest === undefined) {
        break
      }

      byFingerprint.delete(oldest)
    }

    while (byContent.size > maxEntries) {
      const oldest = byContent.keys().next().value

      if (oldest === undefined) {
        break
      }

      byContent.delete(oldest)
    }
  }

  const contentHash = (actor, content) =>
    createHash("sha256")
      .update(`${actor}\0${String(content).trim()}`)
      .digest("hex")

  return {
    remember({ actor, content, fingerprint = null, now = clock() } = {}) {
      if (!crispSession(actor)) {
        return
      }

      prune(now)

      if (validFingerprint(fingerprint)) {
        byFingerprint.set(`${actor}:${String(fingerprint)}`, now)
      }

      if (typeof content === "string" && content.trim()) {
        byContent.set(contentHash(actor, content), now)
      }
    },
    isEcho({ actor, content, fingerprint, now = clock() } = {}) {
      if (!crispSession(actor)) {
        return false
      }

      prune(now)

      if (validFingerprint(fingerprint)) {
        const at = byFingerprint.get(`${actor}:${String(fingerprint)}`)

        if (at !== undefined && now - at <= ttlMs) {
          return true
        }
      }

      if (typeof content === "string" && content.trim()) {
        const at = byContent.get(contentHash(actor, content))

        if (at !== undefined && now - at <= ttlMs) {
          return true
        }
      }

      return false
    },
  }
}

export function crispEvents(
  raw,
  headers,
  { config, now = Date.now(), isBotEcho = null } = {},
) {
  if (
    config.enabled !== true ||
    !verifyCrisp(raw, headers, {
      key: config.signingSecret,
      now,
    })
  ) {
    return null
  }

  const body = parse(raw),
    d = body?.data

  if (
    !body ||
    body.website_id !== config.websiteId ||
    d?.website_id !== config.websiteId ||
    !crispSession(d.session_id)
  ) {
    return []
  }

  if (body.event === "session:set_state" && d.state === "resolved") {
    return [{ kind: "takeover", channel: "web", actor: d.session_id }]
  }

  if (
    ["message:send", "message:received"].includes(body.event) &&
    d.from === "operator"
  ) {
    if (d.origin === "urn:tadazz:support-ai") {
      return []
    }

    if (
      typeof isBotEcho === "function" &&
      isBotEcho({
        actor: d.session_id,
        fingerprint: d.fingerprint,
        content: typeof d.content === "string" ? d.content : null,
        now,
      })
    ) {
      return []
    }

    return [{ kind: "takeover", channel: "web", actor: d.session_id }]
  }

  if (
    !["message:send", "message:received"].includes(body.event) ||
    d.from !== "user" ||
    d.origin !== "chat" ||
    !validFingerprint(d.fingerprint)
  ) {
    return []
  }

  const eventId = eventKey(`${d.session_id}:${d.fingerprint}`)
  const locale =
    typeof d.user?.locale === "string" && d.user.locale.startsWith("he")
      ? "he"
      : undefined

  if (d.type === "text") {
    if (typeof d.content !== "string" || d.content.length > 2000) {
      return []
    }

    // Both Crisp namespaces may carry the same event; one message fingerprint.
    return [
      {
        kind: "message",
        channel: "web",
        actor: d.session_id,
        eventId,
        text: d.content,
        ...(locale ? { lang: locale } : {}),
      },
    ]
  }

  // Non-text Crisp attachments (file, image, audio, animation, etc.) -> human intake + localized reply.
  if (typeof d.type === "string" && d.type.length > 0 && d.type.length <= 32) {
    return [
      {
        kind: "unsupported",
        channel: "web",
        actor: d.session_id,
        eventId,
        ...(locale ? { lang: locale } : {}),
      },
    ]
  }

  return []
}

export function metaEvents(raw, headers, { config, now = Date.now() } = {}) {
  if (
    config.enabled !== true ||
    !verifyMetaSignature(raw, headers["x-hub-signature-256"], config.appSecret)
  ) {
    return null
  }

  const body = parse(raw),
    events = []

  if (
    body?.object !== "whatsapp_business_account" ||
    !Array.isArray(body.entry)
  ) {
    return []
  }

  for (const entry of body.entry.slice(0, 20)) {
    if (
      entry.id !== config.businessAccountId ||
      !Array.isArray(entry.changes)
    ) {
      continue
    }

    for (const change of entry.changes.slice(0, 20)) {
      const v = change.value

      if (
        change.field !== "messages" ||
        v?.metadata?.phone_number_id !== config.phoneNumberId
      ) {
        continue
      }

      for (const m of (Array.isArray(v.messages) ? v.messages : []).slice(
        0,
        50,
      )) {
        if (
          !phone(m.from) ||
          typeof m.id !== "string" ||
          m.id.length > 512 ||
          !m.id ||
          !/^\d{10}$/.test(m.timestamp ?? "") ||
          Math.abs(now - Number(m.timestamp) * 1000) > 15 * 60000
        ) {
          continue
        }

        if (
          m.type === "text" &&
          typeof m.text?.body === "string" &&
          m.text.body.length <= 2000
        ) {
          events.push({
            kind: "message",
            channel: "whatsapp",
            actor: m.from,
            eventId: eventKey(m.id),
            text: m.text.body,
          })
        } else {
          events.push({
            kind: "unsupported",
            channel: "whatsapp",
            actor: m.from,
            eventId: eventKey(m.id),
          })
        }
      }
      for (const s of (Array.isArray(v.statuses) ? v.statuses : []).slice(
        0,
        50,
      )) {
        if (
          typeof s.id === "string" &&
          s.id.length <= 512 &&
          ["delivered", "read", "failed"].includes(s.status)
        ) {
          events.push({
            kind: "receipt",
            channel: "whatsapp",
            receipt: receiptKey(s.id),
            delivered: s.status !== "failed",
          })
        }
      }
    }
  }

  return events
}

async function post(fetcher, url, { headers, body, rejected } = {}) {
  try {
    const r = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    })

    if (!r.ok) {
      if ([400, 422].includes(r.status)) rejected?.()
      return false
    }

    const b = await r.arrayBuffer()

    if (b.byteLength > 65536) {
      return false
    }

    return JSON.parse(Buffer.from(b).toString())
  } catch {
    return false
  }
}

// Primary: Crisp Marketplace Plugin Hooks (X-Crisp-Tier: plugin + HMAC-SHA256).
// Fallback: Website-Hook / user-tier token (config.tier === "website", still strictly HMAC-SHA256).
async function readCrispMetadata(fetcher, url, headers, signal) {
  const response = await fetcher(url, { headers, signal, redirect: "error" })
  if (!response.ok || !response.body) {
    return null
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > 131_072) {
      return null
    }
    chunks.push(chunk)
  }
  const body = parse(Buffer.concat(chunks, bytes))
  return body?.error === false ? body.data : null
}

// Conversation state prevents a new worker from taking over an existing human
// conversation. The latest message batch is used only for sender and origin;
// no Crisp history, contact details or other metadata reach the model.
export function crispOwnership(config, fetcher = fetch) {
  return async (actor) => {
    if (
      config?.enabled !== true ||
      !crispSession(actor) ||
      !config.identifier ||
      !config.key ||
      !/^[a-f0-9-]{36}$/i.test(config.websiteId ?? "")
    ) {
      return null
    }

    const url = `https://api.crisp.chat/v1/website/${config.websiteId}/conversation/${actor}`
    const headers = {
      Authorization: `Basic ${Buffer.from(`${config.identifier}:${config.key}`).toString("base64")}`,
      "X-Crisp-Tier": config.tier === "website" ? "website" : "plugin",
    }
    try {
      const signal = AbortSignal.timeout(2500)
      const [conversation, recent] = await Promise.all([
        readCrispMetadata(fetcher, url, headers, signal),
        readCrispMetadata(fetcher, `${url}/messages`, headers, signal),
      ])
      if (
        conversation?.session_id !== actor ||
        conversation.website_id !== config.websiteId ||
        !["pending", "unresolved", "resolved"].includes(conversation.state) ||
        !Object.hasOwn(conversation, "assigned") ||
        !Array.isArray(recent) ||
        recent.length === 0 ||
        recent.length > 100 ||
        recent.some((message) =>
          !["user", "operator"].includes(message?.from) ||
          typeof message.type !== "string" ||
          typeof message.origin !== "string"
        )
      ) {
        return null
      }

      const compose = conversation.compose?.operator
      if (
        conversation.state === "resolved" ||
        conversation.is_locked === true ||
        conversation.is_blocked === true ||
        Boolean(conversation.assigned?.user_id) ||
        (
          compose?.type === "start" &&
          compose.automated !== true &&
          Number.isFinite(compose.timestamp) &&
          Math.abs(Date.now() - compose.timestamp) < 30_000
        ) ||
        recent.some((message) =>
          message.from === "operator" &&
          message.origin !== "urn:tadazz:support-ai" &&
          message.type !== "event"
        )
      ) {
        return "human"
      }
      return "bot"
    } catch {
      return null
    }
  }
}

export function crispReply(config, fetcher = fetch) {
  const tier = config?.tier === "website" ? "website" : "plugin"

  return async (actor, text, { onSent, picker, carousel } = {}) => {
    if (
      config.enabled !== true ||
      !crispSession(actor) ||
      !config.identifier ||
      !config.key ||
      !/^[a-f0-9-]{36}$/i.test(config.websiteId ?? "") ||
      typeof text !== "string" ||
      text.length > 2000
    ) {
      return false
    }

    const url = `https://api.crisp.chat/v1/website/${config.websiteId}/conversation/${actor}/message`
    const headers = {
      Authorization: `Basic ${Buffer.from(`${config.identifier}:${config.key}`).toString("base64")}`,
      "X-Crisp-Tier": tier,
    }
    const deliver = async (type, content, rejected) => {
      const fingerprint = Date.now() * 1000 + randomInt(0, 1000)
      onSent?.({actor, content: text, fingerprint})
      const r = await post(fetcher, url, {
        headers, rejected,
        body: {type, from: "operator", origin: "urn:tadazz:support-ai", content, fingerprint},
      })
      if (r?.error === false && validFingerprint(r?.data?.fingerprint)) {
        onSent?.({actor, content:text, fingerprint:r.data.fingerprint})
      }
      return r?.error === false
    }
    if (carousel && typeof carousel.text === "string" && text.startsWith(carousel.text + "\n") &&
        Array.isArray(carousel.targets) && carousel.targets.length && carousel.targets.length <= 2 &&
        carousel.targets.every(t => t.image?.startsWith("https://tadazz.com/tadazz-show/") &&
          t.actions?.length === 1 && t.actions[0].url?.startsWith("https://tadazz.com/") &&
          text.includes(`[${t.title}](${t.actions[0].url})`))) {
      let rejected = false
      const sent = await deliver("carousel", carousel, () => { rejected = true })
      if (!rejected) return sent
    }
    if (picker && typeof picker.text === "string" && text.startsWith(picker.text + "\n") &&
        Array.isArray(picker.choices) && picker.choices.length && picker.choices.length <= 2 &&
        picker.choices.every(c => c.action?.type === "link" &&
          c.action.target?.startsWith("https://tadazz.com/") &&
          text.includes(`[${c.label}](${c.action.target})`))) {
      let rejected = false
      const sent = await deliver("picker", {id: "support-" + Date.now(), ...picker}, () => { rejected = true })
      // Only an explicit validation failure is safe to retry as Markdown.
      if (!rejected) return sent
    }
    return deliver("text", text)
  }
}

export function metaReply(config, fetcher = fetch) {
  return async (actor, text) => {
    if (
      config.enabled !== true ||
      !phone(actor) ||
      !config.token ||
      !/^\d{5,30}$/.test(config.phoneNumberId ?? "") ||
      !/^v\d{1,2}\.\d+$/.test(config.graphVersion ?? "") ||
      typeof text !== "string" ||
      text.length > 1000
    ) {
      return false
    }

    const r = await post(
      fetcher,
      `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`,
      {
        headers: { Authorization: `Bearer ${config.token}` },
        body: {
          messaging_product: "whatsapp",
          to: actor,
          type: "text",
          text: { body: text, preview_url: false },
        },
      },
    )

    return typeof r?.messages?.[0]?.id === "string"
  }
}

export function resendEvents(raw, headers, { config, now = Date.now() } = {}) {
  if (config.enabled !== true || !Buffer.isBuffer(raw) || raw.length > 262144) {
    return null
  }

  const id = headers["svix-id"],
    ts = headers["svix-timestamp"],
    sigs = headers["svix-signature"],
    secret = config.signingSecret

  if (
    typeof id !== "string" ||
    !safeId(id) ||
    typeof ts !== "string" ||
    !/^\d{10}$/.test(ts) ||
    Math.abs(now - Number(ts) * 1000) > 300000 ||
    typeof sigs !== "string" ||
    sigs.length > 2048 ||
    typeof secret !== "string" ||
    !secret.startsWith("whsec_")
  ) {
    return null
  }

  const key = Buffer.from(secret.slice(6), "base64")

  if (key.length < 16) {
    return null
  }

  const digest = createHmac("sha256", key)
    .update(`${id}.${ts}.`)
    .update(raw)
    .digest()

  if (
    !sigs.split(" ").some((v) => {
      if (!v.startsWith("v1,")) {
        return false
      }

      const b = Buffer.from(v.slice(3), "base64")

      return b.length === digest.length && timingSafeEqual(b, digest)
    })
  ) {
    return null
  }

  const event = parse(raw)

  if (
    !safeId(event?.data?.email_id) ||
    !["email.delivered", "email.bounced", "email.failed"].includes(event.type)
  ) {
    return []
  }

  return [
    {
      kind: "receipt",
      channel: "email",
      receipt: event.data.email_id,
      delivered: event.type === "email.delivered",
    },
  ]
}
