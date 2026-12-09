import { createHmac, randomUUID } from "node:crypto"
import { describe, it, expect, vi } from "vitest"
import { BillingService } from "../service"
import type { BillingPlan } from "../../../core/billing"
import { config as paddleConfig, plan as paddlePlan } from "../test-fixture"
import { isBillingCheckoutConfigured } from "../config"
import { creemCheckoutUrl } from "./client"

const product = {
  id: "prod_ExampleProduct12345",
  mode: "test",
  price: 6013,
  currency: "USD",
  billing_type: "onetime",
  status: "active",
}
const plan = {
  ...paddlePlan,
  phoneMinutes: 0,
  prices: [
    { priceId: product.id, currency: "USD" as const, amountMinor: 6013 },
  ],
}
const config = {
  ...paddleConfig,
  provider: "creem" as const,
  apiKey: "creem_test_synthetic",
  catalog: [plan],
}
const checkoutId = "ch_ExampleCheckout12345"
const order = {
  id: "ord_ExampleOrder12345",
  mode: "test",
  product: product.id,
  amount: 6013,
  currency: "USD",
  status: "paid",
  amount_due: 7013,
  amount_paid: 7013,
}
const input = () => ({
  requestId: randomUUID(),
  planId: plan.id,
  currency: "USD" as const,
})
function fixture(overrides: Record<string, unknown> = {}) {
  let checkout: Record<string, unknown> = {}
  const request = vi.fn<typeof fetch>((url, init) => {
    if (typeof url === "string" && url.includes("/products?")) {
      return Promise.resolve(Response.json({ ...product, ...overrides }))
    }

    if (init?.method === "POST") {
      const body = JSON.parse(init.body as string) as {
        request_id: string
        metadata: { tadazz_intent_id: string }
      }
      checkout = {
        id: checkoutId,
        mode: "test",
        status: "pending",
        product: product.id,
        units: 1,
        request_id: body.request_id,
        metadata: body.metadata,
        checkout_url: "https://www.creem.io/test/payment/example",
      }
    }

    return Promise.resolve(Response.json(checkout))
  })
  const s = new BillingService(config, ":memory:", request)
  const complete = (changes: Record<string, unknown> = {}) => ({
    ...checkout,
    status: "completed",
    order,
    ...changes,
  })
  const deliver = (
    eventType: string,
    object: unknown,
    id = `evt_${randomUUID().replaceAll("-", "")}`,
  ) => {
    const raw = JSON.stringify({ id, eventType, object })
    s.creem!.receive(
      raw,
      createHmac("sha256", config.webhookSecret).update(raw).digest("hex"),
    )
  }

  return {
    s,
    request,
    complete,
    deliver,
    setCheckout: (value: Record<string, unknown>) => {
      checkout = value
    },
  }
}
describe("Creem server-owned purchases", () => {
  it("selects scoped test credentials without Paddle client tokens; rejects unsupported plans", () => {
    expect(isBillingCheckoutConfigured({ ...config, clientToken: "" })).toBe(
      true,
    )
    expect(
      isBillingCheckoutConfigured({ ...config, environment: "live" }),
    ).toBe(false)
    expect(
      isBillingCheckoutConfigured({
        ...config,
        catalog: [{ ...plan, kind: "monthly" }],
      }),
    ).toBe(false)
  })
  it("creates one checkout per intent and validates owner before status reads", async () => {
    const f = fixture()

    try {
      const request = input(),
        first = await f.s.createCheckout("tenant-a", request)
      expect(first).toMatchObject({
        provider: "creem",
        completed: false,
        transactionId: checkoutId,
      })
      expect(await f.s.createCheckout("tenant-a", request)).toEqual(first)
      expect(
        f.request.mock.calls.filter(([, i]) => i?.method === "POST"),
      ).toHaveLength(1)
      const calls = f.request.mock.calls.length
      await expect(f.s.creem!.status("tenant-b", checkoutId)).rejects.toThrow(
        "notFound",
      )
      expect(f.request).toHaveBeenCalledTimes(calls)
      expect(f.s.snapshot("tenant-a").grants).toHaveLength(0)
      expect(f.s.snapshot("tenant-a").hasCustomer).toBe(false)
    } finally {
      f.s.close()
    }
  })
  it.each([
    { price: 6014 },
    { mode: "prod" },
    { currency: "EUR" },
    { status: "archived" },
    { billing_type: "recurring" },
    { pay_what_you_want: true },
  ])("rejects product drift before POST: %j", async (drift) => {
    const f = fixture(drift)

    try {
      await expect(f.s.createCheckout("tenant-a", input())).rejects.toThrow(
        "configuration",
      )
      expect(f.request).toHaveBeenCalledTimes(1)
    } finally {
      f.s.close()
    }
  })
  it("does not repeat a legacy uncertain POST without its original request", async () => {
    const f = fixture(),
      request = input()
    f.request
      .mockResolvedValueOnce(Response.json(product))
      .mockRejectedValueOnce(new Error("timeout"))

    try {
      await expect(f.s.createCheckout("tenant-a", request)).rejects.toThrow(
        "providerUnavailable",
      )
      // Simulate a pre-recovery deployment: the original provider request is unknown.
      f.s.database.sql.exec("DELETE FROM billing_checkout_requests")
      await expect(f.s.createCheckout("tenant-a", request)).rejects.toThrow(
        "checkoutPending",
      )
      expect(f.request).toHaveBeenCalledTimes(2)
    } finally {
      f.s.close()
    }
  })
  it("rejects tampering, wrong mode and wrong totals; strips personal data", async () => {
    const f = fixture()

    try {
      await f.s.createCheckout("tenant-a", input())
      expect(() => f.s.creem!.receive("{}", "0".repeat(64))).toThrow(
        "invalidEvent",
      )
      f.deliver("checkout.completed", f.complete({ mode: "prod" }))
      f.deliver(
        "checkout.completed",
        f.complete({ order: { ...order, amount: 1 } }),
      )
      expect(f.s.snapshot("tenant-a").grants).toHaveLength(0)
      f.deliver(
        "checkout.completed",
        f.complete({
          customer: { email: "private@example.invalid", name: "Private buyer" },
        }),
      )
      expect(f.s.snapshot("tenant-a").grants).toHaveLength(1)
      expect(
        JSON.stringify(
          f.s.database.sql
            .prepare("SELECT payload FROM billing_creem_events")
            .all(),
        ),
      ).not.toContain("private@example")
    } finally {
      f.s.close()
    }
  })
  it("fulfills authenticated API reconciliation without trusting return parameters", async () => {
    const f = fixture()

    try {
      await f.s.createCheckout("tenant-a", input())
      f.setCheckout(f.complete())
      await f.s.reconcile("tenant-a")
      expect(f.s.snapshot("tenant-a").grants).toHaveLength(1)
      expect(
        f.s.database.sql
          .prepare(
            "SELECT provider,amount_minor,currency FROM billing_financial_facts",
          )
          .all(),
      ).toEqual([{ provider: "creem", amount_minor: 7013, currency: "USD" }])
    } finally {
      f.s.close()
    }
  })
  it.each(["refund.created", "dispute.created"])(
    "replays and out-of-order %s never resurrect a grant",
    async (type) => {
      const f = fixture()

      try {
        await f.s.createCheckout("tenant-a", input())
        const reversal = {
          mode: "test",
          status: "succeeded",
          transaction: {
            mode: "test",
            order: order.id,
            amount_paid: 7013,
            refunded_amount: 7013,
          },
        }
        f.deliver(type, reversal)
        const completion = f.complete()
        f.deliver("checkout.completed", completion)
        f.deliver("checkout.completed", completion)
        expect(
          f.s.database.sql
            .prepare("SELECT COUNT(*) AS n FROM billing_grants")
            .get(),
        ).toEqual({ n: 1 })
        expect(f.s.snapshot("tenant-a").grants).toHaveLength(0)
        expect(
          f.s.database.sql
            .prepare(
              "SELECT SUM(amount_minor) AS refunded FROM billing_financial_refunds",
            )
            .get(),
        ).toMatchObject({ refunded: type === "refund.created" ? 7013 : null })
        expect(() => f.s.entitlements.reserve("tenant-a", "game-new")).toThrow(
          "noGames",
        )
      } finally {
        f.s.close()
      }
    },
  )
  it("retains access after partial refunds", async () => {
    const f = fixture()

    try {
      await f.s.createCheckout("tenant-a", input())
      f.deliver("checkout.completed", f.complete())
      f.deliver("refund.created", {
        mode: "test",
        status: "succeeded",
        transaction: {
          mode: "test",
          order: order.id,
          amount_paid: 7013,
          refunded_amount: 100,
        },
      })
      expect(f.s.snapshot("tenant-a").grants).toHaveLength(1)
    } finally {
      f.s.close()
    }
  })
  it("polls pending checkout whose order omits amount_paid without failing", async () => {
    const f = fixture()

    try {
      const created = await f.s.creem!.create("tenant-pending", input())
      f.setCheckout(
        f.complete({
          status: "pending",
          order: {
            id: "ord_PendingNoPaid00001",
            mode: "test",
            product: product.id,
            amount: 6013,
            currency: "USD",
            status: "pending",
            amount_due: 6013,
          },
        }),
      )
      const polled = await f.s.creem!.status(
        "tenant-pending",
        created.transactionId,
      )
      expect(polled.completed).toBe(false)
    } finally {
      f.s.close()
    }
  })
  it.each([
    "https://creem.io/test/checkout/prod_1234567890/ch_1234567890",
    "https://www.creem.io/checkout/prod_1234567890/ch_1234567890",
    "https://checkout.creem.io/ch_1234567890",
  ])("accepts official Creem checkout host %s", (url) => {
    expect(creemCheckoutUrl(url)).toBe(url)
  })
  it.each([
    "http://creem.io/x",
    "https://creem.io.evil.invalid/x",
    "https://user@creem.io/x",
    "https://creem.io:444/x",
  ])("rejects checkout redirect %s", (url) => {
    expect(() => creemCheckoutUrl(url)).toThrow()
  })
})

