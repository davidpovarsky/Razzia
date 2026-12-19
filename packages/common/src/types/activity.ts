/** Tadazz Activity Intelligence v1. Operational facts are assigned by the server. */
export const ACTIVITY_SCHEMA_VERSION = 1 as const

export const ACTIVITY_EVENT_NAMES = [
  "page.viewed",
  "client.link.opened",
  "client.session.recorded",
  "client.interaction.observed",
  "auth.signup",
  "auth.signup.abandoned",
  "auth.login",
  "auth.logout",
  "auth.failure",
  "client.code.redeemed",
  "client.code.failed",
  "client.game.assigned",
  "client.game.opened",
  "editor.created",
  "editor.create.requested",
  "editor.imported",
  "editor.saved",
  "editor.theme.changed",
  "editor.previewed",
  "editor.abandoned",
  "editor.error",
  "game.launched",
  "room.created",
  "room.started",
  "room.ended",
  "room.snapshot",
  "player.joined",
  "player.disconnected",
  "player.reconnected",
  "phone.inbound",
  "phone.room.verified",
  "phone.joined",
  "phone.disconnected",
  "phone.failed",
  "phone.playback",
  "checkout.opened",
  "checkout.attempted",
  "checkout.succeeded",
  "checkout.failed",
  "checkout.cancelled",
  "billing.webhook.verified",
  "billing.entitlement.granted",
  "billing.refunded",
  "error.server",
  "error.client",
  "health.sample",
  "admin.accessed",
  "admin.exported",
  "privacy.consent.changed",
  "privacy.subject.deleted",
] as const

export type ActivityEventName = (typeof ACTIVITY_EVENT_NAMES)[number]

export const ACTIVITY_ACTOR_CLASSES = [
  "customer",
  "staff",
  "developer",
  "automated_test",
  "bot",
  "unknown",
] as const

export type ActivityActorClass = (typeof ACTIVITY_ACTOR_CLASSES)[number]

export const ACTIVITY_SOURCES = [
  "server",
  "browser",
  "provider",
  "backfill",
] as const

export type ActivitySource = (typeof ACTIVITY_SOURCES)[number]

export const ACTIVITY_OUTCOMES = [
  "success",
  "failure",
  "cancelled",
  "observed",
  "unknown",
] as const

export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number]

export const ACTIVITY_ENVIRONMENTS = [
  "production",
  "staging",
  "development",
  "test",
] as const

export type ActivityEnvironment = (typeof ACTIVITY_ENVIRONMENTS)[number]

export const ACTIVITY_MODES = ["live", "preview", "demo"] as const

export type ActivityMode = (typeof ACTIVITY_MODES)[number]

export const ACTIVITY_EVIDENCE = [
  "server_confirmed",
  "provider_verified",
  "browser_observed",
  "historical_source",
  "inferred",
] as const

export type ActivityEvidence = (typeof ACTIVITY_EVIDENCE)[number]

export type ActivityMetadata = Record<string, string | number | boolean | null>

/** IDs identify authorized records, never names, invitation codes, JWTs or session credentials. */
export interface ActivityEvent {
  schemaVersion: typeof ACTIVITY_SCHEMA_VERSION
  eventId: string
  /** Strictly increasing durable cursor; clients must tolerate sequence gaps. */
  sequence: number
  name: ActivityEventName
  occurredAt: string
  receivedAt: string
  source: ActivitySource
  evidence: ActivityEvidence
  outcome: ActivityOutcome
  tenantId: string | null
  accountId: string | null
  clientId: string | null
  quizId: string | null
  roomId: string | null
  /** Domain-separated keyed hash of an authenticated sid or a consented analytics ID. */
  sessionId: string | null
  correlationId: string | null
  actorClass: ActivityActorClass
  environment: ActivityEnvironment
  appVersion: string
  mode: ActivityMode | null
  countryCode: string | null
  countrySource: "unknown" | "local_geoip" | "trusted_edge"
  device: "desktop" | "mobile" | "tablet" | "bot" | "unknown"
  browser: "chrome" | "safari" | "firefox" | "edge" | "other" | "unknown"
  metadata: ActivityMetadata
  /** Internal immutable occurrence key, distinct from request IDs shared by different events. */
  dedupKey?: string
}

/** Server-internal only. The runtime supplies, validates and normalizes omitted fields. */
export type ActivityEventInput = Pick<ActivityEvent, "name"> &
  Partial<
    Omit<ActivityEvent, "name" | "sequence" | "receivedAt" | "schemaVersion">
  >

