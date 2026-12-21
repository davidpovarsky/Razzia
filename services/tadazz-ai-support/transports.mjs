// Provider adapters are opt-in; only owner allowlisted destinations.
// Do not log credentials, request payloads or provider response bodies.
import { createHash, createHmac, timingSafeEqual } from "node:crypto"

const recipients = new Set(["owner_a", "owner_b"])
const safeId = (x) =>
  typeof x === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(x)
const safeEmail = (x) =>
  typeof x === "string" &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) &&
  x.length <= 254
const safePhone = (x) =>
  typeof x === "string" && /^\+?[1-9][0-9]{7,14}$/.test(x)
const valid = (a) =>
  recipients.has(a?.recipient) &&
  safeId(a.incidentId) &&
  ["P0", "P1"].includes(a.severity) &&
  safeId(a.code) &&
  safeId(a.idempotencyKey)

async function request(fetcher, url, { headers, body } = {}) {
  let response = undefined

  try {
    response = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    })
  } catch {
    return { kind: "uncertain" }
  }

  if (response.status === 429) {
    return { kind: "retry" }
  }

  if (response.status >= 500) {
    return { kind: "uncertain" }
  }

  if (!response.ok) {
    return { kind: "permanent" }
  }

  try {
    return { kind: "json", body: await response.json() }
  } catch {
    return { kind: "uncertain" }
  }
}

export function skippedUnconfiguredTransport() {
  return () =>
    new Promise((resolveResult) => {
      resolveResult({ kind: "skipped_unconfigured" })
    })
}

export function resendTransport(config, fetcher = fetch) {
  const { enabled, key, from, contacts, skipWhenUnconfigured } = config ?? {}

  return async (a) => {
    if (skipWhenUnconfigured === true && (enabled !== true || !key || !from)) {
      return { kind: "skipped_unconfigured" }
    }

    if (
      enabled !== true ||
      !key ||
      typeof from !== "string" ||
      !valid(a) ||
      !safeEmail(contacts?.[a.recipient])
    ) {
      return { kind: "permanent" }
    }

    const reminderSuffix =
      Number.isSafeInteger(a.reminderCount) && a.reminderCount > 0
        ? ` (Reminder ${a.reminderCount})`
        : ""
    const r = await request(fetcher, "https://api.resend.com/emails", {
      headers: {
        Authorization: `Bearer ${key}`,
        "Idempotency-Key": a.idempotencyKey,
      },
      body: {
        from,
        to: [contacts[a.recipient]],
        subject: `Tadazz support: ${a.severity}${reminderSuffix}`,
        text: `Urgent Tadazz support incident ${a.incidentId} (${a.code})${reminderSuffix}. Open https://tadazz.com/studio/activity (authenticated Tadazz support dashboard). No customer details are included.`,
      },
    })

    if (r.kind !== "json") {
      return r
    }

    return safeId(r.body?.id)
      ? { kind: "accepted", receipt: r.body.id }
      : { kind: "uncertain" }
  }
}

export function metaTemplateTransport(config, fetcher = fetch) {
  const {
    enabled,
    token,
    phoneNumberId,
    graphVersion,
    template,
    language,
    contacts,
    skipWhenUnconfigured,
  } = config ?? {}

  return async (a) => {
    if (
      skipWhenUnconfigured === true &&
      (enabled !== true || !token || !phoneNumberId)
    ) {
      return { kind: "skipped_unconfigured" }
    }

    if (
      enabled !== true ||
      !token ||
      !/^\d{5,30}$/.test(phoneNumberId ?? "") ||
      !/^v\d{1,2}\.\d+$/.test(graphVersion ?? "") ||
      !/^[a-z0-9_]{1,100}$/.test(template ?? "") ||
      !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language ?? "") ||
      !valid(a) ||
      !safePhone(contacts?.[a.recipient])
    ) {
      return { kind: "permanent" }
    }

    const r = await request(
      fetcher,
      `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`,
      {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          messaging_product: "whatsapp",
          to: contacts[a.recipient].replace(/^\+/, ""),
          type: "template",
          template: {
            name: template,
            language: { code: language },
            components: [
              {
                type: "body",
                parameters: [a.severity, a.incidentId, a.code].map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ],
          },
        },
      },
    )
    const msg = r.body?.messages?.[0]?.id

    // WAMIDs can contain base64 punctuation; map provider ID to safe hex if necessary.
    if (r.kind !== "json") {
      return r
    }

    return typeof msg === "string" && msg.length > 0 && msg.length <= 512
      ? { kind: "accepted", receipt: receiptKey(msg) }
      : { kind: "uncertain" }
  }
}

export const receiptKey = (id) => createHash("sha256").update(id).digest("hex")

export function verifyMetaSignature(rawBody, signature, appSecret) {
  if (
    !Buffer.isBuffer(rawBody) ||
    rawBody.length > 1024 * 1024 ||
    typeof signature !== "string" ||
    !/^sha256=[a-f0-9]{64}$/i.test(signature) ||
    typeof appSecret !== "string" ||
    !appSecret
  ) {
    return false
  }

  const actual = Buffer.from(signature.slice(7), "hex"),
    expected = createHmac("sha256", appSecret).update(rawBody).digest()

  return timingSafeEqual(actual, expected)
}
