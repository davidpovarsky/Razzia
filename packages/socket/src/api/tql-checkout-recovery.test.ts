import { createHmac, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { getAccountDb } from "@razzia/socket/services/account-db"
import { ensureAccountStorage } from "@razzia/socket/services/account-directory"
import { mintToken } from "@razzia/socket/services/auth"
import { requireBilling, closeBilling } from "@razzia/socket/services/billing"
import { SESSION_ROLES } from "@razzia/common/constants"
import { checkoutRequestId } from "@razzia/web/features/manager/billing/checkout-intent"
import {
  createOwnedQuiz,
  http,
} from "@razzia/socket/test/tql-commercial-runtime"
import {
  configureRecoveryBilling,
  recoverySecrets,
  SyntheticCheckoutProvider,
  type RecoveryProvider,
  type FailurePoint,
} from "@razzia/socket/test/tql-checkout-provider"

const originalFetch = fetch
const provider = new SyntheticCheckoutProvider(originalFetch)
const storage = new Map<string, string>()
beforeAll(() => {
  configureRecoveryBilling()
  vi.stubGlobal("fetch", provider.request)
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
  })
})
afterAll(() => {
  vi.unstubAllGlobals()
})

async function purchaseFixture(selected: RecoveryProvider) {
  const tenant = randomUUID()
  getAccountDb()
    .prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,0)")
    .run(
      tenant,
      [tenant, "@example.invalid"].join(""),
      "synthetic",
      "synthetic",
      Date.now(),
      Date.now(),
    )
  ensureAccountStorage(tenant)
  const { token } = await mintToken(tenant, SESSION_ROLES.MANAGER)
  const quiz = await createOwnedQuiz(tenant, ["TQL checkout", tenant].join(" "))
  const currency = selected === "stripe" ? "GBP" : "USD"
  const request = () => ({
    planId: "single-20",
    currency,
    quizId: quiz,
    requestId: checkoutRequestId(tenant, "single-20", currency, undefined, quiz)
      .id,
  })
  const config = await http("/billing/config", token)
  expect(config.status).toBe(200)

  return { tenant, token, quiz, request, origin: new URL(config.url).origin }
}

async function deliverPaid(selected: RecoveryProvider, origin: string) {
  const entry = provider.latest(selected)
  entry.paid = true
  const id = ["evt_Tql", randomUUID().replaceAll("-", "")].join("")
  const raw = JSON.stringify(
    selected === "stripe"
      ? {
          id,
          type: "checkout.session.completed",
          livemode: false,
          data: { object: { id: entry.checkoutId } },
        }
      : {
          id,
          eventType: "checkout.completed",
          object: SyntheticCheckoutProvider.creem(entry),
        },
  )
  const stamp = Math.floor(Date.now() / 1000)
  const signature =
    selected === "stripe"
      ? [
          "t=",
          stamp,
          ",v1=",
          createHmac("sha256", recoverySecrets.stripe)
            .update([stamp, ".", raw].join(""))
            .digest("hex"),
        ].join("")
      : createHmac("sha256", recoverySecrets.creem).update(raw).digest("hex")
  const headers = {
    "content-type": "application/json",
    [selected === "stripe" ? "Stripe-Signature" : "creem-signature"]: signature,
  }
  const url = [origin, "/api/billing/webhooks/", selected].join("")
  const results = await Promise.all([
    originalFetch(url, { method: "POST", headers, body: raw }),
    originalFetch(url, { method: "POST", headers, body: raw }),
  ])
  expect(results.map((response) => response.status)).toEqual([200, 200])
}

