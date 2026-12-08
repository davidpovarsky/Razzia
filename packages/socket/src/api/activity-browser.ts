import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { deleteCookie } from "hono/cookie"
import { browserActivityBatchSchema } from "@razzia/common/validators/activity"
import { readClaims } from "./middleware"
import { sameOriginManagedTransport } from "../services/managed-client-session"
import { activityContextForClaims } from "../services/activity-instrumentation"
import { activityPseudonym } from "../services/activity-privacy"
import { activityEnabled, recordActivity } from "../services/activity-runtime"
import {
  ACTIVITY_SESSION_COOKIE,
  ACTIVITY_SESSION_SECONDS,
  activityCookieOptions,
  readActivityBrowserSession,
  createActivityBrowserSession,
} from "../services/activity-browser-session"
const buckets = new Map<
  string,
  {
    at: number
    count: number
  }
>()
const key = () => process.env.TADAZZ_ACTIVITY_HMAC_KEY
const enabled = () =>
  activityEnabled() &&
  process.env.TADAZZ_ACTIVITY_BROWSER_ENABLED === "true" &&
  (key()?.length ?? 0) >= 32
function limited(id: string, ceiling: number): boolean {
  const now = Date.now()

  if (buckets.size > 1000) {
    for (const [entry, value] of buckets) {
      if (now - value.at >= 60000) {
        buckets.delete(entry)
      }
    }
  }

  const value = buckets.get(id)

  if (!value || now - value.at >= 60000) {
    if (buckets.size >= 5000) {
      return true
    }

    buckets.set(id, { at: now, count: 1 })

    return false
  }

  value.count += 1

  return value.count > ceiling
}

/** Optional first-party observations only. No identifier exists before opt-in. */
export const activityBrowser = new Hono()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "no-store")
    await next()
  })
  .get("/", (c) =>
    c.json({
      enabled: enabled(),
      consentRequired: true,
      sessionLifetimeSeconds: ACTIVITY_SESSION_SECONDS,
      allowedCampaigns: (process.env.TADAZZ_ACTIVITY_ALLOWED_CAMPAIGNS ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter((value) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(value))
        .slice(0, 128),
    }),
  )
  .use("*", async (c, next) => {
    if (
      !sameOriginManagedTransport(
        c.req.header("Origin"),
        c.req.header("Host") ?? new URL(c.req.url).host,
      )
    ) {
      return c.json({ error: "same-origin-required" }, 403)
    }

    await next()
  })
  .delete("/", (c) => {
    deleteCookie(c, ACTIVITY_SESSION_COOKIE, activityCookieOptions())

    return c.json({ cleared: true })
  })
  .use(
    bodyLimit({
      maxSize: 32768,
      onError: (c) => c.json({ error: "activity-batch-too-large" }, 413),
    }),
  )
  .post("/", async (c) => {
    if (!enabled()) {
      return c.json({ error: "activity-browser-disabled" }, 503)
    }

    if (limited("global", 3000)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    let body: unknown = undefined

    try {
      body = await c.req.json()
    } catch {
      return c.json({ error: "invalid-activity-batch" }, 400)
    }

    const result = browserActivityBatchSchema.safeParse(body)

    if (
      !result.success ||
      result.data.events.some(
        (event) => Date.parse(event.occurredAt) < Date.now() - 86400000,
      )
    ) {
      return c.json({ error: "invalid-activity-batch" }, 400)
    }

    const claims = await readClaims(c)
    const existing = readActivityBrowserSession(c)
    const sessionId = existing
      ? activityPseudonym("session", existing)
      : createActivityBrowserSession(c)?.id

    if (!sessionId) {
      return c.json({ error: "activity-browser-disabled" }, 503)
    }

    if (limited(sessionId, 120)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    const context = activityContextForClaims(claims, c)
    const receipts = result.data.events.map((event) =>
      recordActivity({
        ...context,
        eventId: event.eventId,
        occurredAt: event.occurredAt,
        name: event.name,
        source: "browser",
        evidence: "browser_observed",
        outcome: "observed",
        // Only the server-issued optional cookie identifies this browser session.
        sessionId,
        metadata: event.metadata,
        ...(event.name === "editor.previewed" ||
        (event.name === "error.client" && hasPreviewKind(event.metadata))
          ? {
              mode:
                event.metadata.previewKind === "demo"
                  ? ("demo" as const)
                  : ("preview" as const),
            }
          : {}),
      }),
    )

    if (receipts.some((receipt) => receipt.retryable)) {
      return c.json(
        {
          error: "activity-retry",
          accepted: receipts
            .filter((receipt) => receipt.accepted)
            .map((receipt) => receipt.eventId),
        },
        503,
      )
    }

    if (receipts.some((receipt) => !receipt.accepted)) {
      return c.json({ error: "invalid-activity-event" }, 400)
    }

    return c.json({ accepted: receipts.length }, 202)
  })

function hasPreviewKind(metadata: { previewKind?: unknown }): boolean {
  return metadata.previewKind !== undefined
}
