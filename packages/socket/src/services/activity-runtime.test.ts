import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import {
  activityEnabled,
  activityHealth,
  flushActivity,
  getActivityStore,
  recordActivity,
  startActivity,
  stopActivity,
} from "./activity-runtime"
import type { ActivityFilters } from "@razzia/common/types/activity"
let dir = ""
const filters = (): ActivityFilters => ({
  from: new Date(Date.now() - 3600000).toISOString(),
  to: new Date(Date.now() + 1000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 50,
})
beforeEach(() => {
  stopActivity()
  dir = mkdtempSync(join(tmpdir(), "activity-runtime-"))
  vi.stubEnv("CONFIG_PATH", dir)
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
})
afterEach(() => {
  stopActivity()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})
describe("activity producer runtime", () => {
  it("keeps an explicitly designated admin fixture classified as a test when exporting", async () => {
    vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", "fixture-admin")
    vi.stubEnv("TADAZZ_ACTIVITY_ADMINS", "fixture-admin")
    const { createActivityRouter } = await import("../api/activity")
    const router = createActivityRouter({
      authenticate: () =>
        Promise.try(() => ({
          sub: "fixture-admin",
          role: "manager",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 60,
        })),
      isAccountActive: () => true,
    })
    const response = await router.request(
      "/export?actorClass=all&environment=all&format=json",
    )
    expect(response.status).toBe(200)
    flushActivity()
    expect(
      getActivityStore()!
        .events(filters())
        .items.find((event) => event.name === "admin.exported"),
    ).toMatchObject({
      accountId: "fixture-admin",
      actorClass: "automated_test",
    })
  })
  it("defaults off and creates no database when the operational feature is disabled", () => {
    vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "false")
    expect(activityEnabled()).toBe(false)
    expect(startActivity()).toBe(false)
    expect(recordActivity({ name: "auth.login" })).toMatchObject({
      accepted: false,
      retryable: false,
      reason: "disabled",
    })
    expect(getActivityStore()).toBeUndefined()
    expect(activityHealth(filters(), {}).status).toBe("disabled")
  })
  it("normalizes trusted operational context, applies server test classification and survives shutdown/restart", () => {
    vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", "fixture-account")
    vi.stubEnv("TADAZZ_ACTIVITY_RELEASE_REVISION", "a".repeat(40))
    vi.stubEnv("TADAZZ_RELEASE_REVISION", "old-release")
    const eventId = randomUUID()
    expect(
      recordActivity({
        eventId,
        name: "auth.login",
        accountId: "fixture-account",
        outcome: "success",
      }).accepted,
    ).toBe(true)
    stopActivity()
    startActivity()
    flushActivity()
    const events = getActivityStore()!.events(filters()).items
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      eventId,
      tenantId: "fixture-account",
      actorClass: "automated_test",
      source: "server",
      evidence: "server_confirmed",
      countryCode: null,
      countrySource: "unknown",
      appVersion: "a".repeat(40),
    })
  })
  it("never stores raw session credentials or unknown metadata and does not promote a browser claim to a business fact", () => {
    expect(
      recordActivity({ name: "auth.login", sessionId: "jwt-secret-bearer" }),
    ).toMatchObject({ accepted: false, reason: "invalid" })
    expect(
      recordActivity({ name: "auth.login", metadata: { token: "secret" } }),
    ).toMatchObject({ accepted: false, reason: "invalid" })
    expect(
      recordActivity({
        name: "checkout.succeeded",
        source: "browser",
        metadata: { amountMinor: 100, currency: "GBP" },
      }),
    ).toMatchObject({ accepted: false, reason: "invalid" })
    expect(getActivityStore()!.events(filters()).items).toEqual([])
    expect(activityHealth(filters(), {}).rejectedEvents).toBe(3)
  })
  it("rejects implausible future timestamps and false country provenance", () => {
    expect(
      recordActivity({
        name: "auth.login",
        occurredAt: new Date(Date.now() + 3600000).toISOString(),
      }),
    ).toMatchObject({ accepted: false, reason: "invalid" })
    expect(
      recordActivity({
        name: "auth.login",
        countryCode: "GB",
        countrySource: "unknown",
      }),
    ).toMatchObject({ accepted: false, reason: "invalid" })
  })
  it("preserves trusted pseudonyms without using raw credentials or auth secrets as fallback", () => {
    const hash = "c".repeat(64)
    expect(
      recordActivity({ name: "auth.login", sessionId: hash }).accepted,
    ).toBe(true)
    flushActivity()
    expect(getActivityStore()!.events(filters()).items[0].sessionId).toBe(hash)
  })
  it("returns a retryable receipt when telemetry storage is unavailable instead of crashing the host", () => {
    const file = join(dir, "not-a-directory")
    writeFileSync(file, "occupied")
    vi.stubEnv("CONFIG_PATH", file)
    expect(startActivity()).toBe(false)
    expect(() => recordActivity({ name: "auth.login" })).not.toThrow()
    expect(recordActivity({ name: "auth.login" })).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
  })
})
