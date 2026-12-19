import { z } from "zod"
import {
  ACTIVITY_ACTOR_CLASSES,
  ACTIVITY_ENVIRONMENTS,
  ACTIVITY_EVENT_NAMES,
  ACTIVITY_EVIDENCE,
  ACTIVITY_MODES,
  ACTIVITY_OUTCOMES,
  ACTIVITY_SOURCES,
  BROWSER_ACTIVITY_NAMES,
  type ActivityEventName,
  type ActivityMetadata,
} from "../types/activity"

const safeId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_:-]+$/u)
const optionalId = safeId.nullable()
const hash = z.string().regex(/^[a-f0-9]{64}$/u)
const timestamp = z.iso.datetime({ precision: 3 })
const count = z.number().int().min(0).max(1_000_000_000)
const durationMs = z
  .number()
  .min(0)
  .max(366 * 86_400_000)
const money = z.number().int().min(0).max(1_000_000_000_000)
const currency = z.string().regex(/^[A-Z]{3}$/u)
const reasonCode = z.enum([
  "none",
  "invalid_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "rate_limited",
  "network",
  "provider_unavailable",
  "storage_unavailable",
  "invalid_signature",
  "invalid_room",
  "room_closed",
  "payment_declined",
  "payment_failed",
  "cancelled",
  "expired",
  "disconnected",
  "timeout",
  "capacity",
  "unsupported",
  "unverified",
  "unknown",
])

export const activityPageKeySchema = z.enum([
  "landing",
  "pricing",
  "game_details",
  "design_preview",
  "signup",
  "signup_verify",
  "login",
  "studio",
  "editor",
  "gallery",
  "client_access",
  "client_games",
  "game",
  "checkout",
  "account",
  "unknown",
])

const origin = z
  .string()
  .max(200)
  .refine((value) => {
    try {
      const url = new URL(value)

      return (
        ["https:", "http:"].includes(url.protocol) &&
        url.origin === value &&
        !url.username &&
        !url.password
      )
    } catch {
      return false
    }
  }, "Only an origin without path, query, fragment or credentials is permitted")
/** Campaign tokens must already have passed the server's configured campaign allowlist. */
const campaign = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/u)
const provider = z.enum([
  "stripe",
  "paddle",
  "creem",
  "yemot",
  "bms",
  "twilio",
  "sip",
  "unknown",
])
const provenance = {
  provenance: z
    .enum([
      "accounts",
      "managed_client_sessions",
      "managed_client_games",
      "billing_intents",
      "billing_purchases",
      "billing_stripe_sessions",
      "billing_stripe_events",
      "billing_events",
      "phone_lifecycle",
      "server_events",
    ])
    .optional(),
}
const page = {
  ...provenance,
  pageKey: activityPageKeySchema.optional(),
  referrerOrigin: origin.optional(),
  utmSource: campaign.optional(),
  utmMedium: campaign.optional(),
  utmCampaign: campaign.optional(),
}
const auth = {
  ...provenance,
  method: z.enum(["password", "code", "session", "unknown"]).optional(),
  reasonCode: reasonCode.optional(),
}
const editor = {
  ...provenance,
  durationMs: durationMs.optional(),
  itemCount: count.optional(),
  themeId: safeId.optional(),
  reasonCode: reasonCode.optional(),
}
const room = {
  ...provenance,
  participantCount: count.optional(),
  peakParticipants: count.optional(),
  durationMs: durationMs.optional(),
  status: z.enum(["lobby", "playing", "paused", "ended", "unknown"]).optional(),
  reasonCode: reasonCode.optional(),
}
const phone = {
  ...provenance,
  provider: provider.optional(),
  lineId: safeId.optional(),
  language: z.enum(["en", "he", "unknown"]).optional(),
  callId: hash.optional(),
  durationMs: durationMs.optional(),
  latencyMs: durationMs.optional(),
  reasonCode: reasonCode.optional(),
}
const billing = {
  ...provenance,
  provider: provider.optional(),
  amountMinor: money.optional(),
  currency: currency.optional(),
  intentId: safeId.optional(),
  transactionId: hash.optional(),
  planId: safeId.optional(),
  reasonCode: reasonCode.optional(),
  latencyMs: durationMs.optional(),
}
const error = {
  ...provenance,
  reasonCode,
  statusCode: z.number().int().min(100).max(599).optional(),
  pageKey: activityPageKeySchema.optional(),
  latencyMs: durationMs.optional(),
  component: z
    .enum([
      "api",
      "socket",
      "editor",
      "preview",
      "game",
      "phone",
      "billing",
      "storage",
      "ingest",
      "unknown",
    ])
    .optional(),
}

