import { describe, expect, it } from "vitest"
import type { BillingPlan } from "../../core/billing"
import { service, plan } from "./test-fixture"
import { recordPurchase, recomputePurchaseGrant } from "./purchases"
import { validLicenceUpgradePlan } from "./upgrade-plans"

const tiers = [20, 50, 100, 250]
const gbp = [5000, 7000, 10000, 20000]
const usd = [6013, 8351, 10689, 16702]
const single: BillingPlan[] = tiers.map((participants, i) => ({
  ...plan,
  id: `single-${participants}`,
  participants,
  phoneMinutes: 0,
  prices: [
    {
      currency: "GBP",
      priceId: `price_TestGBP${participants}00`,
      amountMinor: gbp[i],
    },
    {
      currency: "USD",
      priceId: `prod_TestUSD${participants}00`,
      amountMinor: usd[i],
    },
  ],
}))
describe("approved licence upgrade tiers", () => {
  it.each([
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ])("quotes only the exact difference for tier indices %i to %i", (a, b) => {
    const upgrade: BillingPlan = {
      ...single[b],
      id: `upgrade-${tiers[a]}-${tiers[b]}`,
      kind: "upgrade",
      prices: [
        {
          currency: "GBP",
          priceId: "price_UpgradeExample1",
          amountMinor: gbp[b] - gbp[a],
        },
        {
          currency: "USD",
          priceId: "prod_UpgradeExample1",
          amountMinor: usd[b] - usd[a],
        },
      ],
    }
    expect(validLicenceUpgradePlan(upgrade, single)).toBe(true)
    expect(
      validLicenceUpgradePlan(
        {
          ...upgrade,
          prices: upgrade.prices.map((p) => ({
            ...p,
            amountMinor: p.amountMinor + 1,
          })),
        },
        single,
      ),
    ).toBe(false)
    expect(
      validLicenceUpgradePlan({ ...upgrade, participants: tiers[a] }, single),
    ).toBe(false)
  })
})
describe("stable licence capacity", () => {
  it.each([true, false])(
    "preserves the original grant through successive upgrades and refunds, unique=%s",
    (unique) => {
      const s = service()
      const t = "tenant-a"
      const now = Date.now()

      try {
        recordPurchase(s.database, {
          id: "base",
          tenantId: t,
          plan: single[0],
          startsAt: now,
          expiresAt: null,
          transactionId: "base",
          sourceQuizId: "quiz",
        })

        if (!unique) {
          s.database.sql
            .prepare(
              "UPDATE billing_grants SET unique_participants=0 WHERE id=?",
            )
            .run("base")
        }

        const [base] = s.snapshot(t).eventLicences!
        // Purchase is linked to the saved licence before any room exists.
        recordPurchase(s.database, {
          id: "step1",
          tenantId: t,
          plan: { ...single[1], kind: "upgrade", id: "upgrade-20-50" },
          startsAt: now,
          expiresAt: null,
          transactionId: "step1",
          targetGrant: "base",
        })
        s.entitlements.reserve(t, "room", Date.now(), "quiz")
        s.entitlements.start(t, "room")
        expect(s.entitlements.usage(t)[0].participantLimit).toBe(50)
        recordPurchase(s.database, {
          id: "step2",
          tenantId: t,
          plan: { ...single[2], kind: "upgrade", id: "upgrade-50-100" },
          startsAt: now,
          expiresAt: null,
          transactionId: "step2",
          targetGrant: "base",
        })
        expect(s.snapshot(t).eventLicences).toEqual([
          { ...base, participants: 100 },
        ])
        expect(s.entitlements.usage(t)[0].participantLimit).toBe(100)
        expect(s.snapshot(t).grants).toHaveLength(1)
        s.database.sql
          .prepare(
            "UPDATE billing_purchases SET revoked=1 WHERE transaction_id=?",
          )
          .run("step1")
        recomputePurchaseGrant(s.database, "step1")
        expect(s.snapshot(t).eventLicences).toEqual([base])
        expect(s.entitlements.usage(t)[0].participantLimit).toBe(20)
        expect(() =>
          s.entitlements.reserve("tenant-b", "foreign", Date.now(), "quiz"),
        ).toThrow("noGames")
        s.database.sql
          .prepare("UPDATE billing_grants SET expires_at=? WHERE id=?")
          .run(Date.now() - 1, "base")
        expect(() =>
          s.entitlements.reserve(t, "expired", Date.now(), "quiz"),
        ).toThrow("noGames")
      } finally {
        s.close()
      }
    },
  )
})