export const BROWSER_ACTIVITY_NAMES = [
  "page.viewed",
  "auth.signup.abandoned",
  "editor.create.requested",
  "client.link.opened",
  "client.interaction.observed",
  "editor.previewed",
  "editor.abandoned",
  "checkout.opened",
  "error.client",
] as const

export type BrowserActivityName = (typeof BROWSER_ACTIVITY_NAMES)[number]

export interface BrowserActivityInput {
  eventId: string
  name: BrowserActivityName
  occurredAt: string
  metadata: ActivityMetadata
}

export interface BrowserActivityBatch {
  schemaVersion: 1
  consent: "granted"
  events: BrowserActivityInput[]
}

export interface ActivityFilters {
  from: string
  to: string
  timezone: string
  actorClass: ActivityActorClass | "all"
  mode: ActivityMode | "all"
  source: ActivitySource | "all"
  environment?: ActivityEnvironment | "all"
  tenantId?: string
  clientId?: string
  quizId?: string
  roomId?: string
  name?: ActivityEventName
  q?: string
  cursor?: string
  limit: number
}

export interface ActivityPage<T> {
  /** Set only when bounded live-directory search needs a narrower query. */
  searchTruncated?: boolean
  items: T[]
  nextCursor: string | null
  generatedAt: string
}

export interface ActivityCoverage {
  collectionStartedAt: string | null
  earliestEventAt: string | null
  visitorTracking: "consent_required" | "disabled"
  /** No historical sessions or zero observations can establish that no human visited. */
  historyComplete: boolean
  notes: string[]
}

export interface ActivityOverview {
  generatedAt: string
  filters: ActivityFilters
  coverage: ActivityCoverage
  uniqueVisitors: number | null
  uniqueSessions: number
  signups: number
  gamesCreated: number
  gamesStarted: number
  /** Current registry count; null when no authoritative runtime snapshot is available. */
  liveRooms: number | null
  peakParticipants: number
  /** Integer minor units, separate by currency; never sum different currencies. */
  revenue: Array<{
    currency: string
    amountMinor: number
    purchases: number
    refundedMinor: number
  }>
  events: number
  errors: number
}

export interface ActivityCustomer {
  tenantId: string
  clientId: string | null
  accountId: string | null
  /** Only from the existing authorized account/client directory, never event metadata. */
  displayName?: string
  actorClass: ActivityActorClass
  firstSeenAt: string
  lastSeenAt: string
  sessions: number
  events: number
  gameIds: string[]
  countryCodes: string[]
}

/** Scoped, admin-only summary. Saved metadata is a current snapshot, not historical analytics. */
export interface ActivityGameInsight {
  quizId: string
  lastActivityAt: string
  created: number
  saves: number
  previews: number
  liveRooms: number
  liveStarted: number
  liveEnded: number
  liveCompleted: number
  peakParticipants: number | null
  maxRecordedItems: number | null
  templateId: string | null
  saved: {
    title: string
    questionCount: number
    questionTypes: Array<{ type: string; count: number }>
    sceneCount: number | null
    themeId: string | null
    customComposition: boolean
  } | null
}

export interface ActivityFunnelStage {
  name: string
  eventNames: ActivityEventName[]
  uniqueActors: number
  conversionFromPrevious: number | null
  dropoffFromPrevious: number | null
}

export interface ActivityFunnel {
  generatedAt: string
  unit: "account" | "session"
  windowHours: number
  definition: string
  stages: ActivityFunnelStage[]
  coverage: ActivityCoverage
}

export interface ActivityLatency {
  count: number
  p50: number | null
  p95: number | null
  p99: number | null
}

export interface ActivityHealth {
  generatedAt: string
  status: "healthy" | "degraded" | "unavailable" | "disabled"
  ingestLagMs: number | null
  queueDepth: number
  droppedEvents: number
  rejectedEvents: number
  duplicateEvents: number
  storageBytes: number | null
  lastPersistedAt: string | null
  latency: ActivityLatency
  errors: Array<{ code: string; count: number }>
  alerts: Array<{
    code: string
    severity: "warning" | "critical"
    since: string | null
  }>
}

export interface ActivityStreamMessage {
  type: "event" | "heartbeat" | "reset"
  cursor: string
  event?: ActivityEvent
  generatedAt: string
}

/** Aggregate endpoints must return measured null/unknown values, never invented activity. */
export const ACTIVITY_API_BASE = "/api/activity" as const
