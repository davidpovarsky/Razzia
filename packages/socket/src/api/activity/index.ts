import { Hono, type Context } from "hono"
import { streamSSE } from "hono/streaming"
import { bodyLimit } from "hono/body-limit"
import { SESSION_ROLES } from "@razzia/common/constants"
import type { SessionClaims } from "@razzia/common/types/auth"
import type {
  ActivityEvent,
  ActivityFilters,
  ActivityOverview,
} from "@razzia/common/types/activity"
import { activityFiltersSchema } from "@razzia/common/validators/activity"
import { readClaims } from "../middleware"
import { activeAccount } from "../../services/account-auth"
import {
  ActivityStore,
  type ActivityScope,
} from "../../services/activity-store"
import {
  activityEnabled,
  activityEnvironment,
  activityHealth,
  getActivityStore,
  recordActivity,
} from "../../services/activity-runtime"
import { safeActivityCsvCell } from "../../services/activity-privacy"
import { ActivityCustomerDirectory } from "../../services/activity-directory"

export interface ActivityAdmin {
  accountId: string
  scope: ActivityScope
  global: boolean
  expiresAt: number
}

interface ActivityApiEnv {
  Variables: { activityAdmin: ActivityAdmin }
}
const ID = /^[A-Za-z0-9_:-]{1,128}$/u
const list = (value: string | undefined) =>
  new Set(
    (value ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => ID.test(s)),
  )

