import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { BillingService } from "./service"
import { ReconciliationQueue } from "./reconciliation-queue"
import { readBillingConfig } from "./config"
import {
  configureRecoveryBilling,
  SyntheticCheckoutProvider,
  type RecoveryProvider,
} from "@razzia/socket/test/tql-checkout-provider"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup()
  }
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function fixture(selected: RecoveryProvider) {
  const directory = mkdtempSync(join(tmpdir(), "tql-fair-reconcile-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  configureRecoveryBilling()
  let now = Date.now()
  vi.spyOn(Date, "now").mockImplementation(() => now)
  const provider = new SyntheticCheckoutProvider(() =>
    Promise.reject(new Error("No external requests in this fixture")),
  )
  const blocked = new Set<string>()
  const attempts = new Set<string>()
  const attemptedProviders = {
    stripe: new Set<string>(),
    creem: new Set<string>(),
  }
  let requestCounts: Record<string, number> = {}
  let httpCalls = 0
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    httpCalls += 1
    const requestProvider =
      url.hostname === "api.stripe.com" ? "stripe" : "creem"
    const route = `${requestProvider} ${init?.method ?? "GET"} ${url.pathname.replace(/\/(?:price_|prod_|cs_|pi_)[^/]+$/u, "/:id")}`
    requestCounts[route] = (requestCounts[route] ?? 0) + 1
    const body = typeof init?.body === "string" ? init.body : ""
    let intent: string | undefined = undefined

    if (init?.method === "POST") {
      intent =
        requestProvider === "stripe"
          ? (new URLSearchParams(body).get("client_reference_id") ?? undefined)
          : (JSON.parse(body) as { request_id?: string }).request_id
    } else {
      intent = provider.entries.find(
        (entry) =>
          url.pathname.endsWith(entry.checkoutId) ||
          url.pathname.endsWith(entry.paymentId) ||
          url.searchParams.get("checkout_id") === entry.checkoutId,
      )?.intentId
    }

    if (intent) {
      attempts.add(intent)
      attemptedProviders[requestProvider].add(intent)
    }

    if (intent && blocked.has(intent) && init?.method === "POST") {
      throw new Error("Synthetic unresolved provider response")
    }

    return provider.request(input, init)
  }
  const config = readBillingConfig()
  const database = join(directory, "billing.sqlite")
  let service = new BillingService(config, database, fetcher)
  cleanups.push(() => {
    service.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const create = async (
    tenant: string,
    unbound = false,
    purchaseProvider = selected,
  ) => {
    // Respect the original server's ten-new-intents-per-minute gate.
    now += 61000
    const request = {
      requestId: randomUUID(),
      planId: "single-20",
      currency:
        purchaseProvider === "stripe" ? ("GBP" as const) : ("USD" as const),
      quizId: randomUUID(),
    }

    if (unbound) {
      provider.failNext(purchaseProvider, "after-create")
    }

    const creation = service.createCheckout(tenant, request)

    if (unbound) {
      await expect(creation).rejects.toThrow("providerUnavailable")
    } else {
      await creation
    }

    const entry = provider.latest(purchaseProvider)
    entry.paid = true

    if (unbound) {
      blocked.add(entry.intentId)
    }

    return { ...entry, quizId: request.quizId }
  }
  const sync = async (tenant: string) => {
    attempts.clear()
    attemptedProviders.stripe.clear()
    attemptedProviders.creem.clear()
    requestCounts = {}
    httpCalls = 0

    try {
      await service.reconcile(tenant)
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain("providerUnavailable")
    }

    expect(attemptedProviders.stripe.size).toBeLessThanOrEqual(20)
    expect(attemptedProviders.creem.size).toBeLessThanOrEqual(20)
    const counts = {
      stripe: attemptedProviders.stripe.size,
      creem: attemptedProviders.creem.size,
    }
    console.info(
      "TQL_SYNTHETIC_RECONCILE",
      JSON.stringify({ counts, httpCalls, requestCounts }),
    )

    return {
      ids: [...attempts],
      httpCalls,
      counts,
      requests: { ...requestCounts },
    }
  }
  const completed = (id: string) =>
    service.database.sql
      .prepare("SELECT completed FROM billing_intents WHERE id=?")
      .get(id)?.completed === 1

  return {
    create,
    sync,
    completed,
    blocked,
    current: () => service,
    restart: () => {
      service.close()
      service = new BillingService(config, database, fetcher)
    },
  }
}

describe.each(["stripe", "creem"] as const)(
  "TQL fair bounded reconciliation — %s, synthetic PSP",
  (selected) => {
    it("does not starve an older known payment behind twenty newer unbound failures", async () => {
      const f = fixture(selected)
      const tenant = randomUUID()
      const original = await f.create(tenant)
      // oxlint-disable no-await-in-loop -- Seed distinct original provider requests in chronological order.
      for (let i = 0; i < 20; i += 1) {
        await f.create(tenant, true)
      }
      // oxlint-enable no-await-in-loop
      const cycle = await f.sync(tenant)
      expect(f.completed(original.intentId)).toBe(true)
      expect(cycle.ids).toContain(original.intentId)
      expect(f.current().snapshot(tenant).eventLicences).toEqual([
        expect.objectContaining({
          sourceQuizId: original.quizId,
          status: "active",
          participants: 20,
        }),
      ])
    })

    it("does not replace newest-first starvation with oldest-failure starvation", async () => {
      const f = fixture(selected)
      const tenant = randomUUID()
      // oxlint-disable no-await-in-loop -- Chronological provider fixture.
      for (let i = 0; i < 25; i += 1) {
        await f.create(tenant, true)
      }
      const newest = []
      for (let i = 0; i < 5; i += 1) {
        newest.push(await f.create(tenant))
      }
      // oxlint-enable no-await-in-loop
      await f.sync(tenant)
      await f.sync(tenant)
      expect(newest.every((entry) => f.completed(entry.intentId))).toBe(true)
    })

    it("retains fair turns across restart and new arrivals, isolates tenants, and preserves financial history", async () => {
      const f = fixture(selected)
      const tenant = randomUUID()
      const otherTenant = randomUUID()
      const historical = await f.create(tenant)
      await f.sync(tenant)
      expect(f.completed(historical.intentId)).toBe(true)
      const beforeHistory = f
        .current()
        .database.sql.prepare(
          "SELECT * FROM billing_financial_facts ORDER BY transaction_id",
        )
        .all()
      const old = []
      // oxlint-disable no-await-in-loop -- Chronological provider fixture.
      for (let i = 0; i < 25; i += 1) {
        old.push(await f.create(tenant, true))
      }
      // oxlint-enable no-await-in-loop
      const first = await f.sync(tenant)
      expect(new Set(first.ids)).toEqual(
        new Set(old.slice(0, 20).map((entry) => entry.intentId)),
      )
      const fresh = []
      // oxlint-disable no-await-in-loop -- Chronological provider fixture.
      for (let i = 0; i < 12; i += 1) {
        fresh.push(await f.create(tenant))
      }
      const other = await f.create(otherTenant)
      // oxlint-enable no-await-in-loop
      const beforeIntents = f
        .current()
        .database.sql.prepare(
          "SELECT id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id FROM billing_intents ORDER BY id",
        )
        .all()
      f.restart()
      const second = await f.sync(tenant)
      for (const entry of old.slice(20)) {
        expect(second.ids).toContain(entry.intentId)
      }
      expect(f.completed(other.intentId)).toBe(false)
      await f.sync(tenant)
      expect(fresh.every((entry) => f.completed(entry.intentId))).toBe(true)
      f.blocked.clear()
      // oxlint-disable no-await-in-loop -- Every cycle retains the original twenty-intent bound.
      for (let cycle = 0; cycle < 3; cycle += 1) {
        await f.sync(tenant)
      }
      // oxlint-enable no-await-in-loop
      expect(old.every((entry) => f.completed(entry.intentId))).toBe(true)
      expect(f.completed(other.intentId)).toBe(false)
      await f.sync(otherTenant)
      expect(f.completed(other.intentId)).toBe(true)
      expect(f.current().snapshot(otherTenant).eventLicences).toEqual([
        expect.objectContaining({
          sourceQuizId: other.quizId,
          participants: 20,
        }),
      ])
      expect(
        f
          .current()
          .database.sql.prepare(
            "SELECT id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id FROM billing_intents ORDER BY id",
          )
          .all(),
      ).toEqual(beforeIntents)
      const historicalFact = f
        .current()
        .database.sql.prepare(
          "SELECT * FROM billing_financial_facts WHERE transaction_id=?",
        )
        .get(beforeHistory[0].transaction_id)
      expect(historicalFact).toEqual(beforeHistory[0])
      expect(
        f
          .current()
          .database.sql.prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get()?.n,
      ).toBe(39)
    })
  },
)

it("keeps independent twenty-intent turns for simultaneous Stripe and Creem queues", async () => {
  const f = fixture("stripe")
  const tenant = randomUUID()
  const delayed = []
  const paid = []
  // oxlint-disable no-await-in-loop -- Seed both canonical provider routes without external I/O.
  for (let i = 0; i < 23; i += 1) {
    delayed.push(await f.create(tenant, true, "stripe"))
    paid.push(await f.create(tenant, false, "creem"))
  }
  // oxlint-enable no-await-in-loop
  const first = await f.sync(tenant)
  expect(first.counts).toEqual({ stripe: 20, creem: 20 })
  expect(paid.filter((entry) => f.completed(entry.intentId))).toHaveLength(20)
  const second = await f.sync(tenant)
  expect(second.counts).toEqual({ stripe: 20, creem: 3 })
  expect(paid.every((entry) => f.completed(entry.intentId))).toBe(true)
  expect(delayed.some((entry) => f.completed(entry.intentId))).toBe(false)
  for (const entry of delayed.slice(20)) {
    expect(second.ids).toContain(entry.intentId)
  }
})

// A deterministic ledger backlog fixture exercises scheduler work, not PSP acceptance.
it("bounds scheduling metadata for ten thousand accumulated pending intents", async () => {
  const f = fixture("creem")
  const tenant = randomUUID()
  const original = await f.create(tenant)
  const { database } = f.current()
  const seed = database.sql.prepare(
    `INSERT INTO billing_intents(id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id)
     SELECT ?,tenant_id,plan_json,price_id,currency,created_at+?,? FROM billing_intents WHERE id=?`,
  )
  database.transaction(() => {
    for (let index = 1; index <= 10000; index += 1) {
      seed.run(
        index.toString(16).padStart(64, "0"),
        index,
        `backlog-quiz-${index}`,
        original.intentId,
      )
    }
  })
  const readSizes: number[] = []
  const prepare = database.sql.prepare.bind(database.sql)
  vi.spyOn(database.sql, "prepare").mockImplementation((sql) => {
    const statement = prepare(sql)
    const read = statement.all.bind(statement)
    vi.spyOn(statement, "all").mockImplementation((...parameters) => {
      const rows = read(...parameters)
      readSizes.push(rows.length)

      return rows
    })

    return statement
  })
  const queue = new ReconciliationQueue(database)
  const started = performance.now()
  const first = queue.take(tenant, "creem")
  const firstMs = performance.now() - started
  const firstMetadata = database.sql
    .prepare("SELECT COUNT(*) AS n FROM billing_reconciliation_queue")
    .get()?.n
  expect(first).toHaveLength(20)
  expect(firstMetadata).toBe(20)
  expect(Math.max(0, ...readSizes)).toBeLessThanOrEqual(20)
  const secondStarted = performance.now()
  const second = queue.take(tenant, "creem")
  const secondMs = performance.now() - secondStarted
  const secondMetadata = database.sql
    .prepare("SELECT COUNT(*) AS n FROM billing_reconciliation_queue")
    .get()?.n
  expect(second).toHaveLength(20)
  expect(secondMetadata).toBe(30)
  expect(Math.max(0, ...readSizes)).toBeLessThanOrEqual(20)
  expect(
    second.filter((row) => first.some((prior) => prior.id === row.id)),
  ).toHaveLength(10)
  console.info(
    "TQL_BACKLOG_SCHEDULER",
    JSON.stringify({
      pending: 10001,
      firstMs,
      secondMs,
      firstMetadata,
      secondMetadata,
      readSizes,
    }),
  )
  expect(
    database.sql.prepare("SELECT COUNT(*) AS n FROM billing_purchases").get()
      ?.n,
  ).toBe(0)
})

describe.each(["stripe", "creem"] as const)(
  "TQL continued arrivals — %s, synthetic PSP",
  (selected) => {
    it("progresses both fresh checkouts and prior failures while arrivals continue", async () => {
      const f = fixture(selected)
      const tenant = randomUUID()
      const delayed = []
      // oxlint-disable no-await-in-loop -- Real sequential isolated service operations, respecting the creation throttle.
      for (let index = 0; index < 25; index += 1) {
        delayed.push(await f.create(tenant, true))
      }
      await f.sync(tenant)
      const delayedIds = new Set(delayed.map((entry) => entry.intentId))
      const later = []
      const seenDelayed = new Set<string>()
      for (let cycle = 0; cycle < 4; cycle += 1) {
        for (let arrival = 0; arrival < 12; arrival += 1) {
          later.push(await f.create(tenant))
        }
        const priorCompleted = later.filter((entry) =>
          f.completed(entry.intentId),
        ).length
        const result = await f.sync(tenant)
        const oldAttempts = result.ids.filter((id) => delayedIds.has(id))
        expect(oldAttempts.length).toBeGreaterThanOrEqual(10)
        for (const id of oldAttempts) {
          seenDelayed.add(id)
        }
        expect(
          later.filter((entry) => f.completed(entry.intentId)).length,
        ).toBeGreaterThan(priorCompleted)
      }
      expect(seenDelayed.size).toBe(25)
      await f.sync(tenant)
      await f.sync(tenant)
      // oxlint-enable no-await-in-loop
      expect(later.every((entry) => f.completed(entry.intentId))).toBe(true)
      expect(delayed.some((entry) => f.completed(entry.intentId))).toBe(false)
      expect(
        f
          .current()
          .database.sql.prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get()?.n,
      ).toBe(48)
    })
  },
)
