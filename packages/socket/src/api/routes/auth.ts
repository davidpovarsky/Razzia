import { accountsEnabled } from "@razzia/socket/services/account-scope"
import { availableSocialProviders } from "@razzia/socket/services/social-identity"
import { socialAuth } from "./social-auth"
import {
  canRefreshAsPlayer,
  retireManagerClaims,
} from "@razzia/socket/services/account-session-policy"
import { deleteCookie } from "hono/cookie"
import {
  resumeAccountBrowser,
  retireAccountBrowser,
} from "../../services/account-browser-cookie"
import { zValidator } from "@hono/zod-validator"
import { SESSION_ROLES } from "@razzia/common/constants"
import type { SessionClaims, SessionResponse } from "@razzia/common/types/auth"
import {
  managerLoginValidator,
  sessionRequestValidator,
} from "@razzia/common/validators/auth"
import { readClaims } from "@razzia/socket/api/middleware"
import { isManagedClientRequest } from "@razzia/socket/services/managed-client-session"
import { i18nHook } from "@razzia/socket/api/validation"
import { managerPassword } from "@razzia/socket/env"
import {
  admitLegacyManagerLogin,
  matchesLegacyManagerPassword,
} from "@razzia/socket/services/legacy-manager-auth"
import { isAccountConnectionValid } from "@razzia/socket/services/account-auth"
import {
  mintToken,
  newClientId,
  verifyIgnoringExpiry,
  verifyToken,
} from "@razzia/socket/services/auth"
import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"
import { JwtTokenExpired } from "hono/utils/jwt/types"
import { StatusCodes } from "http-status-codes"
import {
  activityContextForClaims,
  activityFailure,
  activityLogin,
} from "../../services/activity-instrumentation"
import { recordActivity } from "../../services/activity-runtime"

const readRequestToken = async (c: Context): Promise<string | undefined> => {
  try {
    const result = sessionRequestValidator.safeParse(await c.req.json())

    if (result.success && result.data.token) {
      return result.data.token
    }
  } catch {
    /* Empty */
  }

  const header = c.req.header("Authorization")

  return header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : undefined
}

const freshPlayerSession = (): Promise<SessionResponse> =>
  mintToken(newClientId(), SESSION_ROLES.PLAYER)

const readLogoutClaims = async (
  c: Context,
): Promise<SessionClaims | undefined> => {
  const active = await readClaims(c)

  if (active) {
    return active
  }

  const header = c.req.header("Authorization")

  if (!accountsEnabled() || !header?.startsWith("Bearer ")) {
    return undefined
  }

  try {
    // An expired signed owner session can retire only its own retained anchor.
    // This fallback is exclusive to logout and never grants owner access.
    const expired = await verifyIgnoringExpiry(header.slice("Bearer ".length))

    if (
      expired.role === SESSION_ROLES.MANAGER &&
      !("managedClientId" in expired) &&
      expired.exp * 1000 <= Date.now() &&
      expired.sid &&
      isAccountConnectionValid(expired.sub, expired.sid)
    ) {
      return expired
    }
  } catch {
    /* Empty */
  }

  return undefined
}

const routes = new Hono()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "no-store")
    await next()
  })
  // Applies to token/password JSON and existing bounded OAuth callbacks.
  .use("*", bodyLimit({ maxSize: 16_384 }))
  .get("/mode", (c) =>
    c.json({
      accountsEnabled: accountsEnabled(),
      socialProviders: availableSocialProviders(),
    }),
  )
  .route("/", socialAuth)
  .post("/session", async (c) => {
    if (isManagedClientRequest(c)) {
      return c.json({ error: "client-session-expired" }, 401)
    }

    const token = await readRequestToken(c)

    if (!token) {
      return c.json(
        (await resumeAccountBrowser(c)) ?? (await freshPlayerSession()),
      )
    }

    let claims: SessionClaims | undefined = undefined
    let expiredClaims: SessionClaims | undefined = undefined

    try {
      claims = await verifyToken(token)
    } catch (error) {
      if (error instanceof JwtTokenExpired) {
        try {
          expiredClaims = await verifyIgnoringExpiry(token)
        } catch {
          /* An invalid token is not an owner credential. */
        }
      }
    }

    if (claims) {
      if (claims.managedClientId) {
        return c.json({ error: "client-session-expired" }, 401)
      }

      if (
        claims.role === SESSION_ROLES.MANAGER &&
        claims.exp - Math.floor(Date.now() / 1000) <= 60
      ) {
        const renewed = await resumeAccountBrowser(c, claims)

        if (renewed) {
          return c.json(renewed)
        }
      }

      return c.json({
        token,
        clientId: claims.sub,
        role: claims.role,
        expiresAt: claims.exp,
      } satisfies SessionResponse)
    }

    if (expiredClaims) {
      if (canRefreshAsPlayer(expiredClaims)) {
        return c.json(await mintToken(expiredClaims.sub, SESSION_ROLES.PLAYER))
      }

      // Independently authenticate the browser, never the expired JWT.
      // A transient persistence error propagates instead of becoming logout.
      const renewed = await resumeAccountBrowser(c, expiredClaims)

      if (renewed) {
        return c.json(renewed)
      }
    }

    deleteCookie(c, "tdz_media_auth", { path: "/media" })

    return c.json(await freshPlayerSession())
  })
  .post(
    "/manager",
    zValidator("json", managerLoginValidator, i18nHook),
    async (c) => {
      const { password } = c.req.valid("json")

      if (accountsEnabled() || !managerPassword) {
        return c.json(
          { error: "errors:manager.passwordNotConfigured" },
          StatusCodes.FORBIDDEN,
        )
      }

      if (!admitLegacyManagerLogin(c)) {
        activityFailure(c, "auth.failure", "rate_limited")
        c.header("Retry-After", String(15 * 60))

        return c.json({ error: "too-many-requests" }, 429)
      }

      if (!matchesLegacyManagerPassword(password, managerPassword)) {
        activityFailure(c, "auth.failure")

        return c.json(
          { error: "errors:manager.invalidPassword" },
          StatusCodes.FORBIDDEN,
        )
      }

      const claims = await readClaims(c)
      const session = await mintToken(
        claims?.sub ?? newClientId(),
        SESSION_ROLES.MANAGER,
      )
      await activityLogin(session.clientId, session.token, {
        context: c,
        method: "password",
      })

      return c.json(session)
    },
  )
  .post("/logout", async (c) => {
    if (isManagedClientRequest(c)) {
      return c.json({ error: "client-session-expired" }, 401)
    }

    const claims = await readLogoutClaims(c)
    const retiredBrowser = retireAccountBrowser(c)

    if (!claims) {
      if (retiredBrowser) {
        deleteCookie(c, "tdz_media_auth", { path: "/media" })

        return c.json(await freshPlayerSession())
      }

      return c.json(
        { error: "errors:auth.unauthorized" },
        StatusCodes.UNAUTHORIZED,
      )
    }

    const activity = activityContextForClaims(claims, c)
    retireManagerClaims(claims)
    deleteCookie(c, "tdz_media_auth", { path: "/media" })
    recordActivity({
      ...activity,
      name: "auth.logout",
      outcome: "success",
      metadata: { method: "session" },
    })

    return c.json(
      await mintToken(
        accountsEnabled() ? newClientId() : claims.sub,
        SESSION_ROLES.PLAYER,
      ),
    )
  })

export const auth = routes
