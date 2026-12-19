import { describe, expect, it } from "vitest"
import { ACTIVITY_EVENT_NAMES, type ActivityEvent } from "../types/activity"
import {
  activityEventInputSchema,
  activityEventSchema,
  activityFiltersSchema,
  activityMetadataSchemas,
  browserActivityBatchSchema,
  validateActivityMetadata,
} from "./activity"

const event = (patch: Partial<ActivityEvent> = {}): ActivityEvent => ({
  schemaVersion: 1,
  eventId: "188ce87e-80bf-4d26-9ddb-785d86d14b42",
  sequence: 1,
  name: "auth.login",
  occurredAt: "2026-12-04T02:40:00.000Z",
  receivedAt: "2026-12-04T02:40:00.001Z",
  source: "server",
  evidence: "server_confirmed",
  outcome: "success",
  tenantId: "account-a",
  accountId: "account-a",
  clientId: null,
  quizId: null,
  roomId: null,
  sessionId: "a".repeat(64),
  correlationId: "request-a",
  actorClass: "customer",
  environment: "test",
  appVersion: "test",
  mode: null,
  countryCode: null,
  countrySource: "unknown",
  device: "unknown",
  browser: "unknown",
  metadata: { method: "password" },
  ...patch,
})

describe("Activity Intelligence event contract", () => {
  it("covers every catalog event with an explicit metadata whitelist", () => {
    expect(Object.keys(activityMetadataSchemas).sort()).toEqual(
      [...ACTIVITY_EVENT_NAMES].sort(),
    )
  })

  it("accepts only a bounded catalogue ID on creation events", () => {
    expect(
      activityEventInputSchema.safeParse({
        name: "editor.created",
        metadata: { templateId: "staff-party" },
      }).success,
    ).toBe(true)
    expect(
      activityEventInputSchema.safeParse({
        name: "editor.created",
        metadata: { templateId: "private title!" },
      }).success,
    ).toBe(false)
    expect(
      activityEventInputSchema.safeParse({
        name: "editor.saved",
        metadata: { templateId: "staff-party" },
      }).success,
    ).toBe(false)
  })
  it("accepts a normalized server fact and preserves unknown country", () => {
    expect(activityEventSchema.parse(event()).countryCode).toBeNull()
    expect(
      activityEventInputSchema.parse({
        name: "editor.saved",
        metadata: { itemCount: 12 },
      }),
    ).toEqual({ name: "editor.saved", metadata: { itemCount: 12 } })
  })

  it.each([
    "email",
    "password",
    "token",
    "cookie",
    "phone",
    "question",
    "image",
    "stack",
    "ip",
    "headers",
  ])("rejects prohibited metadata field %s", (key) => {
    expect(
      activityEventSchema.safeParse(
        event({ metadata: { [key]: "private-value" } }),
      ).success,
    ).toBe(false)
  })

  it("rejects raw authentication session IDs and full user agents", () => {
    expect(
      activityEventSchema.safeParse(
        event({ sessionId: "raw-auth-session-credential" }),
      ).success,
    ).toBe(false)
    expect(
      activityEventSchema.safeParse({
        ...event(),
        userAgent: "full-user-agent",
      }).success,
    ).toBe(false)
  })

  it("does not treat a browser observation as a verified transaction", () => {
    expect(
      activityEventSchema.safeParse(
        event({
          name: "checkout.succeeded",
          source: "browser",
          evidence: "browser_observed",
          metadata: { amountMinor: 10000, currency: "GBP" },
        }),
      ).success,
    ).toBe(false)
    expect(
      activityEventSchema.safeParse(
        event({ source: "server", evidence: "provider_verified" }),
      ).success,
    ).toBe(false)
  })

  it("requires money units/currency for confirmed purchase and refund events", () => {
    expect(
      activityEventInputSchema.safeParse({
        name: "checkout.succeeded",
        metadata: { currency: "GBP" },
      }).success,
    ).toBe(false)
    expect(
      validateActivityMetadata("checkout.succeeded", {
        amountMinor: 10000,
        currency: "GBP",
        provider: "stripe",
      }),
    ).toEqual({ amountMinor: 10000, currency: "GBP", provider: "stripe" })
    expect(
      activityEventInputSchema.safeParse({
        name: "billing.refunded",
        metadata: { amountMinor: 100.5, currency: "GBP" },
      }).success,
    ).toBe(false)
  })

  it("requires historical provenance and keeps it distinct from current observation", () => {
    expect(
      activityEventSchema.safeParse(
        event({
          source: "backfill",
          evidence: "historical_source",
          metadata: {},
        }),
      ).success,
    ).toBe(false)
    expect(
      activityEventSchema.safeParse(
        event({
          source: "backfill",
          evidence: "historical_source",
          metadata: { provenance: "managed_client_sessions" },
          actorClass: "unknown",
        }),
      ).success,
    ).toBe(true)
  })

  it("rejects country claims without matching trusted provenance", () => {
    expect(
      activityEventSchema.safeParse(
        event({ countryCode: "GB", countrySource: "unknown" }),
      ).success,
    ).toBe(false)
    expect(
      activityEventSchema.safeParse(
        event({ countryCode: null, countrySource: "trusted_edge" }),
      ).success,
    ).toBe(false)
    expect(
      activityEventSchema.safeParse(
        event({ countryCode: "GB", countrySource: "local_geoip" }),
      ).success,
    ).toBe(true)
  })

  it("keeps playback requested separate from provider-confirmed playback", () => {
    expect(
      validateActivityMetadata("phone.playback", {
        asset: "join_music",
        verification: "requested",
      }),
    ).toEqual({ asset: "join_music", verification: "requested" })
    expect(
      activityEventInputSchema.safeParse({
        name: "phone.playback",
        metadata: { asset: "join_music", heardByCaller: true },
      }).success,
    ).toBe(false)
  })

  it("rejects nested data, log injection, unsafe origins and sensitive path parameters", () => {
    expect(
      activityEventSchema.safeParse(
        event({ metadata: { method: { password: "secret" } as never } }),
      ).success,
    ).toBe(false)
    expect(
      activityEventInputSchema.safeParse({
        name: "error.server",
        metadata: { reasonCode: "unknown\nforged-log" },
      }).success,
    ).toBe(false)
    for (const referrerOrigin of [
      "https://a.example/path",
      "https://a.example?token=secret",
      "https://user:secret@a.example",
      "javascript:alert(1)",
    ]) {
      expect(
        activityEventInputSchema.safeParse({
          name: "page.viewed",
          metadata: { referrerOrigin },
        }).success,
      ).toBe(false)
    }
    expect(
      activityEventInputSchema.safeParse({
        name: "page.viewed",
        metadata: { pageKey: "/client/123456" },
      }).success,
    ).toBe(false)
  })
})

