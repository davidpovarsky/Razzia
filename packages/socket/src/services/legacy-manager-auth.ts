import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { getConnInfo } from "@hono/node-server/conninfo"
import type { Context } from "hono"
import { managedClientRateAddress } from "./managed-client-rate-limit"

/** Untrusted forwarding headers never choose a password-attempt bucket. */
export function legacyManagerRateKey(c: Context): string {
  let peerAddress: string | undefined = undefined

  try {
    peerAddress = getConnInfo(c).remote.address
  } catch {
    // In-process requests and unsupported adapters share the fallback bucket.
  }

  const address = managedClientRateAddress({
    peerAddress,
    canonicalHeader: c.req.header("X-Tadazz-Client-IP"),
    rawHeaders: (c.env as { incoming?: { rawHeaders?: unknown } } | undefined)
      ?.incoming?.rawHeaders,
    requestHost: c.req.header("Host"),
    canonicalHost: process.env.TADAZZ_MANAGED_CLIENT_PROXY_HOST,
    trustLoopback: process.env.TADAZZ_MANAGED_CLIENT_TRUST_PROXY === "loopback",
  })

  return `legacy-manager:${createHmac("sha256", process.env.JWT_SECRET ?? "")
    .update(address)
    .digest("hex")}`
}

const windowMs = 15 * 60 * 1000
const buckets = new Map<string, { periodAt: number; attempts: number }>()
let pruneAfter = 0

/** This budget covers legacy administrator guesses, never players or games. */
export function admitLegacyManagerLogin(c: Context): boolean {
  const now = Date.now()

  if (now >= pruneAfter) {
    for (const [key, bucket] of buckets) {
      if (now - bucket.periodAt >= windowMs) {
        buckets.delete(key)
      }
    }
    pruneAfter = now + 60_000
  }

  const peerKey = legacyManagerRateKey(c)
  // Bound unauthenticated peer bookkeeping; overflow still has a budget.
  // Account mode's database stays disabled in this compatibility route.
  const key = buckets.has(peerKey) || buckets.size < 4096 ? peerKey : "overflow"
  const bucket = buckets.get(key)

  if (!bucket || now - bucket.periodAt >= windowMs) {
    buckets.set(key, { periodAt: now, attempts: 1 })

    return true
  }

  if (bucket.attempts >= 12) {
    return false
  }

  bucket.attempts += 1

  return true
}

/** Fixed-size digests avoid a length-dependent comparison of the secret. */
export function matchesLegacyManagerPassword(
  supplied: string,
  expected: string,
): boolean {
  return timingSafeEqual(
    createHash("sha256").update(supplied).digest(),
    createHash("sha256").update(expected).digest(),
  )
}
