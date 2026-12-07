import type { SessionClaims } from "@razzia/common/types/auth"
import type { ApiEnv } from "@razzia/socket/api/factory"
import type { Context, MiddlewareHandler } from "hono"
import { activityContextForClaims } from "./activity-instrumentation"
import { activityEnabled, recordActivity } from "./activity-runtime"

/** A measured request outcome without URL, query, headers, error text or body. */
export const observeActivityHttp: MiddlewareHandler = async (c, next) => {
  if (
    !activityEnabled() ||
    c.req.path.startsWith("/api/activity") ||
    c.req.path === "/api/health"
  ) {
    await next()

    return
  }

  const start = performance.now()

  try {
    await next()
  } finally {
    // Telemetry must not replace or delay a business response on failure.
    try {
      const claims = (c as Context<ApiEnv>).get("claims") as
        SessionClaims | undefined
      const identity = activityContextForClaims(claims, c)
      const latencyMs = Math.max(
        0,
        Math.round((performance.now() - start) * 100) / 100,
      )
      const statusCode = c.res.status
      recordActivity({
        ...identity,
        name: "health.sample",
        outcome: statusCode >= 500 ? "failure" : "observed",
        metadata: {
          component: "api",
          latencyMs,
          statusCode,
          available: statusCode < 500,
        },
      })

      if (statusCode >= 500) {
        recordActivity({
          ...identity,
          name: "error.server",
          outcome: "failure",
          metadata: {
            component: "api",
            reasonCode: "unknown",
            statusCode,
            latencyMs,
          },
        })
      }
    } catch {
      /* Observability failure never changes the requested operation. */
    }
  }
}
