import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import type {
  ActivityEvent,
  ActivityEventInput,
  ActivityFilters,
  ActivityHealth,
} from "@razzia/common/types/activity"
import {
  activityEventSchema,
  activityEventInputSchema,
} from "@razzia/common/validators/activity"
import { resolveConfigRoot } from "./config-scope"
import { resolveSiteMaintenance } from "./site-maintenance"
import {
  ActivityStore,
  type ActivityIngestReceipt,
  type ActivityScope,
} from "./activity-store"
import {
  classifyActivityActor,
  parseActivityActorConfig,
  sanitizeActivityMetadata,
} from "./activity-privacy"

let store: ActivityStore | undefined = undefined
let drainTimer: ReturnType<typeof setInterval> | undefined = undefined
let maintenanceTimer: ReturnType<typeof setInterval> | undefined = undefined
let unavailableEvents = 0
let lastStorageFailureAt: number | null = null
type RuntimeTask = "drain" | "maintenance"
const runtimeTaskFailures = new Map<RuntimeTask, number>()

// A background failure is not a lost event. Keep it visible until that same
// operation succeeds; an unrelated successful enqueue must not hide it.
function runStorageTask<T>(operation: RuntimeTask, task: () => T): T {
  try {
    const result = task()
    runtimeTaskFailures.delete(operation)

    return result
  } catch (error) {
    if (!runtimeTaskFailures.has(operation)) {
      runtimeTaskFailures.set(operation, Date.now())
    }

    throw error
  }
}

export const activityEnabled = () =>
  process.env.TADAZZ_ACTIVITY_ENABLED === "true"

export function activityEnvironment(): ActivityEvent["environment"] {
  const configured = process.env.TADAZZ_ACTIVITY_ENVIRONMENT

  if (
    ["production", "staging", "development", "test"].includes(configured ?? "")
  ) {
    return configured as ActivityEvent["environment"]
  }

  if (process.env.NODE_ENV === "production") {
    return "production"
  }

  return process.env.NODE_ENV === "test" ? "test" : "development"
}

const boundedInteger = (
  value: string | undefined,
  bounds: { fallback: number; min: number; max: number },
) => {
  const { fallback, min, max } = bounds
  const n = Number(value)

  return value && Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback
}

export function getActivityStore(): ActivityStore | undefined {
  if (!activityEnabled()) {
    return undefined
  }

  if (!store) {
    const follower = resolveSiteMaintenance().kind === "follower"
    store = new ActivityStore(
      resolve(resolveConfigRoot(), "tadazz-activity.sqlite"),
      {
        requirePreparedStore: follower,
        maxPending: boundedInteger(process.env.TADAZZ_ACTIVITY_MAX_PENDING, {
          fallback: 50_000,
          min: 100,
          max: 100_000,
        }),
        retentionDays: boundedInteger(
          process.env.TADAZZ_ACTIVITY_RETENTION_DAYS,
          { fallback: 90, min: 1, max: 365 },
        ),
        aggregateRetentionDays: boundedInteger(
          process.env.TADAZZ_ACTIVITY_AGGREGATE_RETENTION_DAYS,
          { fallback: 365, min: 1, max: 365 },
        ),
      },
    )
    if (!follower) {
      drainTimer = setInterval(() => {
        try {
          const target = store

          if (target) {
            runStorageTask("drain", () => target.drain(100))
          }
        } catch {
          // RunStorageTask retains the failure for the existing health endpoint.
        }
      }, 1000)
      maintenanceTimer = setInterval(() => {
        try {
          const target = store

          if (target) {
            runStorageTask("maintenance", () => target.maintain())
          }
        } catch {
          // Retention failures must remain visible even with no producer traffic.
        }
      }, 3_600_000)
      drainTimer.unref()
      maintenanceTimer.unref()
      const target = store
      runStorageTask("maintenance", () => target.maintain())
    }
  }

  return store
}

// Start from the existing host startup. Telemetry must not prevent games,
// checkout or telephony from starting when its private storage is unavailable.
export function startActivity(): boolean {
  try {
    return Boolean(getActivityStore())
  } catch {
    lastStorageFailureAt = Date.now()

    return false
  }
}

