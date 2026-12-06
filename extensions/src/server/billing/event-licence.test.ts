import { afterEach, describe, expect, it, vi } from "vitest"
import { BillingService } from "./service"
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
function open(participants = 20) {
  const offer = {
    ...plan,
    id: `single-${participants}`,
    participants,
    phoneMinutes: 0,
  }
  const service = new BillingService(
    { ...config, catalog: [offer] },
    ":memory:",
  )
  services.push(service)
  recordPurchase(service.database, {
    id: "paid",
    tenantId: "customer",
    plan: offer,
    startsAt: now,
    expiresAt: null,
    transactionId: "paid-fixture",
  })
  return { service, offer }
}
afterEach(() => {
  for (const service of services.splice(0)) service.close()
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
      s.entitlements.reserve("customer", "event")
      for (let n = 0; n < seats + 4; n++) {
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
      for (let n = 0; n < seats; n++) {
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
      expect(() => s.entitlements.reserve("customer", "second")).toThrow(
        "noGames",
      )
    },
  )
  it("applies expiry to previously reserved, unstarted games and rejects expired new starts", () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const { service: s } = open()
    s.entitlements.reserve("customer", "event")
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
    const { service: s } = open()
    // Synthetic pre-release fixture: legacy records had no explicit expiration.
    s.database.sql
      .prepare(
        "UPDATE billing_grants SET starts_at=?,expires_at=NULL,paid_ends_at=NULL WHERE id='paid'",
      )
      .run(now - 7 * day)
    const expiry = Date.parse("2026-12-06T21:00:00Z") + 30 * day
    expect(activeGrants(s.database, "customer", now)[0].expiresAt).toBe(expiry)
    expect(activeGrants(s.database, "customer", expiry)).toEqual([])
    s.entitlements.reserve("customer", "event")
    expect(beginPhoneCall(s.database, "customer", "event", "call")).toBe(true)
    expect(
      s.database.sql
        .prepare(
          "SELECT expires_at,phone_minutes FROM billing_grants WHERE id='paid'",
        )
        .get(),
    ).toMatchObject({ expires_at: null, phone_minutes: 0 })
    s.database.sql.exec("UPDATE billing_grants SET revoked=1 WHERE id='paid'")
    expect(() =>
      beginPhoneCall(s.database, "customer", "event", "another"),
    ).toThrow("noGames")
    expect(
      s.entitlements.admit("customer", "event", "new", () => null),
    ).toContain("noGames")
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

  it("preserves remaining games when a legacy paid licence had a failed start before the incident baseline", () => {
    vi.useFakeTimers()
    const baseline = Date.parse("2026-12-06T21:00:00Z")
    const preBaselineStart = Date.parse("2026-12-06T20:46:09Z")
    vi.setSystemTime(now)
    const { service: s } = open()
    s.database.sql
      .prepare(
        "UPDATE billing_grants SET starts_at=?,expires_at=NULL,paid_ends_at=NULL WHERE id='paid'",
      )
      .run(preBaselineStart - 60_000)
    s.database.sql
      .prepare(
        "INSERT INTO billing_games (game_id,tenant_id,grant_id,participants,started_at,phone_minutes) VALUES ('failed-before-fix','customer','paid',20,?,0)",
      )
      .run(preBaselineStart)
    expect(s.snapshot("customer").grants[0]).toMatchObject({
      id: "paid",
      remainingGames: 1,
      expiresAt: baseline + 30 * day,
    })
    s.entitlements.reserve("customer", "retry-after-fix", now)
    expect(beginPhoneCall(s.database, "customer", "retry-after-fix", "call-1", now)).toBe(true)
    s.entitlements.start("customer", "retry-after-fix", now)
    expect(s.snapshot("customer").grants[0].remainingGames).toBe(0)
    expect(() => s.entitlements.reserve("customer", "third", now)).toThrow("noGames")
  })
})
