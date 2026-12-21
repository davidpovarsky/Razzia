import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import { activityPseudonym } from "./activity-privacy"

export const ACTIVITY_SESSION_COOKIE = "tadazz_activity_session"

export const ACTIVITY_SESSION_SECONDS = 1800

export const activityCookieOptions = () => ({
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "Lax" as const,
})

const key = () => process.env.TADAZZ_ACTIVITY_HMAC_KEY
const signature = (payload: string) =>
  createHmac("sha256", requiredActivityKey())
    .update(`activity-cookie-v1:${payload}`)
    .digest("hex")

/** A signed optional cookie, created only after explicit browser consent. */
export function readActivityBrowserSession(c: Context): string | null {
  const value = getCookie(c, ACTIVITY_SESSION_COOKIE)

  if (!value || value.length > 180 || (key()?.length ?? 0) < 32) {
    return null
  }

  const match = /^([a-f0-9-]{36})\.(\d{13})\.([a-f0-9]{64})$/u.exec(value)

  if (!match) {
    return null
  }

  const issued = Number(match[2])

  if (
    issued > Date.now() + 1000 ||
    Date.now() - issued > ACTIVITY_SESSION_SECONDS * 1000
  ) {
    return null
  }

  const expected = Buffer.from(signature(`${match[1]}.${match[2]}`), "hex")

  return timingSafeEqual(expected, Buffer.from(match[3], "hex"))
    ? match[1]
    : null
}

/** Links consented visits with later authenticated actions in the same session. */
export function activityBrowserSessionId(c: Context): string | null {
  const session = readActivityBrowserSession(c)

  return session ? activityPseudonym("session", session) : null
}

export function createActivityBrowserSession(
  c: Context,
): { raw: string; id: string } | null {
  if ((key()?.length ?? 0) < 32) {
    return null
  }

  const raw = randomUUID()
  const id = activityPseudonym("session", raw)

  if (!id) {
    return null
  }

  const payload = `${raw}.${Date.now()}`
  setCookie(c, ACTIVITY_SESSION_COOKIE, `${payload}.${signature(payload)}`, {
    ...activityCookieOptions(),
    maxAge: ACTIVITY_SESSION_SECONDS,
  })

  return { raw, id }
}

function requiredActivityKey(): string {
  const secret = key()

  if (secret === undefined) {
    throw new Error("Activity signing key is unavailable")
  }

  return secret
}