/** Every name has an explicit whitelist. Arbitrary strings, payloads and stack traces are forbidden. */
export const activityMetadataSchemas = {
  "page.viewed": z.strictObject(page),
  "client.link.opened": z.strictObject(page),
  "client.interaction.observed": z.strictObject({
    pageKey: activityPageKeySchema,
    action: z.enum(["continue", "redeem", "open_game", "launch"]),
  }),
  "auth.signup": z.strictObject(auth),
  "auth.signup.abandoned": z.strictObject({
    definition: z.literal("explicit_exit_before_verification"),
    step: z.enum(["register", "verify"]),
  }),
  "client.session.recorded": z.strictObject(provenance),
  "auth.login": z.strictObject(auth),
  "auth.logout": z.strictObject(auth),
  "auth.failure": z.strictObject(auth),
  "client.code.redeemed": z.strictObject(auth),
  "client.code.failed": z.strictObject(auth),
  "client.game.assigned": z.strictObject({
    ...provenance,
    assignmentCount: count.optional(),
  }),
  "client.game.opened": z.strictObject({
    ...provenance,
    pageKey: activityPageKeySchema.optional(),
  }),
  "editor.created": z.strictObject({
    ...editor,
    templateId: z
      .string()
      .regex(/^[a-z0-9-]{1,80}$/u)
      .optional(),
  }),
  "editor.create.requested": z.strictObject({
    pageKey: activityPageKeySchema,
  }),
  "editor.imported": z.strictObject({
    ...editor,
    format: z.enum(["xlsx", "csv", "json", "package", "unknown"]).optional(),
  }),
  "editor.saved": z.strictObject(editor),
  "editor.theme.changed": z.strictObject(editor),
  "editor.previewed": z.strictObject({
    ...editor,
    pageKey: activityPageKeySchema.optional(),
    previewKind: z.enum(["owned", "demo"]).optional(),
  }),
  "editor.abandoned": z.strictObject({
    durationMs: durationMs.optional(),
    idleThresholdMs: durationMs.optional(),
    definition: z.literal("no_save_or_launch_after_idle").optional(),
  }),
  "editor.error": z.strictObject(error),
  "game.launched": z.strictObject(room),
  "room.created": z.strictObject(room),
  "room.started": z.strictObject(room),
  "room.ended": z.strictObject(room),
  "room.snapshot": z.strictObject(room),
  "player.joined": z.strictObject({
    ...room,
    transport: z.enum(["web", "phone"]).optional(),
  }),
  "player.disconnected": z.strictObject({
    ...room,
    transport: z.enum(["web", "phone"]).optional(),
  }),
  "player.reconnected": z.strictObject({
    ...room,
    transport: z.enum(["web", "phone"]).optional(),
  }),
  "phone.inbound": z.strictObject(phone),
  "phone.room.verified": z.strictObject(phone),
  "phone.joined": z.strictObject(phone),
  "phone.disconnected": z.strictObject(phone),
  "phone.failed": z.strictObject(phone),
  "phone.playback": z.strictObject({
    ...phone,
    asset: z.enum(["greeting", "join_music", "question", "other"]),
    verification: z.enum([
      "requested",
      "provider_confirmed",
      "failed",
      "unknown",
    ]),
  }),
  "checkout.opened": z.strictObject({
    ...billing,
    pageKey: activityPageKeySchema.optional(),
  }),
  "checkout.attempted": z.strictObject(billing),
  "checkout.succeeded": z.strictObject({
    ...billing,
    amountMinor: money,
    currency,
  }),
  "checkout.failed": z.strictObject(billing),
  "checkout.cancelled": z.strictObject(billing),
  "billing.webhook.verified": z.strictObject({
    ...billing,
    providerEventId: hash.optional(),
    duplicate: z.boolean().optional(),
  }),
  "billing.entitlement.granted": z.strictObject({
    ...billing,
    grantId: safeId.optional(),
    participantLimit: count.optional(),
  }),
  "billing.refunded": z.strictObject({
    ...billing,
    amountMinor: money,
    currency,
  }),
  "error.server": z.strictObject(error),
  "error.client": z.strictObject({
    ...error,
    errorKind: z
      .enum(["javascript_error", "promise_rejection", "preview_failure"])
      .optional(),
    exceptionKind: z
      .enum([
        "error",
        "type_error",
        "reference_error",
        "range_error",
        "syntax_error",
        "abort",
        "not_allowed",
        "not_supported",
        "network",
        "timeout",
        "invalid_state",
        "quota",
        "unknown",
      ])
      .optional(),
    previewKind: z.enum(["owned", "demo"]).optional(),
    previewStage: z
      .enum([
        "active",
        "open",
        "admission",
        "mount",
        "snapshot",
        "interaction",
        "cleanup",
      ])
      .optional(),
    previewReason: z
      .enum([
        "source-unavailable",
        "access-denied",
        "stale-revision",
        "renderer-unavailable",
        "assets-unavailable",
        "playback-unavailable",
      ])
      .optional(),
  }),
  "health.sample": z.strictObject({
    component: error.component,
    latencyMs: durationMs.optional(),
    statusCode: error.statusCode,
    available: z.boolean().optional(),
  }),
  "admin.accessed": z.strictObject({
    view: z.enum([
      "overview",
      "events",
      "customers",
      "timeline",
      "funnel",
      "health",
      "stream",
      "privacy",
    ]),
    scope: z.enum(["platform", "tenant"]),
  }),
  "admin.exported": z.strictObject({
    rows: count,
    format: z.enum(["csv", "json"]),
    scope: z.enum(["platform", "tenant"]),
  }),
  "privacy.consent.changed": z.strictObject({
    choice: z.enum(["granted", "denied", "withdrawn"]),
    policyVersion: z.literal("1"),
  }),
  "privacy.subject.deleted": z.strictObject({
    deletedEvents: count,
    scope: z.enum(["account", "client", "session"]),
  }),
} satisfies Record<ActivityEventName, z.ZodType>