describe("Creem fixed-price event licence upgrade", () => {
  it("uses the original subtotal, preserves the licence and rejects a second pending upgrade", async () => {
    // oxlint-disable-next-line eslint/max-params -- Synthetic fixed-price offer coordinates.
    const make = (
      id: string,
      participants: number,
      amountMinor: number,
      kind: "single" | "upgrade" = "single",
    ): BillingPlan => ({
      ...plan,
      id,
      kind,
      participants,
      phoneMinutes: 0,
      prices: [
        {
          currency: "USD",
          priceId: `prod_UpgradeExample${id.replaceAll("-", "")}`,
          amountMinor,
        },
      ],
    })
    const first = make("single-20", 20, 6013)
    const second = make("single-50", 50, 8351)
    const upgrade = make("upgrade-20-50", 50, 2338, "upgrade")
    const catalog = [first, second, upgrade]
    const cfg = { ...config, catalog }
    let counter = 0
    const sessions = new Map<string, Record<string, unknown>>()
    const request = vi.fn<typeof fetch>((fetchInput, init) =>
      Promise.resolve(
        (() => {
          const url = new URL(
            fetchInput instanceof Request
              ? fetchInput.url
              : fetchInput.toString(),
          )

          if (url.pathname.endsWith("/products")) {
            const p = catalog.find(
              (x) => x.prices[0].priceId === url.searchParams.get("product_id"),
            )!

            return Response.json({
              id: p.prices[0].priceId,
              mode: "test",
              price: p.prices[0].amountMinor,
              currency: "USD",
              billing_type: "onetime",
              status: "active",
            })
          }

          if (init?.method === "POST") {
            const body = JSON.parse(init.body as string) as {
              product_id: string
              request_id: string
              metadata: { tadazz_intent_id: string }
            }
            counter += 1
            const id = `ch_UpgradeExample${counter}0000`
            const session = {
              id,
              mode: "test",
              status: "pending",
              product: body.product_id,
              units: 1,
              request_id: body.request_id,
              metadata: body.metadata,
              checkout_url: `https://www.creem.io/test/payment/${id}`,
            }
            sessions.set(id, session)

            return Response.json(session)
          }

          return Response.json(
            sessions.get(url.searchParams.get("checkout_id") ?? "") ?? {},
          )
        })(),
      ),
    )
    const s = new BillingService(cfg, ":memory:", request)
    function pay(id: string, offer: BillingPlan) {
      const amount = offer.prices[0].amountMinor
      const updated = {
        ...sessions.get(id),
        status: "completed",
        order: {
          id: id.replace("ch_", "ord_"),
          mode: "test",
          product: offer.prices[0].priceId,
          amount,
          currency: "USD",
          status: "paid",
          amount_due: amount + 100,
          amount_paid: amount + 100,
        },
      }
      sessions.set(id, updated)
      const raw = JSON.stringify({
        id: `evt_${randomUUID().replaceAll("-", "")}`,
        eventType: "checkout.completed",
        object: updated,
      })
      const signature = createHmac("sha256", cfg.webhookSecret)
        .update(raw)
        .digest("hex")
      s.creem!.receive(raw, signature)
      s.creem!.receive(raw, signature)
    }

    try {
      const original = await s.createCheckout("tenant-a", {
        planId: first.id,
        currency: "USD",
        requestId: randomUUID(),
        quizId: "q",
      })
      pay(original.transactionId, first)
      const [licence] = s.snapshot("tenant-a").eventLicences!
      expect(s.snapshot("tenant-a").licenceUpgradeOffers).toEqual([
        {
          grantId: licence.id,
          planId: upgrade.id,
          currency: "USD",
          amountMinor: 2338,
          participants: 50,
        },
      ])
      const req = {
        grantId: licence.id,
        planId: upgrade.id,
        currency: "USD" as const,
        requestId: randomUUID(),
      }
      s.entitlements.reserve("tenant-a", "room", Date.now(), "q")
      s.entitlements.start("tenant-a", "room")
      const pending = await s.createCheckout("tenant-a", req)
      expect(s.snapshot("tenant-a").eventLicences![0]).toEqual(licence)
      await expect(
        s.createCheckout("tenant-a", { ...req, requestId: randomUUID() }),
      ).rejects.toThrow("invalidRequest")
      expect((await s.createCheckout("tenant-a", req)).transactionId).toBe(
        pending.transactionId,
      )
      pay(pending.transactionId, upgrade)
      expect(s.snapshot("tenant-a").eventLicences).toEqual([
        { ...licence, participants: 50 },
      ])
      expect(s.snapshot("tenant-a").grants).toHaveLength(1)
      expect(s.entitlements.usage("tenant-a")).toContainEqual(
        expect.objectContaining({
          gameId: "room",
          participantLimit: 50,
          started: true,
        }),
      )
      expect(
        s.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get()?.n,
      ).toBe(2)
      expect(s.snapshot("tenant-a").licenceUpgradeOffers).toEqual([])
    } finally {
      s.close()
    }
  })
})