const cases: Array<[RecoveryProvider, FailurePoint]> = [
  ["stripe", "before-create"],
  ["stripe", "after-create"],
  ["creem", "before-create"],
  ["creem", "after-create"],
]
describe("TQL unpaid checkout recovery — real HTTP/service, synthetic PSP only", () => {
  it.each(cases)(
    "TQL-02-RECOVER-%s-%s: same-tab retry recovers an unpaid URL without another checkout identity",
    async (selected, failure) => {
      const f = await purchaseFixture(selected)
      const request = f.request()
      provider.failNext(selected, failure)
      const first = await http("/billing/checkout", f.token, request)
      expect(first.status).toBe(502)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
      expect(f.request().requestId).toBe(request.requestId)
      const retry = await http("/billing/checkout", f.token, f.request())
      expect(retry.status).toBe(200)
      const result = (await retry.json()) as {
        checkoutUrl?: string
        completed: boolean
      }
      expect(result.checkoutUrl).toMatch(/^https:\/\//u)
      expect(result.completed).toBe(false)
      const own = requireBilling()
        .database.sql.prepare(
          "SELECT id,transaction_id,source_quiz_id FROM billing_intents WHERE tenant_id=?",
        )
        .all(f.tenant)
      expect(own).toHaveLength(1)
      expect(own[0]).toMatchObject({
        source_quiz_id: f.quiz,
        transaction_id: provider.latest(selected).checkoutId,
      })
      await deliverPaid(selected, f.origin)
      await vi.waitFor(() =>
        expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
          expect.objectContaining({
            sourceQuizId: f.quiz,
            status: "active",
            participants: 20,
          }),
        ]),
      )
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(200)
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT COUNT(*) AS n FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE g.tenant_id=?",
          )
          .get(f.tenant)?.n,
      ).toBe(1)
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-BROWSER-LOSS-%s: lost browser response reuses the known provider checkout",
    async (selected) => {
      const f = await purchaseFixture(selected)
      const first = await http("/billing/checkout", f.token, f.request())
      expect(first.status).toBe(200)
      const original = (await first.json()) as { transactionId: string }
      const postCount = provider.posts.length
      const retry = await http("/billing/checkout", f.token, f.request())
      expect(retry.status).toBe(200)
      expect(await retry.json()).toMatchObject({
        transactionId: original.transactionId,
        completed: false,
      })
      expect(provider.posts).toHaveLength(postCount)
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-DELAYED-%s: signed delayed completion and duplicate delivery recover one correct licence",
    async (selected) => {
      const f = await purchaseFixture(selected)
      provider.failNext(selected, "after-create")
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(502)
      await deliverPaid(selected, f.origin)
      await vi.waitFor(() =>
        expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
          expect.objectContaining({
            sourceQuizId: f.quiz,
            status: "active",
            participants: 20,
          }),
        ]),
      )
      const postCount = provider.posts.length
      const retry = await http("/billing/checkout", f.token, f.request())
      expect(retry.status).toBe(200)
      expect(await retry.json()).toMatchObject({ completed: true })
      expect(provider.posts).toHaveLength(postCount)
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT COUNT(*) AS n FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE g.tenant_id=?",
          )
          .get(f.tenant)?.n,
      ).toBe(1)
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-SYNC-%s: reconciliation recovers the missing checkout identity before a browser retry",
    async (selected) => {
      const f = await purchaseFixture(selected)
      provider.failNext(selected, "after-create")
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(502)
      expect((await http("/billing/sync", f.token, {})).status).toBe(200)
      const postCount = provider.posts.length
      const retry = await http("/billing/checkout", f.token, f.request())
      expect(retry.status).toBe(200)
      expect(await retry.json()).toMatchObject({
        transactionId: provider.latest(selected).checkoutId,
        completed: false,
      })
      expect(provider.posts).toHaveLength(postCount)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-RESTART-%s: durable exact request survives restart and catalog/tax changes",
    async (selected) => {
      const f = await purchaseFixture(selected)
      provider.failNext(selected, "after-create")
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(502)
      const original = provider.posts.at(-1)!
      closeBilling()
      const billing = requireBilling()
      const savedConfig = structuredClone(billing.config)

      try {
        if (selected === "stripe") {
          billing.config.stripe!.automaticTax = true
          billing.config.stripe!.products = {}
          billing.config.stripe!.catalog = []
        } else {
          billing.config.catalog = billing.config.catalog.map((plan) => ({
            ...plan,
            prices: plan.prices.map((price) => ({
              ...price,
              amountMinor: price.amountMinor + 1000,
            })),
          }))
        }

        const retry = await http("/billing/checkout", f.token, f.request())
        expect(retry.status).toBe(200)
        expect(await retry.json()).toMatchObject({
          transactionId: provider.latest(selected).checkoutId,
          completed: false,
        })
        expect(provider.posts.at(-1)).toEqual(original)
      } finally {
        Object.assign(billing.config, savedConfig)
        closeBilling()
      }

      await deliverPaid(selected, f.origin)
      await vi.waitFor(() =>
        expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
          expect.objectContaining({
            sourceQuizId: f.quiz,
            status: "active",
            participants: 20,
          }),
        ]),
      )
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-CONCURRENT-%s: three retries and delayed signed settlement retain one purchase",
    async (selected) => {
      const f = await purchaseFixture(selected)
      provider.failNext(selected, "after-create")
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(502)
      const entry = provider.latest(selected)
      // Provider settlement exists, but its webhook has not reached the app.
      entry.paid = true
      const retries = await Promise.all(
        Array.from({ length: 3 }, () =>
          http("/billing/checkout", f.token, f.request()),
        ),
      )
      expect(retries.map((response) => response.status)).toEqual([
        200, 200, 200,
      ])
      const results: unknown[] = await Promise.all(
        retries.map((response) => response.json()),
      )
      for (const result of results) {
        expect(result).toMatchObject({
          transactionId: entry.checkoutId,
          completed: true,
        })
      }
      await deliverPaid(selected, f.origin)
      expect(
        provider.entries.filter((item) => item.intentId === entry.intentId),
      ).toHaveLength(1)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
        expect.objectContaining({
          sourceQuizId: f.quiz,
          status: "active",
          participants: 20,
        }),
      ])
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT COUNT(*) AS n FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE g.tenant_id=?",
          )
          .get(f.tenant)?.n,
      ).toBe(1)
      const posts = provider.posts.filter(
        (post) => post.provider === selected && post.body === entry.body,
      )
      expect(new Set(posts.map((post) => post.key)).size).toBe(1)
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-BINDING-%s: pending recovery rejects changing the saved quiz or plan",
    async (selected) => {
      const f = await purchaseFixture(selected)
      const request = f.request()
      provider.failNext(selected, "after-create")
      expect((await http("/billing/checkout", f.token, request)).status).toBe(
        502,
      )
      const another = await createOwnedQuiz(
        f.tenant,
        ["Other TQL quiz", randomUUID()].join(" "),
      )
      const postCount = provider.posts.length
      expect(
        (
          await http("/billing/checkout", f.token, {
            ...request,
            quizId: another,
          })
        ).status,
      ).toBe(400)
      expect(
        (
          await http("/billing/checkout", f.token, {
            ...request,
            planId: "single-50",
          })
        ).status,
      ).toBe(400)
      expect(provider.posts).toHaveLength(postCount)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
      expect((await http("/billing/checkout", f.token, request)).status).toBe(
        200,
      )
    },
  )

  it.each([
    ["stripe", "aged"],
    ["stripe", "legacy"],
    ["stripe", "credential"],
    ["creem", "aged"],
    ["creem", "legacy"],
    ["creem", "credential"],
  ] as const)(
    "TQL-02-GUARD-%s-%s: unproven replay stays blocked without a second provider POST; signed completion still recovers",
    async (selected, guard) => {
      const f = await purchaseFixture(selected)
      provider.failNext(selected, "after-create")
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(502)
      const entry = provider.latest(selected)
      const billing = requireBilling()
      const config =
        selected === "stripe" ? billing.config.stripe! : billing.config
      const key = config.apiKey

      if (guard === "aged") {
        billing.database.sql
          .prepare(
            "UPDATE billing_checkout_requests SET first_sent_at=? WHERE intent_id=?",
          )
          .run(Date.now() - 23 * 60 * 60 * 1000, entry.intentId)
      }

      if (guard === "legacy") {
        billing.database.sql
          .prepare("DELETE FROM billing_checkout_requests WHERE intent_id=?")
          .run(entry.intentId)
      }

      if (guard === "credential") {
        config.apiKey = [key, "rotated"].join("")
      }

      try {
        const postCount = provider.posts.length
        const retry = await http("/billing/checkout", f.token, f.request())
        expect(retry.status).toBe(409)
        expect(await retry.json()).toMatchObject({
          error: "extensions:billing.errors.checkoutPending",
        })
        expect(provider.posts).toHaveLength(postCount)
        expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
      } finally {
        config.apiKey = key
      }

      await deliverPaid(selected, f.origin)
      await vi.waitFor(() =>
        expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
          expect.objectContaining({
            sourceQuizId: f.quiz,
            status: "active",
            participants: 20,
          }),
        ]),
      )
      const postCount = provider.posts.length
      const recovered = await http("/billing/checkout", f.token, f.request())
      expect(recovered.status).toBe(200)
      expect(await recovered.json()).toMatchObject({ completed: true })
      expect(provider.posts).toHaveLength(postCount)
    },
  )

  it.each(["stripe", "creem"] as const)(
    "TQL-02-RESPONSE-BINDING-%s: retry cannot return a different valid checkout owned by the same tenant",
    async (selected) => {
      const f = await purchaseFixture(selected)
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(200)
      const other = provider.latest(selected)
      const quiz = await createOwnedQuiz(
        f.tenant,
        ["Second purchase", randomUUID()].join(" "),
      )
      const request = { ...f.request(), quizId: quiz, requestId: randomUUID() }
      provider.failNext(selected, "after-create")
      expect((await http("/billing/checkout", f.token, request)).status).toBe(
        502,
      )
      const intended = provider.latest(selected)
      provider.respondNextCreate(selected, other.original)
      expect((await http("/billing/checkout", f.token, request)).status).toBe(
        400,
      )
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT transaction_id FROM billing_intents WHERE id=?",
          )
          .get(intended.intentId),
      ).toMatchObject({ transaction_id: null })
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
      const recovered = await http("/billing/checkout", f.token, request)
      expect(recovered.status).toBe(200)
      expect(await recovered.json()).toMatchObject({
        transactionId: intended.checkoutId,
        completed: false,
      })
    },
  )

  it("TQL-02-PRICE-DRIFT-creem: recovery revalidates the frozen price before replaying a checkout that may not yet exist", async () => {
    const f = await purchaseFixture("creem")
    provider.failNext("creem", "before-create")
    expect((await http("/billing/checkout", f.token, f.request())).status).toBe(
      502,
    )
    const postCount = provider.posts.length
    provider.creemProductPrice = 6014

    try {
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(503)
      expect(provider.posts).toHaveLength(postCount)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([])
    } finally {
      provider.creemProductPrice = 6013
    }

    const recovered = await http("/billing/checkout", f.token, f.request())
    expect(recovered.status).toBe(200)
    expect(await recovered.json()).toMatchObject({ completed: false })
  })

  it.each(["stripe", "creem"] as const)(
    "TQL-02-SYNC-PARTIAL-%s: an unreplayable intent does not prevent another paid checkout from reconciling",
    async (selected) => {
      const f = await purchaseFixture(selected)
      expect(
        (await http("/billing/checkout", f.token, f.request())).status,
      ).toBe(200)
      const paid = provider.latest(selected)
      const quiz = await createOwnedQuiz(
        f.tenant,
        ["Pending legacy", randomUUID()].join(" "),
      )
      const request = { ...f.request(), quizId: quiz, requestId: randomUUID() }
      provider.failNext(selected, "after-create")
      expect((await http("/billing/checkout", f.token, request)).status).toBe(
        502,
      )
      const legacy = provider.latest(selected)
      const { sql } = requireBilling().database
      sql
        .prepare("DELETE FROM billing_checkout_requests WHERE intent_id=?")
        .run(legacy.intentId)
      sql
        .prepare("UPDATE billing_intents SET created_at=? WHERE id=?")
        .run(Date.now() + 1000, legacy.intentId)
      paid.paid = true
      const count = provider.posts.length
      expect((await http("/billing/sync", f.token, {})).status).toBe(502)
      expect(provider.posts).toHaveLength(count)
      expect(requireBilling().snapshot(f.tenant).eventLicences).toEqual([
        expect.objectContaining({
          sourceQuizId: f.quiz,
          status: "active",
          participants: 20,
        }),
      ])
      expect(
        sql
          .prepare(
            "SELECT completed,transaction_id FROM billing_intents WHERE id=?",
          )
          .get(legacy.intentId),
      ).toMatchObject({ completed: 0, transaction_id: null })
    },
  )
})
