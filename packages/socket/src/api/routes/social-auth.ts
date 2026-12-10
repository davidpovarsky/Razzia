import { Hono, type Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import { SESSION_ROLES } from "@razzia/common/constants"
import { accountsEnabled } from "../../services/account-scope"
import { checkAccountConfiguration } from "../../services/account-db"
import { limitAction } from "../../services/account-auth"
import { ensureAccountStorage } from "../../services/account-directory"
import { mintToken } from "../../services/auth"
import { rememberAccountBrowser } from "../../services/account-browser-cookie"
import { retireManagedClientCookie } from "../../services/managed-client-session"
import {
  activityContextForAccount,
  activityFailure,
  activityLogin,
} from "../../services/activity-instrumentation"
import { recordActivity } from "../../services/activity-runtime"
import {
  isSocialProvider,
  socialAuthOrigin,
  socialAuthorizationUrl,
  socialIdentityVerifier,
  socialProviderConfig,
  type SocialIdentityVerifier,
  type SocialProvider,
} from "../../services/social-identity"
import {
  beginSocialLogin,
  completeSocialLogin,
  consumeSocialFlow,
  createSocialHandoff,
  discardSocialHandoff,
  SOCIAL_FLOW_SECONDS,
  SOCIAL_HANDOFF_SECONDS,
} from "../../services/social-login-store"

const secure = () => socialAuthOrigin()?.startsWith("https://") === true
const cookieName = (name: string) =>
  `${secure() ? "__Host-" : ""}tdz_social_${name}`
const cookieOptions = (provider?: SocialProvider) => ({
  path: "/",
  httpOnly: true,
  secure: secure(),
  // Apple returns a cross-site POST; its binding must accompany form_post.
  sameSite: provider === "apple" ? ("None" as const) : ("Lax" as const),
})
const noStore = (c: Context) => {
  c.header("Cache-Control", "no-store")
  c.header("Pragma", "no-cache")
  c.header("Referrer-Policy", "no-referrer")
}
const browserWrite = (c: Context) => {
  const origin = socialAuthOrigin()

  return (
    origin !== null &&
    c.req.header("Origin") === origin &&
    (!c.req.header("Sec-Fetch-Site") ||
      c.req.header("Sec-Fetch-Site") === "same-origin") &&
    c.req.header("Content-Type")?.split(";")[0].trim() === "application/json"
  )
}

async function smallBody(c: Context, max: number): Promise<string> {
  const reader = c.req.raw.body?.getReader()

  if (!reader) {
    return ""
  }

  const chunks: Uint8Array[] = []
  let size = 0

  const readNextChunk = async (): Promise<void> => {
    const { value, done } = await reader.read()

    if (done) {
      return
    }

    size += value.byteLength

    if (size > max) {
      throw new Error("request-too-large")
    }

    chunks.push(value)

    return readNextChunk()
  }

  try {
    await readNextChunk()
  } finally {
    await reader.cancel().catch(() => undefined)
  }

  return Buffer.concat(chunks).toString("utf8")
}

function pendingCookie(c: Context) {
  const value = getCookie(c, cookieName("complete")) ?? ""
  const match = /^(google|apple)\.([A-Za-z0-9_-]{43})$/u.exec(value)

  return match
    ? { provider: match[1] as SocialProvider, token: match[2] }
    : null
}

/** Factory allows provider-server fixtures without weakening production URLs. */
export function createSocialAuthRoutes(
  identityVerifier: Pick<
    SocialIdentityVerifier,
    "exchange"
  > = socialIdentityVerifier,
) {
  const routes = new Hono()
  routes.post("/:provider/start", async (c) => {
    noStore(c)
    const provider = c.req.param("provider")
    const config = isSocialProvider(provider)
      ? socialProviderConfig(provider)
      : null

    if (!config) {
      return c.json({ error: "social-provider-unavailable" }, 404)
    }

    if (!browserWrite(c)) {
      return c.json({ error: "invalid-origin" }, 403)
    }

    checkAccountConfiguration()

    if (!limitAction("social-start:global", 5000, 3600000)) {
      return c.json({ error: "too-many-requests" }, 429)
    }

    let returnTo: unknown = undefined

    try {
      const body: unknown = JSON.parse(await smallBody(c, 2048))

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new Error()
      }

      ;({ returnTo } = body as { returnTo?: unknown })
    } catch {
      return c.json({ error: "invalid-request" }, 400)
    }

    const flow = beginSocialLogin(config.provider, returnTo)
    setCookie(c, cookieName(config.provider), flow.browser, {
      ...cookieOptions(config.provider),
      maxAge: SOCIAL_FLOW_SECONDS,
    })

    return c.json({
      url: socialAuthorizationUrl(config, {
        state: flow.state,
        nonce: flow.nonce,
        verifier: flow.verifier,
      }),
    })
  })

  const callback = async (c: Context) => {
    noStore(c)
    const provider = c.req.param("provider")
    const config =
      provider && isSocialProvider(provider)
        ? socialProviderConfig(provider)
        : null

    if (!config) {
      return c.json({ error: "social-provider-unavailable" }, 404)
    }

    if (
      (config.provider === "google" && c.req.method !== "GET") ||
      (config.provider === "apple" && c.req.method !== "POST")
    ) {
      return c.json({ error: "invalid-request" }, 400)
    }

    checkAccountConfiguration()
    const failed = (
      reason: "cancelled" | "failed" = "failed",
      returnTo = "/studio",
    ) =>
      c.redirect(
        `/login?social=${reason}&returnTo=${encodeURIComponent(returnTo)}`,
        303,
      )

    try {
      if (
        c.req.method === "POST" &&
        c.req.header("Content-Type")?.split(";")[0].trim() !==
          "application/x-www-form-urlencoded"
      ) {
        return failed()
      }

      const parameters =
        c.req.method === "POST"
          ? new URLSearchParams(await smallBody(c, 16_384))
          : new URL(c.req.url).searchParams

      if (
        parameters.getAll("state").length !== 1 ||
        parameters.getAll("code").length > 1 ||
        parameters.getAll("error").length > 1
      ) {
        return failed()
      }

      const browser = getCookie(c, cookieName(config.provider))
      const flow = consumeSocialFlow(
        config.provider,
        parameters.get("state") ?? undefined,
        browser,
      )

      if (!flow || !browser) {
        return failed()
      }

      if (parameters.has("error")) {
        return failed("cancelled", flow.return_path)
      }

      const identity = await identityVerifier.exchange(config, {
        code: parameters.get("code") ?? "",
        nonce: flow.nonce,
        verifier: flow.verifier,
        startedAt: flow.created_at,
      })
      const handoff = createSocialHandoff(identity, browser, flow.return_path)
      setCookie(c, cookieName("complete"), `${config.provider}.${handoff}`, {
        ...cookieOptions(),
        maxAge: SOCIAL_HANDOFF_SECONDS,
      })
      // No bearer, authorization code or provider identity data goes into this URL.

      return c.redirect(
        `/login?social=complete&returnTo=${encodeURIComponent(flow.return_path)}`,
        303,
      )
    } catch {
      // Do not reflect provider error bodies, codes, claims or secret material.
      return failed()
    }
  }
  routes.get("/:provider/callback", callback)
  routes.post("/:provider/callback", callback)

  routes.post("/social/complete", async (c) => {
    noStore(c)

    if (!accountsEnabled()) {
      return c.json({ error: "accounts-disabled" }, 404)
    }

    if (!browserWrite(c)) {
      return c.json({ error: "invalid-origin" }, 403)
    }

    checkAccountConfiguration()
    const pending = pendingCookie(c)

    if (!pending || !socialProviderConfig(pending.provider)) {
      return c.json({ error: "social-session-expired" }, 401)
    }

    let password: string | undefined = undefined

    try {
      const body: unknown = JSON.parse(await smallBody(c, 2048))

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new Error()
      }

      const value = (body as { password?: unknown }).password

      if (
        value !== undefined &&
        (typeof value !== "string" ||
          value.length < 12 ||
          value.length > 128 ||
          Buffer.byteLength(value) > 256)
      ) {
        throw new Error()
      }

      password = value
    } catch {
      return c.json({ error: "invalid-request" }, 400)
    }

    try {
      const result = await completeSocialLogin(
        pending.token,
        getCookie(c, cookieName(pending.provider)),
        { provider: pending.provider, password },
      )

      if (result.status === "link_required") {
        return c.json(result)
      }

      if (result.createdAccount) {
        recordActivity({
          ...activityContextForAccount(result.account.id, c),
          name: "auth.signup",
          outcome: "success",
          dedupKey: `signup:${result.account.id}`,
          metadata: { method: "unknown", provenance: "accounts" },
        })
      }

      ensureAccountStorage(result.account.id)
      const session = await mintToken(result.account.id, SESSION_ROLES.MANAGER)
      await retireManagedClientCookie(c)
      await rememberAccountBrowser(c, session)
      setCookie(c, "tdz_media_auth", session.token, {
        path: "/media",
        httpOnly: true,
        secure: secure(),
        sameSite: "Lax",
        maxAge: 12 * 60 * 60,
      })
      deleteCookie(c, cookieName("complete"), cookieOptions())
      deleteCookie(
        c,
        cookieName(pending.provider),
        cookieOptions(pending.provider),
      )
      await activityLogin(result.account.id, session.token, {
        context: c,
        method: "unknown",
      })

      return c.json({
        ...session,
        email: result.account.email,
        returnTo: result.returnTo,
        status: "authenticated",
      })
    } catch (error) {
      activityFailure(c, "auth.failure")
      const code =
        error instanceof Error ? error.message : "social-login-failed"
      const publicErrors = [
        "invalid-credentials",
        "social-session-expired",
        "social-email-required",
        "social-email-verification-required",
        "social-account-unavailable",
        "social-link-required",
      ]

      return c.json(
        { error: publicErrors.includes(code) ? code : "social-login-failed" },
        401,
      )
    }
  })
  routes.post("/social/cancel", (c) => {
    noStore(c)

    if (!accountsEnabled()) {
      return c.json({ error: "accounts-disabled" }, 404)
    }

    if (!browserWrite(c)) {
      return c.json({ error: "invalid-origin" }, 403)
    }

    const pending = pendingCookie(c)

    if (pending) {
      discardSocialHandoff(pending.token)
      deleteCookie(
        c,
        cookieName(pending.provider),
        cookieOptions(pending.provider),
      )
    }

    deleteCookie(c, cookieName("complete"), cookieOptions())

    return c.json({ status: "cancelled" })
  })

  return routes
}

export const socialAuth = createSocialAuthRoutes()