export function validateActivityMetadata(
  name: ActivityEventName,
  value: unknown,
): ActivityMetadata {
  return activityMetadataSchemas[name].parse(value)
}

const metadata = z.record(
  z.string().max(64),
  z.union([z.string().max(240), z.number(), z.boolean(), z.null()]),
)
const eventFields = {
  schemaVersion: z.literal(1),
  eventId: z.uuid(),
  sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  name: z.enum(ACTIVITY_EVENT_NAMES),
  occurredAt: timestamp,
  receivedAt: timestamp,
  source: z.enum(ACTIVITY_SOURCES),
  evidence: z.enum(ACTIVITY_EVIDENCE),
  outcome: z.enum(ACTIVITY_OUTCOMES),
  tenantId: optionalId,
  accountId: optionalId,
  clientId: optionalId,
  quizId: optionalId,
  roomId: optionalId,
  sessionId: hash.nullable(),
  correlationId: safeId.nullable(),
  actorClass: z.enum(ACTIVITY_ACTOR_CLASSES),
  environment: z.enum(ACTIVITY_ENVIRONMENTS),
  appVersion: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9_.+-]+$/u),
  mode: z.enum(ACTIVITY_MODES).nullable(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/u)
    .nullable(),
  countrySource: z.enum(["unknown", "local_geoip", "trusted_edge"]),
  device: z.enum(["desktop", "mobile", "tablet", "bot", "unknown"]),
  browser: z.enum(["chrome", "safari", "firefox", "edge", "other", "unknown"]),
  metadata,
  dedupKey: z
    .string()
    .min(1)
    .max(240)
    .regex(/^[A-Za-z0-9_:.-]+$/u)
    .optional(),
}
function checkMetadata(
  value: { name: ActivityEventName; metadata?: unknown },
  ctx: z.RefinementCtx,
) {
  const result = activityMetadataSchemas[value.name].safeParse(
    value.metadata ?? {},
  )

  if (!result.success) {
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: "custom",
        path: ["metadata", ...issue.path],
        message: "Invalid or prohibited activity metadata",
      })
    }
  }
}

