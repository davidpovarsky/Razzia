import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { safeId, verifyCrisp } from "./protocol.mjs"
import { verifyMetaSignature, receiptKey } from "./transports.mjs"
const eventKey = (v) => createHash("sha256").update(String(v)).digest("hex")
const crispSession = (v) =>
  typeof v === "string" && /^session_[a-f0-9-]{36}$/i.test(v)
const phone = (v) => typeof v === "string" && /^[1-9]\d{7,14}$/.test(v)
function parse(raw) {
  try {
    return JSON.parse(raw.toString("utf8"))
  } catch {
    return null
  }
}

export function crispEvents(raw, headers, { config, now = Date.now() } = {}) {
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
    d.from === "operator" &&
    d.origin !== "urn:tadazz:support-ai"
  ) {
    return [{ kind: "takeover", channel: "web", actor: d.session_id }]
  }

  if (
    !["message:send", "message:received"].includes(body.event) ||
    d.from !== "user" ||
    d.origin !== "chat" ||
    d.type !== "text" ||
    typeof d.content !== "string" ||
    d.content.length > 2000 ||
    !(
      (typeof d.fingerprint === "number" &&
        Number.isSafeInteger(d.fingerprint)) ||
      (typeof d.fingerprint === "string" && /^\d{1,18}$/.test(d.fingerprint))
    )
  ) {
    return []
  }

  // Both Crisp namespaces may carry the same event; one message fingerprint.
  return [
    {
      kind: "message",
      channel: "web",
      actor: d.session_id,
      eventId: eventKey(`${d.session_id}:${d.fingerprint}`),
      text: d.content,
    },
  ]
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

async function post(fetcher, url, { headers, body } = {}) {
  try {
    const r = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    })

    if (!r.ok) {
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

export function crispReply(config, fetcher = fetch) {
  return async (actor, text) => {
    if (
      config.enabled !== true ||
      !crispSession(actor) ||
      !config.identifier ||
      !config.key ||
      !/^[a-f0-9-]{36}$/i.test(config.websiteId ?? "") ||
      typeof text !== "string" ||
      text.length > 1000
    ) {
      return false
    }

    const url = `https://api.crisp.chat/v1/website/${config.websiteId}/conversation/${actor}/message`
    const r = await post(fetcher, url, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.identifier}:${config.key}`).toString("base64")}`,
        "X-Crisp-Tier": "plugin",
      },
      body: {
        type: "text",
        from: "operator",
        origin: "urn:tadazz:support-ai",
        content: text,
      },
    })

    return r?.error === false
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
