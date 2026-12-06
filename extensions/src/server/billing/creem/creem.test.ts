import { createHmac, randomUUID } from "node:crypto"
import { describe, it, expect, vi } from "vitest"
import { BillingService } from "../service"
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
  it.each([
    "http://creem.io/x",
    "https://creem.io.evil.invalid/x",
    "https://user@creem.io/x",
    "https://creem.io:444/x",
  ])("rejects checkout redirect %s", (url) => {
    expect(() => creemCheckoutUrl(url)).toThrow()
  })
})