// Internal producer boundary. Never pass a browser object here wholesale.
// Authentication, account, source and provider verification belong to callers
// at their existing trusted boundaries. Public observations use a separate schema.
//
export function recordActivity(
  input: ActivityEventInput,
): ActivityIngestReceipt {
  const eventId = input.eventId ?? randomUUID()

  if (!activityEnabled()) {
    return {
      accepted: false,
      duplicate: false,
      retryable: false,
      eventId,
      reason: "disabled",
    }
  }

  try {
    const target = getActivityStore()

    if (!target) {
      return {
        accepted: false,
        duplicate: false,
        retryable: false,
        eventId,
        reason: "disabled",
      }
    }

    const inputResult = activityEventInputSchema.safeParse(input)

    if (!inputResult.success) {
      target.reject()

      return {
        accepted: false,
        duplicate: false,
        retryable: false,
        eventId,
        reason: "invalid",
      }
    }

    const now = new Date().toISOString()
    const environment = input.environment ?? activityEnvironment()
    const classified = classifyActivityActor(
      {
        accountId: input.accountId ?? undefined,
        authenticated: Boolean(input.accountId),
        managedClient: Boolean(input.clientId),
        testSessionVerified: false,
      },
      parseActivityActorConfig(process.env),
    )
    const source = input.source ?? "server"
    let defaultEvidence: ActivityEvent["evidence"] = "server_confirmed"

    if (source === "browser") {
      defaultEvidence = "browser_observed"
    } else if (source === "backfill") {
      defaultEvidence = "historical_source"
    }

    const normalized: ActivityEvent = {
      schemaVersion: 1,
      eventId,
      sequence: 0,
      name: input.name,
      occurredAt: input.occurredAt ?? now,
      receivedAt: now,
      source,
      evidence: input.evidence ?? defaultEvidence,
      outcome: input.outcome ?? "observed",
      tenantId: input.tenantId ?? input.accountId ?? null,
      accountId: input.accountId ?? null,
      clientId: input.clientId ?? null,
      quizId: input.quizId ?? null,
      roomId: input.roomId ?? null,
      // This field is already a pseudonym from the authenticated boundary.
      // Never guess that a raw credential is hashed based on its appearance.
      sessionId: input.sessionId ?? null,
      correlationId: input.correlationId ?? null,
      actorClass: input.actorClass ?? classified,
      environment,
      appVersion:
        input.appVersion ??
        process.env.TADAZZ_ACTIVITY_RELEASE_REVISION ??
        process.env.TADAZZ_RELEASE_REVISION ??
        process.env.APP_VERSION ??
        "unknown",
      mode: input.mode ?? null,
      countryCode: input.countryCode ?? null,
      countrySource: input.countrySource ?? "unknown",
      device: input.device ?? "unknown",
      browser: input.browser ?? "unknown",
      metadata: sanitizeActivityMetadata(input.name, input.metadata ?? {}),
      ...(input.dedupKey ? { dedupKey: input.dedupKey } : {}),
    }
    const result = activityEventSchema.safeParse(normalized)

    if (!result.success) {
      target.reject()

      return {
        accepted: false,
        duplicate: false,
        retryable: false,
        eventId,
        reason: "invalid",
      }
    }

    // Bound client event clocks and old backfills explicitly, independently of
    // schema syntax. Provider/server historical events may arrive out of order.
    if (Date.parse(normalized.occurredAt) > Date.now() + 60_000) {
      target.reject()

      return {
        accepted: false,
        duplicate: false,
        retryable: false,
        eventId,
        reason: "invalid",
      }
    }

    const { sequence: _, receivedAt: __, ...pending } = result.data

    return target.enqueue(pending)
  } catch {
    unavailableEvents += 1
    lastStorageFailureAt = Date.now()

    return {
      accepted: false,
      duplicate: false,
      retryable: true,
      eventId,
      reason: "storage_unavailable",
    }
  }
}

export function flushActivity(limit = 500) {
  const target = getActivityStore()

  return target ? runStorageTask("drain", () => target.drain(limit)) : 0
}

export function activityHealth(
  filters: ActivityFilters,
  scope: ActivityScope,
): ActivityHealth {
  const target = getActivityStore()

  if (!target) {
    return {
      generatedAt: new Date().toISOString(),
      status: "disabled",
      ingestLagMs: null,
      queueDepth: 0,
      droppedEvents: 0,
      rejectedEvents: 0,
      duplicateEvents: 0,
      storageBytes: null,
      lastPersistedAt: null,
      latency: { count: 0, p50: null, p95: null, p99: null },
      errors: [],
      alerts: [],
    }
  }

  const health = target.health(filters, scope)
  for (const [operation, since] of runtimeTaskFailures) {
    health.status = "degraded"
    health.alerts.push({
      code: `runtime_${operation}_failed`,
      severity: operation === "drain" ? "critical" : "warning",
      since: new Date(since).toISOString(),
    })
  }

  if (unavailableEvents) {
    health.droppedEvents += unavailableEvents
    health.status = "degraded"
    health.alerts.push({
      code: "runtime_storage_unavailable",
      severity: "critical",
      since: lastStorageFailureAt
        ? new Date(lastStorageFailureAt).toISOString()
        : null,
    })
  }

  return health
}

// Existing process shutdown hook should call this. Remaining durable outbox
// records are retained for the next process; no game/payment state is touched.
export function stopActivity() {
  const drainedLocally = Boolean(drainTimer)
  if (drainTimer) {
    clearInterval(drainTimer)
  }

  if (maintenanceTimer) {
    clearInterval(maintenanceTimer)
  }

  drainTimer = undefined
  maintenanceTimer = undefined

  try {
    const target = store

    if (target && drainedLocally) {
      runStorageTask("drain", () => target.drain(500))
    }
  } catch {
    // Durable pending records and the failure signal survive this runtime stop.
  }

  store?.close()
  store = undefined
}
