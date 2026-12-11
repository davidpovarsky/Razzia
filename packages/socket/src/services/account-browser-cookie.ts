import type { SessionClaims, SessionResponse } from "@razzia/common/types/auth"
import { SESSION_ROLES } from "@razzia/common/constants"
import type { Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import { accountsEnabled } from "./account-scope"
import {
  ACCOUNT_BROWSER_TTL,
  createAccountBrowserSession,
  forgetAccountBrowserCredential,
  revokeAccountBrowserSession,
} from "./account-browser-session"
import { refreshAccountBrowserToken, verifyToken } from "./auth"
import { sameOriginClientRequest } from "./managed-client-session"

export const ACCOUNT_BROWSER_COOKIE = "tdz_account_refresh"

const cookieOptions = (c: Context) => ({
  path: "/api",
  httpOnly: true,
  secure:
    process.env.NODE_ENV === "production" ||
    new URL(c.req.url).protocol === "https:",
  sameSite: "Strict" as const,
})

function browserCredential(c: Context): string | undefined {
  return accountsEnabled() && sameOriginClientRequest(c)
    ? getCookie(c, ACCOUNT_BROWSER_COOKIE)
    : undefined
}

export async function rememberAccountBrowser(
  c: Context,
  session: SessionResponse,
): Promise<void> {
  if (!accountsEnabled() || !sameOriginClientRequest(c)) {
    return
  }

  const owner = await verifyToken(session.token)

  if (
    owner.role !== SESSION_ROLES.MANAGER ||
    owner.managedClientId ||
    !owner.sid
  ) {
    return
  }

  const previous = browserCredential(c)
  const credential = createAccountBrowserSession(owner)

  if (previous) {
    forgetAccountBrowserCredential(previous)
  }

  setCookie(c, ACCOUNT_BROWSER_COOKIE, credential, {
    ...cookieOptions(c),
    maxAge: ACCOUNT_BROWSER_TTL,
  })
}

export async function resumeAccountBrowser(
  c: Context,
  expected?: SessionClaims,
): Promise<SessionResponse | null> {
  const credential = browserCredential(c)

  if (!credential) {
    return null
  }

  if (
    expected &&
    (expected.role !== SESSION_ROLES.MANAGER ||
      expected.managedClientId ||
      !expected.sid)
  ) {
    return null
  }

  const session = await refreshAccountBrowserToken(credential, expected)

  if (!session) {
    return null
  }

  setCookie(c, "tdz_media_auth", session.token, {
    ...cookieOptions(c),
    path: "/media",
    sameSite: "Lax",
    maxAge: Math.max(0, session.expiresAt - Math.floor(Date.now() / 1000)),
  })

  return session
}

/** Explicit logout retires the cookie's own server-side session. */
export function retireAccountBrowser(c: Context): boolean {
  if (!accountsEnabled() || !sameOriginClientRequest(c)) {
    return false
  }

  const credential = browserCredential(c)
  const retired = credential ? revokeAccountBrowserSession(credential) : null
  deleteCookie(c, ACCOUNT_BROWSER_COOKIE, cookieOptions(c))

  return Boolean(retired)
}
