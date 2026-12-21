import { getConnInfo } from "@hono/node-server/conninfo"
import { randomUUID } from "node:crypto"
import { SESSION_ROLES } from "@razzia/common/constants"
import type { SessionClaims } from "@razzia/common/types/auth"
import type {
  ActivityEventInput,
  ActivityEventName,
} from "@razzia/common/types/activity"
import type { Context } from "hono"
import {
  ManagedClientStore,
  type ManagedClientPrincipal,
} from "./managed-clients"
import {
  activityPseudonym,
  classifyActivityActor,
  coarseActivityDevice,
  parseActivityActorConfig,
  resolveActivityCountry,
} from "./activity-privacy"
import { recordActivity } from "./activity-runtime"
import { verifyToken } from "./auth"
import { activityBrowserSessionId } from "./activity-browser-session"
import { localActivityCountry } from "./activity-geoip"

export type ActivityContext = Partial<Omit<ActivityEventInput, "name">>

const requestCorrelations = new WeakMap<Context, string>()

/** A context contains trusted application identities and coarse request facts only. */
function requestFacts(request?: Context): ActivityContext {
  if (!request) {
    return {}
  }

  let correlationId = requestCorrelations.get(request)

  if (!correlationId) {
    correlationId = randomUUID()
    requestCorrelations.set(request, correlationId)
  }

  let peerAddress: string | undefined = undefined

  try {
    peerAddress = getConnInfo(request).remote.address
  } catch {
    /* In-process fixtures have no peer. */
  }

  return {
    correlationId,
    ...coarseActivityDevice(request.req.header("User-Agent")),
    ...resolveActivityCountry(
      { peerAddress, headers: request.req.raw.headers },
      {
        trustedProxyAddresses: new Set(
          (process.env.TADAZZ_ACTIVITY_TRUSTED_PROXIES ?? "")
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        ),
        trustedCountryHeader:
          process.env.TADAZZ_ACTIVITY_TRUSTED_COUNTRY_HEADER,
        trustedClientIpHeader: process.env.TADAZZ_ACTIVITY_TRUSTED_IP_HEADER,
        geoLookup: localActivityCountry,
      },
    ),
    actorClass: classifyActivityActor({
      userAgent: request.req.header("User-Agent"),
    }),
  }
}

export function activityContextForAccount(
  accountId: string,
  request?: Context,
  sessionId?: string,
): ActivityContext {
  return {
    ...requestFacts(request),
    tenantId: accountId,
    accountId,
    actorClass: classifyActivityActor({ accountId, authenticated: true }),
    sessionId:
      (request ? activityBrowserSessionId(request) : null) ??
      activityPseudonym("session", sessionId),
  }
}

export function activityContextForPrincipal(
  principal: ManagedClientPrincipal,
  request?: Context,
): ActivityContext {
  const policy = parseActivityActorConfig()

  return {
    ...requestFacts(request),
    tenantId: principal.ownerId,
    accountId: null,
    clientId: principal.id,
    sessionId:
      (request ? activityBrowserSessionId(request) : null) ??
      activityPseudonym("session", principal.sessionId),
    // A staff-owned customer is still a customer. A designated test account's
    // synthetic managed clients are fixtures; no country/name inference.
    actorClass: policy.testAccounts.has(principal.ownerId)
      ? "automated_test"
      : classifyActivityActor(
          { accountId: principal.id, managedClient: true },
          policy,
        ),
  }
}

/** Only call with claims already verified by native authentication middleware. */
export function activityContextForClaims(
  claims?: SessionClaims,
  request?: Context,
): ActivityContext {
  try {
    if (claims?.managedClientId) {
      const principal = new ManagedClientStore().session(claims.sub, claims.sid)

      return principal
        ? activityContextForPrincipal(principal, request)
        : requestFacts(request)
    }

    if (claims?.role === SESSION_ROLES.MANAGER) {
      return activityContextForAccount(claims.sub, request, claims.sid)
    }

    return requestFacts(request)
  } catch {
    return {}
  }
}

/** Capture context before logout/revocation; never pass request JSON or URLs. */
export function activityForRequest(
  name: ActivityEventName,
  request: Context,
  input: Omit<ActivityEventInput, "name"> = {},
) {
  const claims = request.get("claims") as SessionClaims | undefined

  return recordActivity({
    ...activityContextForClaims(claims, request),
    ...input,
    name,
  })
}

export function activityFailure(
  request: Context,
  name: "auth.failure" | "client.code.failed",
  reasonCode:
    | "unauthorized"
    | "rate_limited"
    | "invalid_request"
    | "unknown" = "unauthorized",
) {
  return recordActivity({
    ...requestFacts(request),
    name,
    outcome: "failure",
    metadata: { reasonCode },
  })
}

/** The token is generated locally and exists only long enough to recover its sid. */
export async function activityLogin(
  accountId: string,
  token: string,
  {
    context: request,
    method,
  }: {
    context: Context
    method: "password" | "code" | "session" | "unknown"
  },
) {
  let sessionId: string | undefined = undefined

  try {
    const claims = await verifyToken(token)

    if (claims.sub === accountId) {
      sessionId = claims.sid
    }
  } catch {
    /* Authentication already succeeded; telemetry must not change it. */
  }

  const occurrence = activityPseudonym("session", sessionId)

  return recordActivity({
    ...activityContextForAccount(accountId, request, sessionId),
    name: "auth.login",
    outcome: "success",
    metadata: { method },
    ...(occurrence ? { dedupKey: `login:${occurrence}` } : {}),
  })
}