// Deliberately independent of customer MANAGER role. Browser headers cannot
// grant membership, a tenant, a test identity or global scope.
export function resolveActivityAdmin(
  claims: SessionClaims | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ActivityAdmin | null {
  if (
    !claims ||
    claims.role !== SESSION_ROLES.MANAGER ||
    claims.managedClientId ||
    !list(env.TADAZZ_ACTIVITY_ADMINS).has(claims.sub)
  ) {
    return null
  }

  if (list(env.TADAZZ_ACTIVITY_GLOBAL_ADMINS).has(claims.sub)) {
    return {
      accountId: claims.sub,
      scope: {},
      global: true,
      expiresAt: claims.exp * 1000,
    }
  }

  let configured: unknown = {}

  try {
    configured = JSON.parse(env.TADAZZ_ACTIVITY_ADMIN_TENANTS ?? "{}")
  } catch {
    return null
  }

  if (
    !configured ||
    typeof configured !== "object" ||
    Array.isArray(configured)
  ) {
    return null
  }

  const value = (configured as Record<string, unknown>)[claims.sub]
  const tenants = value === undefined ? [claims.sub] : value

  if (
    !Array.isArray(tenants) ||
    !tenants.length ||
    tenants.length > 100 ||
    tenants.some((id) => typeof id !== "string" || !ID.test(id))
  ) {
    return null
  }

  return {
    accountId: claims.sub,
    scope: { tenants: [...new Set(tenants)] },
    global: false,
    expiresAt: claims.exp * 1000,
  }
}

export interface ActivityRouterOptions {
  authenticate?: (c: Context) => Promise<SessionClaims | undefined>
  isAccountActive?: (accountId: string) => boolean
  store?: () => ActivityStore | undefined
  enabled?: () => boolean
  adminEnvironment?: () => NodeJS.ProcessEnv
  customerDirectory?: ActivityCustomerDirectory
  /** Only the existing in-memory room registry may provide authoritative live counts. */
  liveSnapshot?: (
    filters: ActivityFilters,
    scope: ActivityScope,
  ) => Pick<ActivityOverview, "liveRooms" | "peakParticipants">
}

const queryFields = [
  "from",
  "to",
  "timezone",
  "actorClass",
  "mode",
  "source",
  "environment",
  "tenantId",
  "clientId",
  "quizId",
  "roomId",
  "name",
  "q",
  "cursor",
  "limit",
] as const

function parseFilters(c: Context): ActivityFilters {
  const to = new Date().toISOString(),
    from = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const values: Record<string, unknown> = {
    from,
    to,
    timezone: "UTC",
    actorClass: "customer",
    mode: "all",
    source: "all",
    environment: activityEnvironment(),
    limit: 50,
  }
  for (const field of queryFields) {
    const value = c.req.query(field)

    if (value !== undefined) {
      values[field] = value
    }
  }

  return activityFiltersSchema.parse(values)
}
const exportRow = (event: ActivityEvent) => ({
  eventId: event.eventId,
  occurredAt: event.occurredAt,
  name: event.name,
  source: event.source,
  evidence: event.evidence,
  outcome: event.outcome,
  tenantId: event.tenantId,
  accountId: event.accountId,
  clientId: event.clientId,
  quizId: event.quizId,
  roomId: event.roomId,
  actorClass: event.actorClass,
  environment: event.environment,
  mode: event.mode,
  countryCode: event.countryCode,
  countrySource: event.countrySource,
})

export function createActivityRouter(options: ActivityRouterOptions = {}) {
  const getStore = options.store ?? getActivityStore
  const enabled = options.enabled ?? activityEnabled
  const authenticate = options.authenticate ?? readClaims
  const accountActive =
    options.isAccountActive ?? ((id: string) => Boolean(activeAccount(id)))
  const directory =
    options.customerDirectory ??
    (options.store ? undefined : new ActivityCustomerDirectory())
  const buckets = new Map<string, { at: number; count: number }>()
  const streams = new Map<string, number>()
  const limited = (key: string, limit: number) => {
    const now = Date.now()

    if (buckets.size > 1000) {
      for (const [k, v] of buckets) {
        if (now - v.at >= 60_000) {
          buckets.delete(k)
        }
      }
    }

    const bucket = buckets.get(key)

    if (!bucket || now - bucket.at >= 60_000) {
      if (buckets.size > 2000) {
        return true
      }

      buckets.set(key, { at: now, count: 1 })

      return false
    }

    bucket.count++

    return bucket.count > limit
  }
  const router = new Hono<ActivityApiEnv>()
  router.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store")
    c.header("X-Content-Type-Options", "nosniff")
    const claims = await authenticate(c)

    if (!claims) {
      return c.json({ error: "unauthorized" }, 401)
    }

    const admin = resolveActivityAdmin(
      claims,
      options.adminEnvironment?.() ?? process.env,
    )

    if (
      !admin ||
      admin.expiresAt <= Date.now() ||
      !accountActive(admin.accountId)
    ) {
      return c.json({ error: "activity-admin-required" }, 403)
    }

    if (limited(`${admin.accountId}:requests`, 120)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    c.set("activityAdmin", admin)
    await next()
  })
  router.onError((error, c) => {
    // No SQL, request path, query, event or exception payload enters responses.
    if (error.name === "ZodError" || /Invalid .*cursor/u.test(error.message)) {
      return c.json({ error: "invalid-activity-query" }, 400)
    }

    return c.json({ error: "activity-unavailable" }, 503)
  })
  router.get("/capabilities", (c) => {
    const admin = c.get("activityAdmin")

    return c.json({
      enabled: enabled(),
      schemaVersion: 1,
      environment: activityEnvironment(),
      role: "activity_admin",
      scope: admin.global ? "platform" : "tenant",
      tenantIds: admin.scope.tenants ?? [],
      browserTracking:
        process.env.TADAZZ_ACTIVITY_BROWSER_ENABLED === "true"
          ? "consent_required"
          : "disabled",
      maximumExportRows: 10000,
    })
  })
  const context = (c: Context<ActivityApiEnv>) => {
    if (!enabled()) {
      return null
    }

    const store = getStore(),
      admin = c.get("activityAdmin"),
      filters = parseFilters(c)

    if (
      filters.tenantId &&
      admin.scope.tenants &&
      !admin.scope.tenants.includes(filters.tenantId)
    ) {
      return { forbidden: true as const }
    }

    return store ? { store, admin, filters, forbidden: false as const } : null
  }
  const audit = (
    store: ActivityStore,
    admin: ActivityAdmin,
    filters: ActivityFilters,
    view: string,
    count: number,
  ) => {
    // Audit before serializing authorized data; unavailable audit fails closed.
    store.audit(admin.accountId, view, admin.scope, filters, count)
  }
  router.get("/overview", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    const value = ctx.store.overview(ctx.filters, ctx.admin.scope)

    if (options.liveSnapshot) {
      const live = options.liveSnapshot(ctx.filters, ctx.admin.scope)
      value.liveRooms = live.liveRooms
      value.peakParticipants = Math.max(
        value.peakParticipants,
        live.peakParticipants,
      )
    } else {
      value.coverage.notes.push(
        "Current live-room count is unavailable without an authoritative runtime registry snapshot.",
      )
    }

    audit(ctx.store, ctx.admin, ctx.filters, "overview", 1)

    return c.json(value)
  })
  router.get("/events", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    const value = ctx.store.events(ctx.filters, ctx.admin.scope)
    audit(ctx.store, ctx.admin, ctx.filters, "events", value.items.length)

    return c.json(value)
  })
  router.get("/customers", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    const search = ctx.filters.q
      ? directory?.search(ctx.filters.q, ctx.admin.scope, ctx.filters.tenantId)
      : undefined
    const value = ctx.store.customers(
      ctx.filters,
      ctx.admin.scope,
      search?.matches,
    )

    if (directory) {
      value.items = directory.enrich(value.items, ctx.admin.scope)
    }

    if (search?.truncated) {
      c.header("X-Activity-Customer-Search-Truncated", "true")
      value.searchTruncated = true
    }

    audit(ctx.store, ctx.admin, ctx.filters, "customers", value.items.length)

    return c.json(value)
  })
  router.get("/customers/:id/timeline", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    const id = c.req.param("id")

    if (!ID.test(id)) {
      return c.json({ error: "invalid-subject" }, 400)
    }

    const subject = c.req.query("subject") ?? "client"

    if (!["client", "account"].includes(subject)) {
      return c.json({ error: "invalid-subject" }, 400)
    }

    if (subject === "account") {
      // Account IDs are stable tenant identifiers in the existing account store.
      if (ctx.admin.scope.tenants && !ctx.admin.scope.tenants.includes(id)) {
        return c.json({ error: "tenant-forbidden" }, 403)
      }

      ctx.filters.tenantId = id
    } else {
      ctx.filters.clientId = id
    }

    const value = ctx.store.events(ctx.filters, ctx.admin.scope)
    audit(ctx.store, ctx.admin, ctx.filters, "timeline", value.items.length)

    return c.json(value)
  })
  router.get("/funnel", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    const unit = c.req.query("unit") ?? "account",
      hours = Number(c.req.query("windowHours") ?? 24)

    if (
      !["account", "session"].includes(unit) ||
      !Number.isInteger(hours) ||
      hours < 1 ||
      hours > 168
    ) {
      return c.json({ error: "invalid-funnel" }, 400)
    }

    const value = ctx.store.funnel(
      ctx.filters,
      ctx.admin.scope,
      unit as "account" | "session",
      hours,
    )
    audit(ctx.store, ctx.admin, ctx.filters, "funnel", value.stages.length)

    return c.json(value)
  })
  router.get("/health", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }
    // Ingestion/storage counters are system-wide. Scoped tenant admins may use
    // their error-event filters, but may not read other tenants' global counts.

    if (!ctx.admin.global) {
      return c.json({ error: "platform-scope-required" }, 403)
    }

    const value = options.store
      ? ctx.store.health(ctx.filters, ctx.admin.scope)
      : activityHealth(ctx.filters, ctx.admin.scope)
    audit(ctx.store, ctx.admin, ctx.filters, "health", 1)

    return c.json(value)
  })
  router.get("/export", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }

    if (limited(`${ctx.admin.accountId}:export`, 5)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    const format = c.req.query("format") ?? "csv"

    if (!["csv", "json"].includes(format)) {
      return c.json({ error: "invalid-export-format" }, 400)
    }

    const rows: Array<ReturnType<typeof exportRow>> = []
    let cursor: string | undefined

    do {
      const page = ctx.store.events(
        { ...ctx.filters, limit: 200, cursor },
        ctx.admin.scope,
      )
      rows.push(...page.items.map(exportRow))
      cursor = page.nextCursor ?? undefined
    } while (cursor && rows.length < 10000)

    audit(ctx.store, ctx.admin, ctx.filters, "export", rows.length)
    recordActivity({
      name: "admin.exported",
      accountId: ctx.admin.accountId,
      outcome: "success",
      metadata: {
        rows: rows.length,
        format: format as "csv" | "json",
        scope: ctx.admin.global ? "platform" : "tenant",
      },
    })
    c.header(
      "Content-Disposition",
      `attachment; filename="tadazz-activity.${format}"`,
    )
    c.header("X-Activity-Export-Truncated", cursor ? "true" : "false")

    if (format === "json") {
      return c.json({
        items: rows,
        truncated: Boolean(cursor),
        generatedAt: new Date().toISOString(),
      })
    }

    const headers = Object.keys(exportRow({} as ActivityEvent))
    const body = [
      headers.join(","),
      ...rows.map((row) =>
        headers
          .map((key) => safeActivityCsvCell(row[key as keyof typeof row] ?? ""))
          .join(","),
      ),
    ].join("\r\n")
    c.header("Content-Type", "text/csv; charset=utf-8")

    return c.body(body)
  })
  router.get("/stream", (c) => {
    const ctx = context(c)

    if (!ctx) {
      return c.json({ error: "activity-disabled" }, 503)
    }

    if (ctx.forbidden) {
      return c.json({ error: "tenant-forbidden" }, 403)
    }
    // An omitted end means a live tail for this bounded stream lifetime. An
    // explicit historical end remains authoritative in eventsSince.

    if (c.req.query("to") === undefined) {
      ctx.filters.to = new Date(Date.now() + 121_000).toISOString()
    }

    if ((streams.get(ctx.admin.accountId) ?? 0) >= 2) {
      return c.json({ error: "stream-limit" }, 429)
    }

    const raw = c.req.header("Last-Event-ID") ?? c.req.query("after")
    let cursor = raw ? Number(raw) : ctx.store.latestSequence()

    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      return c.json({ error: "invalid-stream-cursor" }, 400)
    }

    audit(ctx.store, ctx.admin, ctx.filters, "stream", 0)
    streams.set(
      ctx.admin.accountId,
      (streams.get(ctx.admin.accountId) ?? 0) + 1,
    )
    c.header("X-Accel-Buffering", "no")

    return streamSSE(c, async (stream) => {
      let closed = false
      stream.onAbort(() => {
        closed = true
      })
      const started = Date.now()
      const originalTenants = JSON.stringify(
        [...(ctx.admin.scope.tenants ?? [])].sort(),
      )
      const stillAuthorized = async () => {
        if (closed || !enabled() || getStore() !== ctx.store) {
          return false
        }

        try {
          // ReadClaims rechecks the original bearer token against its revocable
          // account session. Do not keep a once-authorized stream alive after
          // logout, account disablement or an administrator/scope change.
          const claims = await authenticate(c)
          const current = resolveActivityAdmin(
            claims,
            options.adminEnvironment?.() ?? process.env,
          )

          return Boolean(
            current &&
            current.accountId === ctx.admin.accountId &&
            current.expiresAt > Date.now() &&
            accountActive(current.accountId) &&
            current.global === ctx.admin.global &&
            JSON.stringify([...(current.scope.tenants ?? [])].sort()) ===
              originalTenants,
          )
        } catch {
          return false
        }
      }

      try {
        while (
          !closed &&
          Date.now() - started < 120_000 &&
          Date.now() < ctx.admin.expiresAt
        ) {
          if (!(await stillAuthorized())) {
            break
          }

          const events = ctx.store.eventsSince(
            cursor,
            ctx.filters,
            ctx.admin.scope,
          )
          for (const event of events) {
            // A slow reader can hold a batch in memory. Revalidate before each
            // emission so backpressure cannot prolong revoked access.
            if (!(await stillAuthorized())) {
              closed = true

              break
            }

            cursor = event.sequence
            await stream.writeSSE({
              id: String(cursor),
              event: "activity",
              data: JSON.stringify({
                type: "event",
                cursor: String(cursor),
                event,
                generatedAt: new Date().toISOString(),
              }),
            })
          }

          if (!(await stillAuthorized())) {
            break
          }

          await stream.writeSSE({
            event: "heartbeat",
            data: JSON.stringify({
              type: "heartbeat",
              cursor: String(cursor),
              generatedAt: new Date().toISOString(),
            }),
          })
          await stream.sleep(2000)
        }
      } finally {
        const remaining = (streams.get(ctx.admin.accountId) ?? 1) - 1

        if (remaining > 0) {
          streams.set(ctx.admin.accountId, remaining)
        } else {
          streams.delete(ctx.admin.accountId)
        }
      }
    })
  })
  router.post(
    "/privacy/erase",
    bodyLimit({
      maxSize: 2048,
      onError: (c) => c.json({ error: "request-too-large" }, 413),
    }),
    async (c) => {
      const ctx = context(c)

      if (!ctx) {
        return c.json({ error: "activity-disabled" }, 503)
      }

      if (ctx.forbidden) {
        return c.json({ error: "tenant-forbidden" }, 403)
      }

      if (c.req.header("X-Tadazz-Activity-Action") !== "erase-subject") {
        return c.json({ error: "explicit-action-required" }, 400)
      }

      if (limited(`${ctx.admin.accountId}:erase`, 5)) {
        return c.json({ error: "rate-limited" }, 429)
      }

      const text = await c.req.text()

      if (text.length > 2048) {
        return c.json({ error: "request-too-large" }, 413)
      }

      let body: Record<string, unknown>

      try {
        body = JSON.parse(text)
      } catch {
        return c.json({ error: "invalid-request" }, 400)
      }

      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        body.confirm !== true ||
        typeof body.tenantId !== "string" ||
        !ID.test(body.tenantId)
      ) {
        return c.json({ error: "invalid-request" }, 400)
      }

      if (
        ctx.admin.scope.tenants &&
        !ctx.admin.scope.tenants.includes(body.tenantId)
      ) {
        return c.json({ error: "tenant-forbidden" }, 403)
      }

      const keys = ["accountId", "clientId", "sessionId"].filter(
        (key) => body[key] !== undefined,
      )

      if (
        keys.length !== 1 ||
        typeof body[keys[0]] !== "string" ||
        !ID.test(String(body[keys[0]]))
      ) {
        return c.json({ error: "invalid-subject" }, 400)
      }

      audit(
        ctx.store,
        ctx.admin,
        { ...ctx.filters, tenantId: body.tenantId },
        "erase-request",
        0,
      )
      const deleted = ctx.store.eraseSubject(body.tenantId, {
        [keys[0]]: String(body[keys[0]]),
      })
      audit(
        ctx.store,
        ctx.admin,
        { ...ctx.filters, tenantId: body.tenantId },
        "erase-complete",
        deleted,
      )
      recordActivity({
        name: "privacy.subject.deleted",
        accountId: ctx.admin.accountId,
        outcome: "success",
        metadata: {
          deletedEvents: deleted,
          scope:
            keys[0] === "accountId"
              ? "account"
              : keys[0] === "clientId"
                ? "client"
                : "session",
        },
      })

      return c.json({ deletedEvents: deleted, purchaseLedgerChanged: false })
    },
  )

  return router
}

export const activity = createActivityRouter()
