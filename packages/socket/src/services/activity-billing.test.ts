// oxlint-disable eslint/no-loop-func -- Fixture ledger transactions execute synchronously within each bounded test loop.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type {
  ActivityEventName,
  ActivityFilters,
} from "@razzia/common/types/activity"
import { BillingDatabase } from "../../../../extensions/src/server/billing/database"
import { recordPurchase } from "../../../../extensions/src/server/billing/purchases"
import {
  recordBillingFinancialFact,
  recordBillingRefund,
  recordBillingRefundAdjustment,
  recordBillingCheckoutOutcome,
} from "../../../../extensions/src/server/billing/activity-ledger"
import { plan } from "../../../../extensions/src/server/billing/test-fixture"
import { BillingActivityReconciler } from "./activity-billing"
import {
  flushActivity,
  getActivityStore,
  recordActivity,
  stopActivity,
} from "./activity-runtime"

// oxlint-disable-next-line eslint/init-declarations -- Every fixture opens and closes its own database through beforeEach/afterEach.
let db: BillingDatabase,
  directory = ""
const filters = (name?: ActivityEventName): ActivityFilters => ({
  from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
  to: new Date(Date.now() + 10_000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 200,
  ...(name ? { name } : {}),
})
const events = (name?: ActivityEventName) => {
  flushActivity(500)

  return getActivityStore()!.events(filters(name)).items
}
function settle(
  id = "stripe:pi_PRIVATE_123456789",
  at = Date.now(),
  providerEnvironment?: "live" | "sandbox",
) {
  db.transaction(() => {
    const grantId = recordPurchase(db, {
      id,
      transactionId: id,
      tenantId: "tenant-fixture",
      plan,
      startsAt: at,
      expiresAt: null,
    })
    recordBillingFinancialFact(db, {
      transactionId: id,
      tenantId: "tenant-fixture",
      provider: "stripe",
      amountMinor: 100,
      currency: "GBP",
      purchasedAt: at,
      grantId,
      providerEnvironment,
    })
  })
}
beforeEach(() => {
  stopActivity()
  directory = mkdtempSync(join(tmpdir(), "tadazz-billing-activity-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv(
    "TADAZZ_ACTIVITY_HMAC_KEY",
    "synthetic-billing-activity-key-with-32-characters",
  )
  vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", "tenant-fixture")
  db = new BillingDatabase(":memory:")
})
afterEach(() => {
  db.close()
  stopActivity()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

describe("financial activity reconciliation", () => {
  it("excludes an authoritative sandbox settlement from the production environment", () => {
    vi.stubEnv("NODE_ENV", "production")
    settle("stripe:pi_sandbox", Date.now(), "sandbox")
    new BillingActivityReconciler(
      { database: db },
      recordActivity,
      Date.now() - 1000,
    ).reconcile()
    expect(events("checkout.succeeded")[0].environment).toBe("test")
    expect(events("billing.entitlement.granted")[0].environment).toBe("test")
    db.transaction(() =>
      recordBillingRefund(db, "stripe:pi_sandbox", 20, Date.now()),
    )
    new BillingActivityReconciler({ database: db }).reconcile()
    expect(events("billing.refunded")[0].environment).toBe("test")
  })
  it("recovers a commit/enqueue crash gap once across repeated reconciliation and process restart", () => {
    const began = Date.now() - 1000
    settle()
    let unavailable = true
    const replay = new BillingActivityReconciler(
      { database: db },
      (input) =>
        unavailable
          ? { accepted: false, retryable: true }
          : recordActivity(input),
      began,
    )
    replay.reconcile()
    expect(events()).toHaveLength(0)
    unavailable = false
    replay.reconcile()
    replay.reconcile()
    new BillingActivityReconciler(
      { database: db },
      recordActivity,
      began,
    ).reconcile()
    expect(events("checkout.succeeded")).toHaveLength(1)
    expect(events("billing.entitlement.granted")).toHaveLength(1)
    expect(events("checkout.succeeded")[0]).toMatchObject({
      source: "provider",
      evidence: "provider_verified",
      actorClass: "automated_test",
      accountId: "tenant-fixture",
      metadata: { amountMinor: 100, currency: "GBP" },
    })
    expect(JSON.stringify(events())).not.toContain("pi_PRIVATE_123456789")
    expect(events("billing.entitlement.granted")[0].metadata.grantId).toMatch(
      /^[a-f0-9]{64}$/u,
    )
  })
  it("uses cumulative refund deltas once despite duplicate and out-of-order provider notifications", () => {
    settle()
    const replay = new BillingActivityReconciler({ database: db })
    replay.reconcile()
    for (const amount of [20, 20, 10, 60, 60, 100, 120]) {
      db.transaction(() =>
        recordBillingRefund(
          db,
          "stripe:pi_PRIVATE_123456789",
          amount,
          Date.now(),
        ),
      )
    }
    replay.reconcile()
    new BillingActivityReconciler({ database: db }).reconcile()
    const refunds = events("billing.refunded")
    expect(refunds).toHaveLength(3)
    expect(
      refunds.reduce((sum, row) => sum + Number(row.metadata.amountMinor), 0),
    ).toBe(100)
    expect(events("checkout.succeeded")).toHaveLength(1)
  })
  it("deduplicates Paddle adjustment identity independently of event notification IDs", () => {
    settle("txn_PRIVATE_123456789")
    for (const id of ["adj-first", "adj-first", "adj-second"]) {
      db.transaction(() =>
        recordBillingRefundAdjustment(
          db,
          "txn_PRIVATE_123456789",
          id,
          20,
          "GBP",
          Date.now(),
        ),
      )
    }
    new BillingActivityReconciler({ database: db }).reconcile()
    expect(events("billing.refunded")).toHaveLength(2)
    expect(
      events("billing.refunded").reduce(
        (sum, row) => sum + Number(row.metadata.amountMinor),
        0,
      ),
    ).toBe(40)
  })
  it("rolls financial facts back with a rejected business transaction and leaves observer failure outside commit", () => {
    expect(() =>
      db.transaction(() => {
        const id = "stripe:pi_rolled_back"
        const grantId = recordPurchase(db, {
          id,
          transactionId: id,
          tenantId: "tenant-fixture",
          plan,
          startsAt: Date.now(),
          expiresAt: null,
        })
        recordBillingFinancialFact(db, {
          transactionId: id,
          tenantId: "tenant-fixture",
          provider: "stripe",
          amountMinor: 100,
          currency: "GBP",
          purchasedAt: Date.now(),
          grantId,
        })
        throw new Error("business rejected")
      }),
    ).toThrow("business rejected")
    new BillingActivityReconciler({ database: db }).reconcile()
    expect(events()).toHaveLength(0)
    db.onCommitted = () => {
      throw new Error("observer unavailable")
    }
    expect(() => settle()).not.toThrow()
    expect(
      db.sql.prepare("SELECT COUNT(*) AS n FROM billing_purchases").get(),
    ).toMatchObject({ n: 1 })
  })
  it("marks historical ledger evidence and does not invent checkout attempts or missing paid totals", () => {
    vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", "")
    settle("stripe:pi_old", Date.now() - 86_400_000)
    db.transaction(() =>
      recordPurchase(db, {
        id: "creem:ord_legacy",
        transactionId: "creem:ord_legacy",
        tenantId: "tenant-fixture",
        plan,
        startsAt: Date.now() - 86_400_000,
        expiresAt: null,
      }),
    )
    new BillingActivityReconciler({ database: db }).reconcile()
    expect(events("checkout.succeeded")).toHaveLength(1)
    expect(events("checkout.succeeded")[0]).toMatchObject({
      source: "backfill",
      evidence: "historical_source",
      actorClass: "unknown",
      metadata: { provenance: "billing_purchases" },
    })
    expect(events("billing.entitlement.granted")).toHaveLength(2)
    expect(events("checkout.attempted")).toHaveLength(0)
  })
  it("records a verified failure outcome without creating money or entitlement", () => {
    db.sql
      .prepare(
        "INSERT INTO billing_intents(id,tenant_id,plan_json,price_id,currency,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(
        "intent-fixture",
        "tenant-fixture",
        JSON.stringify(plan),
        plan.prices[0].priceId,
        "GBP",
        Date.now(),
      )
    for (let i = 0; i < 2; i += 1) {
      db.transaction(() =>
        recordBillingCheckoutOutcome(
          db,
          "stripe",
          "intent-fixture",
          "failed",
          Date.now(),
        ),
      )
    }
    new BillingActivityReconciler(
      { database: db },
      recordActivity,
      Date.now() - 1000,
    ).reconcile()
    expect(events("checkout.failed")).toHaveLength(1)
    expect(events("checkout.failed")[0]).toMatchObject({
      outcome: "failure",
      evidence: "provider_verified",
    })
    expect(events("checkout.succeeded")).toHaveLength(0)
    expect(events("billing.entitlement.granted")).toHaveLength(0)
  })
})