export const activityEventSchema = z
  .strictObject(eventFields)
  .superRefine((value, ctx) => {
    checkMetadata(value, ctx)

    if ((value.countryCode === null) !== (value.countrySource === "unknown")) {
      ctx.addIssue({
        code: "custom",
        path: ["countryCode"],
        message: "Country and country provenance must agree",
      })
    }

    if (
      value.source === "browser" &&
      (!BROWSER_ACTIVITY_NAMES.includes(
        value.name as (typeof BROWSER_ACTIVITY_NAMES)[number],
      ) ||
        value.evidence !== "browser_observed")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["source"],
        message: "Browser events cannot assert authoritative business facts",
      })
    }

    if (
      value.source === "backfill" &&
      (value.evidence !== "historical_source" || !value.metadata.provenance)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["evidence"],
        message: "Backfill requires explicit historical provenance",
      })
    }

    if (value.evidence === "provider_verified" && value.source !== "provider") {
      ctx.addIssue({
        code: "custom",
        path: ["evidence"],
        message:
          "Provider verification must originate at the verified provider boundary",
      })
    }
  })

export const activityEventInputSchema = z
  .strictObject(eventFields)
  .omit({ schemaVersion: true, sequence: true, receivedAt: true })
  .partial()
  .required({ name: true })
  .superRefine(checkMetadata)

const browserEvent = z
  .strictObject({
    eventId: z.uuid(),
    name: z.enum(BROWSER_ACTIVITY_NAMES),
    occurredAt: timestamp,
    metadata,
  })
  .superRefine(checkMetadata)

export const browserActivityBatchSchema = z.strictObject({
  schemaVersion: z.literal(1),
  consent: z.literal("granted"),
  events: z.array(browserEvent).min(1).max(25),
})

export const activityFiltersSchema = z
  .strictObject({
    from: timestamp,
    to: timestamp,
    timezone: z
      .string()
      .min(1)
      .max(80)
      .default("UTC")
      .refine((value) => {
        try {
          return (
            new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
              .timeZone.length > 0
          )
        } catch {
          return false
        }
      }, "Unknown timezone"),
    actorClass: z.enum([...ACTIVITY_ACTOR_CLASSES, "all"]).default("customer"),
    mode: z.enum([...ACTIVITY_MODES, "all"]).default("all"),
    source: z.enum([...ACTIVITY_SOURCES, "all"]).default("all"),
    environment: z.enum([...ACTIVITY_ENVIRONMENTS, "all"]).optional(),
    tenantId: safeId.optional(),
    clientId: safeId.optional(),
    quizId: safeId.optional(),
    roomId: safeId.optional(),
    name: z.enum(ACTIVITY_EVENT_NAMES).optional(),
    q: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[\u0020-\u007e\u0080-\u{10ffff}]*$/u)
      .optional(),
    cursor: z
      .string()
      .regex(/^\d{1,16}$/u)
      .refine((value) => Number.isSafeInteger(Number(value)))
      .optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .superRefine((value, ctx) => {
    const span = Date.parse(value.to) - Date.parse(value.from)

    if (span <= 0 || span > 366 * 86_400_000) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "The query window must be positive and at most 366 days",
      })
    }
  })