describe("public browser observation boundary", () => {
  const batch = () => ({
    schemaVersion: 1,
    consent: "granted",
    events: [
      {
        eventId: "188ce87e-80bf-4d26-9ddb-785d86d14b42",
        name: "page.viewed",
        occurredAt: "2026-12-04T02:40:00.000Z",
        metadata: { pageKey: "landing" },
      },
    ],
  })

  it("accepts only a bounded consented observation batch", () => {
    expect(browserActivityBatchSchema.safeParse(batch()).success).toBe(true)
    expect(
      browserActivityBatchSchema.safeParse({ ...batch(), consent: "denied" })
        .success,
    ).toBe(false)
    expect(
      browserActivityBatchSchema.safeParse({
        ...batch(),
        events: Array.from({ length: 26 }, () => batch().events[0]),
      }).success,
    ).toBe(false)
  })

  it.each([
    "actorClass",
    "tenantId",
    "accountId",
    "clientId",
    "countryCode",
    "environment",
    "source",
    "evidence",
  ])("does not allow the browser to assign %s", (field) => {
    const value = batch()
    expect(
      browserActivityBatchSchema.safeParse({
        ...value,
        events: [{ ...value.events[0], [field]: "forged" }],
      }).success,
    ).toBe(false)
  })
})

describe("bounded activity queries", () => {
  const range = {
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-04T00:00:00.000Z",
  }

  it("defaults to customers and uses a bounded page", () => {
    expect(activityFiltersSchema.parse(range)).toMatchObject({
      actorClass: "customer",
      timezone: "UTC",
      limit: 50,
      source: "all",
      mode: "all",
    })
    expect(
      activityFiltersSchema.parse({
        ...range,
        limit: "100",
        actorClass: "automated_test",
      }).limit,
    ).toBe(100)
  })

  it("rejects invalid ranges, excessive pages, unsafe cursors and invalid timezones", () => {
    for (const input of [
      { ...range, to: range.from },
      { ...range, from: "2020-01-01T00:00:00.000Z" },
      { ...range, limit: 201 },
      { ...range, timezone: "Unreal/Timezone" },
      { ...range, cursor: "9007199254740992" },
      { ...range, q: "text\nforged" },
    ]) {
      expect(activityFiltersSchema.safeParse(input).success).toBe(false)
    }
  })
})
