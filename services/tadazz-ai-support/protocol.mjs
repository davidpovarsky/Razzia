import { createHmac, timingSafeEqual, randomBytes } from "node:crypto"

export const safeId = (x) =>
  typeof x === "string" && /^[A-Za-z0-9_.:+-]{1,256}$/.test(x)

export function eqHex(a, b) {
  return (
    typeof a === "string" &&
    /^[a-f0-9]{64}$/i.test(a) &&
    typeof b === "string" &&
    /^[a-f0-9]{64}$/i.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  )
}

function digest(key, { role, path, ts, nonce, raw } = {}) {
  return createHmac("sha256", key)
    .update(`tadazz-support-v1\n${role}\nPOST\n${path}\n${ts}\n${nonce}\n`)
    .update(raw)
    .digest("hex")
}

export function sign(key, { role, path, raw, now = Date.now() } = {}) {
  if (typeof key !== "string" || key.length < 32) {
    throw Error("Missing bridge secret")
  }

  const ts = String(now),
    nonce = randomBytes(16).toString("hex")

  return {
    "content-type": "application/json",
    "x-tas-time": ts,
    "x-tas-nonce": nonce,
    "x-tas-signature": digest(key, {
      role,
      path,
      ts,
      nonce,
      raw,
    }),
  }
}

export function verify(
  key,
  { role, path, raw, headers, consume, now = Date.now() } = {},
) {
  const ts = headers["x-tas-time"],
    nonce = headers["x-tas-nonce"],
    sig = headers["x-tas-signature"]

  if (
    typeof key !== "string" ||
    key.length < 32 ||
    typeof ts !== "string" ||
    !/^\d{13}$/.test(ts) ||
    Math.abs(now - Number(ts)) > 30000 ||
    typeof nonce !== "string" ||
    !/^[a-f0-9]{32}$/.test(nonce) ||
    !Buffer.isBuffer(raw) ||
    raw.length > (path === "/internal/voice/turn" ? 300000 : 16384) ||
    !eqHex(
      sig,
      digest(key, {
        role,
        path,
        ts,
        nonce,
        raw,
      }),
    )
  ) {
    return false
  }

  return consume(`${role}:${nonce}`, now) === true
}

export async function signedPost({
  url,
  role,
  key,
  body,
  fetcher = fetch,
  signal,
}) {
  signal?.throwIfAborted()
  const target = new URL(url)

  if (
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    !(
      target.protocol === "https:" ||
      (target.protocol === "http:" && target.hostname === "127.0.0.1")
    )
  ) {
    throw Error("Unsafe bridge URL")
  }

  const raw = Buffer.from(JSON.stringify(body))
  const res = await fetcher(target, {
    method: "POST",
    headers: sign(key, {
      role,
      path: target.pathname,
      raw,
    }),
    body: raw,
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
      : AbortSignal.timeout(5000),
    redirect: "error",
  })

  if (!res.ok) {
    throw Error("Authority unavailable")
  }

  const bytes = await res.arrayBuffer()

  if (bytes.byteLength > 16384) {
    throw Error("Authority response oversized")
  }

  return JSON.parse(Buffer.from(bytes).toString())
}

export function verifyCrisp(raw, headers, { key, now = Date.now() } = {}) {
  const ts = headers["x-crisp-request-timestamp"],
    sig = headers["x-crisp-signature"]

  if (
    typeof key !== "string" ||
    key.length < 16 ||
    typeof ts !== "string" ||
    !/^\d{10,13}$/.test(ts) ||
    !Buffer.isBuffer(raw) ||
    raw.length > 262144
  ) {
    return false
  }

  const ms = ts.length === 10 ? Number(ts) * 1000 : Number(ts)

  if (Math.abs(now - ms) > 300000) {
    return false
  }

  // Crisp documents signing the serialized full JSON: preserve raw bytes.
  return eqHex(
    sig,
    createHmac("sha256", key)
      .update(`[${ts};`)
      .update(raw)
      .update("]")
      .digest("hex"),
  )
}
