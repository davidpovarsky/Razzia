import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BillingService } from "./service"
import { config, plan } from "./test-fixture"
import { recordPurchase } from "./purchases"
import {
  beginPhoneCall,
  cancelPhoneCallReservation,
  endPhoneCall,
  phoneSeconds,
} from "./phone-meter"

const now = Date.parse("2026-12-07T00:00:00Z")
let service: BillingService | undefined = undefined
function activeService() {
  if (!service) {
    throw new Error("Billing fixture was not initialized")
  }

  return service
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  service = new BillingService(config, ":memory:")
  recordPurchase(service.database, {
    id: "tql-paid",
    tenantId: "tql-tenant",
    plan: { ...plan, id: "single-20", participants: 20, phoneMinutes: 0 },
    startsAt: now,
    expiresAt: null,
    transactionId: "tql-synthetic",
    sourceQuizId: "tql-quiz",
  })
  service.entitlements.reserve("tql-tenant", "tql-room", now, "tql-quiz")
})
afterEach(() => {
  service?.close()
  vi.useRealTimers()
})
describe("TQL phone reservation recovery boundaries", () => {
  it("TQL-04-R01: a rejected fresh reservation is reversible without ending the real call", () => {
    const { database: db } = activeService()
    expect(beginPhoneCall(db, "tql-tenant", "tql-room", "retry", now)).toBe(
      true,
    )
    expect(cancelPhoneCallReservation(db, "tql-room", "retry")).toBe(true)
    expect(
      beginPhoneCall(db, "tql-tenant", "tql-room", "retry", now + 1000),
    ).toBe(true)
    endPhoneCall(db, "tql-room", "retry", now + 11000)
    expect(phoneSeconds(db, "tql-room")).toBe(10)
  })
  it("TQL-04-R02: genuine ended calls remain immutable and cannot replay", () => {
    const { database: db } = activeService()
    beginPhoneCall(db, "tql-tenant", "tql-room", "ended", now)
    endPhoneCall(db, "tql-room", "ended", now + 60000)
    expect(cancelPhoneCallReservation(db, "tql-room", "ended")).toBe(false)
    expect(() =>
      beginPhoneCall(db, "tql-tenant", "tql-room", "ended", now + 61000),
    ).toThrow("invalidRequest")
    expect(phoneSeconds(db, "tql-room")).toBe(60)
  })
  it("TQL-04-R03: a progressed live call cannot be discarded", () => {
    const { database: db } = activeService()
    beginPhoneCall(db, "tql-tenant", "tql-room", "progressed", now)
    expect(
      beginPhoneCall(db, "tql-tenant", "tql-room", "progressed", now + 10000),
    ).toBe(false)
    expect(cancelPhoneCallReservation(db, "tql-room", "progressed")).toBe(false)
    expect(phoneSeconds(db, "tql-room")).toBe(10)
  })
  it("TQL-04-R04: provider usage and unrelated calls are preserved", () => {
    const { database: db } = activeService()
    beginPhoneCall(db, "tql-tenant", "tql-room", "used", now)
    activeService().entitlements.recordPhoneUsage(
      "tql-tenant",
      "tql-room",
      "used",
      30,
    )
    beginPhoneCall(db, "tql-tenant", "tql-room", "unrelated", now)
    endPhoneCall(db, "tql-room", "unrelated", now + 20000)
    expect(cancelPhoneCallReservation(db, "tql-room", "used")).toBe(false)
    expect(cancelPhoneCallReservation(db, "wrong-room", "unrelated")).toBe(
      false,
    )
    expect(phoneSeconds(db, "tql-room")).toBe(50)
    expect(
      db.sql.prepare("SELECT COUNT(*) AS n FROM billing_purchases").get()?.n,
    ).toBe(1)
  })
})
