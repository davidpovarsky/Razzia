import { afterEach, describe, expect, it, vi } from "vitest"
import { BillingService } from "./service"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { config, plan } from "./test-fixture"
import { recordPurchase } from "./purchases"
import { beginPhoneCall, endPhoneCall } from "./phone-meter"
import { activeGrants } from "./grants"
import { eventLicenceDays } from "./event-licence"
import { publicBillingCatalog } from "./public-catalog"
import { billingPublicCatalogSchema } from "../../core/billing"

const day = 86_400_000
const now = Date.parse("2026-12-06T21:10:00Z")
const services: BillingService[] = []
function open(participants = 20, path = ":memory:") {
  const offer = {
    ...plan,
    id: `single-${participants}`,
    participants,
    phoneMinutes: 0,
  }
  const service = new BillingService({ ...config, catalog: [offer] }, path)
  services.push(service)
  recordPurchase(service.database, {
    id: "paid",
    tenantId: "customer",
    plan: offer,
    startsAt: now,
    expiresAt: null,
    transactionId: "paid-fixture",
    sourceQuizId: "quiz-a",
  })

  return { service, offer }
}
afterEach(() => {
  for (const service of services.splice(0)) {
    service.close()
  }
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
describe("commercial event licence policy", () => {
  it.each([20, 50, 100, 250])(
    "allows unlimited calls for the %i-seat package and retains usage/cap",
    (seats) => {
      vi.useFakeTimers()
      vi.setSystemTime(now)
      const { service: s } = open(seats)
      expect(s.snapshot("customer").grants[0].expiresAt).toBe(now + 30 * day)
      s.entitlements.reserve("customer", "event", Date.now(), "quiz-a")
      for (let n = 0; n < seats + 4; n += 1) {
        const id = `call-${n}`
        expect(beginPhoneCall(s.database, "customer", "event", id, now)).toBe(
          true,
        )
        endPhoneCall(s.database, "event", id, now + 3600_000)
      }
      expect(s.entitlements.usage("customer")[0]).toMatchObject({
        phoneUnlimited: true,
        phoneSeconds: (seats + 4) * 3600,
      })
      for (let n = 0; n < seats; n += 1) {
        expect(
          s.entitlements.admit("customer", "event", `seat-${n}`, () => null),
        ).toBeNull()
      }
      expect(
        s.entitlements.admit("customer", "event", "over", () => null),
      ).toContain("participantLimit")
      expect(
        s.entitlements.admit("customer", "event", "seat-0", () => null),
      ).toBeNull()
      expect(() =>
        beginPhoneCall(s.database, "other", "event", "x", now),
      ).toThrow("notFound")
      s.entitlements.start("customer", "event")
      s.entitlements.reserve("customer", "second", now, "quiz-a")
      s.entitlements.start("customer", "second", now)
      expect(() =>
        s.entitlements.reserve("customer", "other", now, "quiz-b"),
      ).toThrow("noGames")
      expect(() => s.entitlements.reserve("customer", "missing", now)).toThrow(
        "noGames",
      )
    },
  )
  it("applies expiry to previously reserved, unstarted games and rejects expired new starts", () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const { service: s } = open()
    s.entitlements.reserve("customer", "event", Date.now(), "quiz-a")
    expect(beginPhoneCall(s.database, "customer", "event", "old", now)).toBe(
      true,
    )
    vi.setSystemTime(now + 30 * day)
    expect(s.snapshot("customer").grants).toHaveLength(0)
    expect(() => s.entitlements.reserve("customer", "second")).toThrow(
      "noGames",
    )
    expect(() => s.entitlements.start("customer", "event")).toThrow("noGames")
    expect(
      s.entitlements.admit("customer", "event", "new", () => null),
    ).toContain("noGames")
    expect(() =>
      beginPhoneCall(s.database, "customer", "event", "new"),
    ).toThrow("noGames")
    expect(() =>
      beginPhoneCall(s.database, "customer", "event", "old"),
    ).toThrow("noGames")
  })
  it("retains active-room continuity across expiry", () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const { service: s } = open()
    s.entitlements.reserve("customer", "event", Date.now(), "quiz-a")
    s.entitlements.start("customer", "event")
    vi.setSystemTime(now + 30 * day)
    expect(beginPhoneCall(s.database, "customer", "event", "late")).toBe(true)
    expect(
      s.entitlements.admit("customer", "event", "late", () => null),
    ).toBeNull()
    expect(() => s.entitlements.reserve("customer", "other")).toThrow("noGames")
  })
  it("restores a historical paid zero-minute licence without rewriting payment rows", () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const dir = mkdtempSync(join(tmpdir(), "tadazz-event-licence-"))
    const path = join(dir, "billing.sqlite")
    let current: BillingService | undefined = undefined

    try {
      const { service: s, offer } = open(20, path)
      current = s
      // Simulate the historical schema/rows; no customer database is involved.
      s.database.sql
        .prepare(
          "UPDATE billing_grants SET starts_at=?,expires_at=NULL,paid_ends_at=NULL,source_quiz_id=NULL WHERE id='paid'",
        )
        .run(now - 7 * day)
      s.database.sql.exec(
        "DROP INDEX billing_grants_quiz; ALTER TABLE billing_grants DROP COLUMN source_quiz_id; ALTER TABLE billing_grants DROP COLUMN legacy_event_expires_at; ALTER TABLE billing_games DROP COLUMN source_quiz_id; ALTER TABLE billing_intents DROP COLUMN source_quiz_id",
      )
      services.splice(services.indexOf(s), 1)
      s.close()
      current = undefined
      const restored = new BillingService({ ...config, catalog: [offer] }, path)
      current = restored
      const expiry = now + 30 * day
      expect(
        activeGrants(restored.database, "customer", now)[0].expiresAt,
      ).toBe(expiry)
      expect(activeGrants(restored.database, "customer", expiry)).toEqual([])
      expect(() =>
        restored.entitlements.reserve("customer", "event", now, "quiz-a"),
      ).toThrow("noGames")
      restored.assignLicence("customer", "paid", "quiz-a")
      restored.entitlements.reserve("customer", "event", now, "quiz-a")
      expect(
        beginPhoneCall(restored.database, "customer", "event", "call"),
      ).toBe(true)
      expect(
        restored.database.sql
          .prepare(
            "SELECT expires_at,phone_minutes,legacy_event_expires_at FROM billing_grants WHERE id='paid'",
          )
          .get(),
      ).toMatchObject({
        expires_at: null,
        phone_minutes: 0,
        legacy_event_expires_at: expiry,
      })
      restored.close()
      current = undefined
      vi.setSystemTime(now + day)
      vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "45")
      const restarted = new BillingService(
        { ...config, catalog: [offer] },
        path,
      )
      current = restarted
      expect(
        activeGrants(restarted.database, "customer", now + day)[0].expiresAt,
      ).toBe(expiry)
      expect(
        restarted.snapshot("customer").eventLicences?.[0].sourceQuizId,
      ).toBe("quiz-a")
      restarted.database.sql.exec(
        "UPDATE billing_grants SET revoked=1 WHERE id='paid'",
      )
      expect(() =>
        beginPhoneCall(restarted.database, "customer", "event", "another"),
      ).toThrow("noGames")
      expect(
        restarted.entitlements.admit("customer", "event", "new", () => null),
      ).toContain("noGames")
    } finally {
      current?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it("assigns a legacy unbound licence once, idempotently, without spending it on new rooms", () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const { service: s } = open()
    s.database.sql.exec(
      "UPDATE billing_grants SET source_quiz_id=NULL WHERE id='paid'",
    )
    expect(s.snapshot("customer").eventLicences?.[0].status).toBe("unassigned")
    expect(() => s.assignLicence("other", "paid", "quiz-b")).toThrow("notFound")
    s.assignLicence("customer", "paid", "quiz-a")
    s.assignLicence("customer", "paid", "quiz-a")
    expect(() => s.assignLicence("customer", "paid", "quiz-b")).toThrow(
      "invalidRequest",
    )
    for (let i = 0; i < 5; i += 1) {
      s.entitlements.reserve("customer", `room-${i}`, now, "quiz-a")
      s.entitlements.start("customer", `room-${i}`, now)
    }
    expect(() =>
      s.entitlements.reserve("customer", "new", now, "quiz-b"),
    ).toThrow("noGames")
    expect(s.snapshot("customer").eventLicences?.[0]).toMatchObject({
      sourceQuizId: "quiz-a",
      status: "active",
    })
  })
  it("supports configured duration for new licences, validates config, and advertises policy", () => {
    vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "45")
    const { service: s, offer } = open()
    expect(activeGrants(s.database, "customer", now)[0].expiresAt).toBe(
      now + 45 * day,
    )
    const catalog = publicBillingCatalog({
      ...config,
      environment: "live",
      publishPricing: true,
      catalog: [offer],
    })
    expect(billingPublicCatalogSchema.parse(catalog).plans[0]).toMatchObject({
      phoneUnlimited: true,
      validityDays: 45,
      phoneMinutes: 0,
      participants: 20,
    })
    vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "0")
    expect(() => eventLicenceDays()).toThrow("configuration")
  })
})
