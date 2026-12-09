import { createHmac, randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it, expect, vi } from "vitest"
import { BillingService } from "../service"
import { config as paddleConfig } from "../test-fixture"
import { publicBillingCatalog } from "../public-catalog"
import { compatibleStripeConfig, type BillingConfig } from "../config"
import {
  readStripeBillingConfig,
  stripeCheckoutConfigured,
  type StripeBillingConfig,
} from "./config"
import { stripeCheckoutUrl } from "./client"
import { StripeBilling } from "./service"
import { BillingDatabase } from "../database"
import type { BillingPlan } from "../../../core/billing"

const participants = [20, 50, 100, 250],
  amounts = [5000, 7000, 10000, 20000]
const plans = participants.map((n, i) => ({
  id: `single-${n}`,
  version: 1,
  kind: "single" as const,
  participants: n,
  games: 1,
  phoneMinutes: 0,
  prices: [
    {
      currency: "GBP" as const,
      priceId: `price_TadazzExample${n}`,
      amountMinor: amounts[i],
    },
  ],
}))
const stripe: StripeBillingConfig = {
  enabled: true,
  environment: "sandbox",
  apiKey: "sk_test_synthetic",
  webhookSecret: "whsec_syntheticsecretfortestsonly",
  accountId: "acct_ExampleAccount12345",
  merchantApproved: false,
  readinessVerified: false,
  catalog: plans,
  products: Object.fromEntries(
    plans.map((p) => [
      p.prices[0].priceId,
      `prod_TadazzExample${p.participants}`,
    ]),
  ),
}
const primaryPlan = {
  ...plans[0],
  prices: [
    {
      currency: "USD" as const,
      priceId: "prod_CreemExample12345",
      amountMinor: 6013,
    },
  ],
}
const config: BillingConfig = {
  ...paddleConfig,
  provider: "creem",
  apiKey: "creem_test_synthetic",
  catalog: [primaryPlan],
  stripe,
}
type Json = Record<string, unknown>

function fetchUrl(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : input.toString()
}

// oxlint-disable-next-line eslint/max-params -- Synthetic provider session coordinates.
function mockSession(
  p: BillingPlan,
  body: URLSearchParams,
  counter: number,
  products = stripe.products,
) {
  const id = `cs_test_ExampleSession000${counter}`
  const price = {
    id: p.prices[0].priceId,
    active: true,
    livemode: false,
    currency: "gbp",
    unit_amount: p.prices[0].amountMinor,
    type: "one_time",
    product: products[p.prices[0].priceId],
    tax_behavior: "inclusive",
    recurring: null,
    custom_unit_amount: null,
    transform_quantity: null,
  }

  return {
    id,
    livemode: false,
    mode: "payment",
    status: "open",
    payment_status: "unpaid",
    client_reference_id: body.get("client_reference_id") ?? "",
    metadata: {
      tadazz_intent_id: body.get("metadata[tadazz_intent_id]") ?? "",
    },
    currency: "gbp",
    amount_subtotal: p.prices[0].amountMinor,
    amount_total: p.prices[0].amountMinor,
    url: `https://checkout.stripe.com/c/pay/${id}`,
    payment_intent: `pi_ExamplePayment000${counter}`,
    total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    line_items: { has_more: false, data: [{ quantity: 1, price }] },
    automatic_tax: {
      enabled: body.get("automatic_tax[enabled]") === "true",
      status: null as string | null,
    },
    adaptive_pricing: { enabled: false },
  }
}

function fixture(
  options: {
    path?: string
    config?: BillingConfig
    price?: Json
    payment?: Json
    failPost?: boolean
  } = {},
) {
  const cfg = structuredClone(options.config ?? config)
  const sessions = new Map<string, ReturnType<typeof mockSession>>()
  let last: Record<string, string> = {},
    counter = 0,
    refunded = 0,
    dispute = "needs_response"
  const request = vi.fn<typeof fetch>((input, init) =>
    Promise.resolve(
      (() => {
        const url = new URL(fetchUrl(input)),
          path = url.pathname

        if (url.hostname === "test-api.creem.io") {
          if (path.endsWith("/products")) {
            return Response.json({
              id: primaryPlan.prices[0].priceId,
              mode: "test",
              price: 6013,
              currency: "USD",
              billing_type: "onetime",
              status: "active",
            })
          }

          if (init?.method === "POST") {
            const body = JSON.parse(
              typeof init.body === "string" ? init.body : "",
            ) as Json

            return Response.json({
              id: "ch_CreemExample12345",
              mode: "test",
              status: "pending",
              product: body.product_id,
              units: 1,
              request_id: body.request_id,
              metadata: body.metadata,
              checkout_url: "https://www.creem.io/test/payment/example",
            })
          }
        }

        if (path === "/v1/account") {
          return Response.json({
            id: stripe.accountId,
            country: "GB",
            charges_enabled: true,
            payouts_enabled: true,
            details_submitted: true,
          })
        }

        if (path.startsWith("/v1/prices/")) {
          const p = cfg.stripe!.catalog.find(
            (candidate) =>
              candidate.prices[0].priceId === path.split("/").at(-1),
          )!

          return Response.json({
            id: p.prices[0].priceId,
            active: true,
            livemode: false,
            currency: "gbp",
            unit_amount: p.prices[0].amountMinor,
            type: "one_time",
            product: cfg.stripe!.products[p.prices[0].priceId],
            tax_behavior: "inclusive",
            recurring: null,
            custom_unit_amount: null,
            transform_quantity: null,
            ...options.price,
          })
        }

        if (path.startsWith("/v1/products/")) {
          return Response.json({
            id: path.split("/").at(-1),
            active: true,
            livemode: false,
          })
        }

        if (path === "/v1/checkout/sessions" && init?.method === "POST") {
          const body = new URLSearchParams(
            typeof init.body === "string" ? init.body : "",
          )
          last = Object.fromEntries(body)
          const p = cfg.stripe!.catalog.find(
            (candidate) =>
              candidate.prices[0].priceId === body.get("line_items[0][price]"),
          )!
          counter += 1
          const session = mockSession(p, body, counter, cfg.stripe!.products)
          sessions.set(session.id, session)

          if (options.failPost) {
            throw new Error("Lost create response")
          }

          return Response.json(session)
        }

        if (path.startsWith("/v1/checkout/sessions/")) {
          return Response.json(sessions.get(path.split("/").at(-1)!) ?? {})
        }

        if (path.startsWith("/v1/payment_intents/")) {
          const session = [...sessions.values()].find(
            (s) => s.payment_intent === path.split("/").at(-1),
          )!

          return Response.json({
            id: session.payment_intent,
            livemode: false,
            currency: "gbp",
            metadata: session.metadata,
            amount: session.amount_total,
            amount_received:
              session.payment_status === "paid" ? session.amount_total : 0,
            status:
              session.payment_status === "paid"
                ? "succeeded"
                : "requires_payment_method",
            ...options.payment,
          })
        }

        if (path.startsWith("/v1/disputes/")) {
          return Response.json({
            id: path.split("/").at(-1),
            livemode: false,
            charge: "ch_ExampleStripeCharge0001",
            status: dispute,
          })
        }

        if (path.startsWith("/v1/charges/")) {
          const [session] = sessions.values()

          return Response.json({
            id: path.split("/").at(-1),
            livemode: false,
            currency: "gbp",
            amount: session.amount_total,
            amount_refunded: refunded,
            paid: true,
            payment_intent: session.payment_intent,
          })
        }

        throw new Error(`Unexpected synthetic provider route ${path}`)
      })(),
    ),
  )
  const service = new BillingService(cfg, options.path ?? ":memory:", request)
  const input = (index = 0) => ({
    requestId: randomUUID(),
    planId: plans[index].id,
    currency: "GBP" as const,
  })
  const event = (
    type: string,
    objectId: string,
    eventId = `evt_${randomUUID().replaceAll("-", "")}`,
  ) => ({
    id: eventId,
    type,
    livemode: false,
    data: {
      object: {
        id: objectId,
        email: "must-not-be-persisted@example.invalid",
        card: "never-store-this",
      },
    },
  })
  const deliver = (e: Json, now = Date.now()) => {
    const raw = JSON.stringify(e),
      t = Math.floor(now / 1000)
    const h = createHmac("sha256", stripe.webhookSecret)
      .update(`${t}.${raw}`)
      .digest("hex")
    service.stripe!.receive(raw, `t=${t},v1=${h}`, now)
  }
  const paid = (id: string) => {
    const s = sessions.get(id)!
    s.status = "complete"
    s.payment_status = "paid"
    s.automatic_tax.status = s.automatic_tax.enabled ? "complete" : null

    return s
  }

  return {
    service,
    request,
    cfg,
    sessions,
    input,
    event,
    deliver,
    paid,
    last: () => last,
    setRefund: (n: number) => {
      refunded = n
    },
    setDispute: (value: string) => {
      dispute = value
    },
  }
}

describe("additional fixed GBP Stripe provider", () => {
  it.each([
    "checkout.session.async_payment_failed",
    "checkout.session.expired",
  ])(
    "never grants an untaxed unpaid purchase after duplicate %s events",
    async (type) => {
      const f = fixture({
        config: { ...config, stripe: { ...stripe, automaticTax: false } },
      })

      try {
        const checkout = await f.service.createCheckout("tenant-a", f.input())

        if (type === "checkout.session.expired") {
          f.sessions.get(checkout.transactionId)!.status = "expired"
        }

        const event = f.event(type, checkout.transactionId)
        f.deliver(event)
        f.deliver(event)
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
        expect(
          (await f.service.stripe!.status("tenant-a", checkout.transactionId))
            .status,
        ).toBe(type.endsWith("expired") ? "cancelled" : "failed")
      } finally {
        f.service.close()
      }
    },
  )
  it("freezes the selected quiz in the checkout intent and provisions it on payment", async () => {
    const f = fixture({
      config: { ...config, stripe: { ...stripe, automaticTax: false } },
    })

    try {
      const req = { ...f.input(), quizId: "saved-quiz" }
      const checkout = await f.service.createCheckout("tenant-a", req)
      await expect(
        f.service.createCheckout("tenant-a", { ...req, quizId: "other-quiz" }),
      ).rejects.toThrow("invalidRequest")
      expect(f.service.snapshot("tenant-a").eventLicences).toEqual([])
      f.paid(checkout.transactionId)
      const event = f.event(
        "checkout.session.completed",
        checkout.transactionId,
      )
      f.deliver(event)
      f.deliver(event)
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").eventLicences).toHaveLength(1)
      expect(f.service.snapshot("tenant-a").eventLicences?.[0]).toMatchObject({
        sourceQuizId: "saved-quiz",
        status: "active",
      })
      expect(f.service.snapshot("tenant-b").eventLicences).toEqual([])
      f.service.entitlements.reserve(
        "tenant-a",
        "room-one",
        Date.now(),
        "saved-quiz",
      )
      f.service.entitlements.start("tenant-a", "room-one")
      f.service.entitlements.reserve(
        "tenant-a",
        "room-two",
        Date.now(),
        "saved-quiz",
      )
      f.service.entitlements.start("tenant-a", "room-two")
      expect(() =>
        f.service.entitlements.reserve(
          "tenant-a",
          "room-three",
          Date.now(),
          "other-quiz",
        ),
      ).toThrow("noGames")
    } finally {
      f.service.close()
    }
  })
  it("retains partial-refund access and revokes a fully refunded untaxed GBP licence once", async () => {
    const f = fixture({
      config: { ...config, stripe: { ...stripe, automaticTax: false } },
    })

    try {
      const checkout = await f.service.createCheckout("tenant-a", f.input())
      f.paid(checkout.transactionId)
      f.deliver(f.event("checkout.session.completed", checkout.transactionId))
      await f.service.stripe!.drain()
      f.setRefund(1000)
      f.deliver(f.event("charge.refunded", "ch_ExampleStripeCharge0001"))
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
      f.setRefund(5000)
      const event = f.event("charge.refunded", "ch_ExampleStripeCharge0001")
      f.deliver(event)
      f.deliver(event)
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
    } finally {
      f.service.close()
    }
  })
  it("reads explicit no-tax configuration and preserves the legacy default", () => {
    expect(
      readStripeBillingConfig({
        TADAZZ_STRIPE_ENABLED: "true",
        STRIPE_AUTOMATIC_TAX: "false",
      })?.automaticTax,
    ).toBe(false)
    expect(
      readStripeBillingConfig({ TADAZZ_STRIPE_ENABLED: "true" })?.automaticTax,
    ).toBe(true)
    expect(() =>
      readStripeBillingConfig({
        TADAZZ_STRIPE_ENABLED: "true",
        STRIPE_AUTOMATIC_TAX: "invalid",
      }),
    ).toThrow()
  })
  it.each([0, 1, 2, 3])(
    "settles fixed GBP package %i with no tax, even after configuration changes",
    async (index) => {
      const f = fixture({
        config: { ...config, stripe: { ...stripe, automaticTax: false } },
      })

      try {
        const checkout = await f.service.createCheckout(
          "tenant-a",
          f.input(index),
        )
        expect(f.last()["automatic_tax[enabled]"]).toBe("false")
        expect(f.last()["adaptive_pricing[enabled]"]).toBe("false")
        f.service.stripe!.config.automaticTax = true
        const session = f.paid(checkout.transactionId)
        expect(session.amount_total).toBe(amounts[index])
        expect(session.total_details.amount_tax).toBe(0)
        expect(session.automatic_tax.status).toBeNull()
        const event = f.event(
          "checkout.session.completed",
          checkout.transactionId,
        )
        f.deliver(event)
        f.deliver(event)
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
        expect(
          (await f.service.stripe!.status("tenant-a", checkout.transactionId))
            .completed,
        ).toBe(true)
      } finally {
        f.service.close()
      }
    },
  )
  it.each(["enabled", "positive-tax", "unexpected-status"])(
    "rejects changed no-tax checkout policy: %s",
    async (mutation) => {
      const f = fixture({
        config: { ...config, stripe: { ...stripe, automaticTax: false } },
      })

      try {
        const checkout = await f.service.createCheckout("tenant-a", f.input())
        const session = f.paid(checkout.transactionId)

        if (mutation === "enabled") {
          session.automatic_tax.enabled = true
        }

        if (mutation === "positive-tax") {
          session.total_details.amount_tax = 750
        }

        if (mutation === "unexpected-status") {
          session.automatic_tax.status = "complete"
        }

        f.deliver(f.event("checkout.session.completed", checkout.transactionId))
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      } finally {
        f.service.close()
      }
    },
  )
  it("preserves automatic tax on existing orders after new orders disable it", async () => {
    const f = fixture()

    try {
      const checkout = await f.service.createCheckout("tenant-a", f.input())
      f.service.stripe!.config.automaticTax = false
      const session = f.paid(checkout.transactionId)
      session.total_details.amount_tax = 750
      f.deliver(f.event("checkout.session.completed", checkout.transactionId))
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
    } finally {
      f.service.close()
    }
  })
  it("migrates existing product bindings with the original automatic-tax policy", () => {
    const db = new BillingDatabase(":memory:")

    try {
      db.sql.exec(
        "CREATE TABLE billing_stripe_intents (intent_id TEXT PRIMARY KEY, product_id TEXT NOT NULL); INSERT INTO billing_stripe_intents VALUES ('legacy-intent','prod_LegacyExample')",
      )
      expect(
        new StripeBilling(db, { ...stripe, automaticTax: false }).config
          .automaticTax,
      ).toBe(false)
      expect(
        new StripeBilling(db, { ...stripe, automaticTax: false }).config
          .automaticTax,
      ).toBe(false)
      expect(
        db.sql
          .prepare(
            "SELECT product_id,automatic_tax FROM billing_stripe_intents",
          )
          .get(),
      ).toEqual({ product_id: "prod_LegacyExample", automatic_tax: 1 })
    } finally {
      db.close()
    }
  })
  it("fulfils the exact inclusive GBP amount when the provider reports positive tax", async () => {
    const f = fixture()

    try {
      const checkout = await f.service.createCheckout("tenant-a", f.input())
      const session = f.paid(checkout.transactionId)
      session.total_details.amount_tax = 750
      f.deliver(f.event("checkout.session.completed", checkout.transactionId))
      await f.service.stripe!.drain()
      expect(session.amount_total).toBe(5000)
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
    } finally {
      f.service.close()
    }
  })
  it("preserves the existing primary provider error when Stripe is absent", async () => {
    const f = fixture({ config: { ...config, stripe: undefined } })
    const original = new Error("Existing primary provider failure")

    try {
      vi.spyOn(f.service.creem!, "reconcile").mockRejectedValue(original)
      await expect(f.service.reconcile("tenant-a")).rejects.toBe(original)
    } finally {
      f.service.close()
    }
  })
  it("retains the existing Paddle GBP route while Stripe is gated", async () => {
    const f = fixture({
      config: { ...paddleConfig, stripe: { ...stripe, enabled: false } },
    })
    const primary = vi
      .spyOn(f.service.checkout, "create")
      .mockRejectedValue(new Error("Paddle route retained"))

    try {
      await expect(
        f.service.createCheckout("tenant-a", f.input()),
      ).rejects.toThrow("Paddle route retained")
      expect(primary).toHaveBeenCalledOnce()
      expect(f.request).not.toHaveBeenCalled()
    } finally {
      f.service.close()
    }
  })
  it("reconciles Stripe even when the primary provider is temporarily unavailable", async () => {
    const f = fixture()

    try {
      const checkout = await f.service.createCheckout("tenant-a", f.input())
      f.paid(checkout.transactionId)
      vi.spyOn(f.service.creem!, "reconcile").mockRejectedValue(
        new Error("Primary provider offline"),
      )
      await expect(f.service.reconcile("tenant-a")).rejects.toThrow(
        "providerUnavailable",
      )
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
    } finally {
      f.service.close()
    }
  })
  it.each(["c", "g"])(
    "accepts the canonical Stripe /%s/pay hosted path only for the bound session",
    (prefix) => {
      const id = "cs_test_ExampleSession0001"
      const url = `https://checkout.stripe.com/${prefix}/pay/${id}#provider-fragment`
      expect(stripeCheckoutUrl(url, id)).toBe(url)
      expect(() =>
        stripeCheckoutUrl(url, "cs_test_AnotherSession0001"),
      ).toThrow()
    },
  )
  it("creates each approved one-time GBP offer with exact amounts and one POST per request", async () => {
    const f = fixture()

    try {
      for (let i = 0; i < 4; i += 1) {
        const req = f.input(i),
          first = await f.service.createCheckout("tenant-a", req)
        expect(first).toMatchObject({ provider: "stripe", completed: false })
        expect(f.last()).toMatchObject({
          currency: "gbp",
          mode: "payment",
          "line_items[0][quantity]": "1",
          "automatic_tax[enabled]": "true",
          allow_promotion_codes: "false",
          "adaptive_pricing[enabled]": "false",
        })
        expect(f.sessions.get(first.transactionId)?.amount_total).toBe(
          amounts[i],
        )
        expect(await f.service.createCheckout("tenant-a", req)).toEqual(first)
      }
      expect(
        f.request.mock.calls.filter(
          ([u, i]) =>
            fetchUrl(u).includes("api.stripe.com/v1/checkout/sessions") &&
            i?.method === "POST",
        ),
      ).toHaveLength(4)
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
    } finally {
      f.service.close()
    }
  })
  it("keeps Creem as the USD route and does not call Stripe for a Creem purchase", async () => {
    const f = fixture()

    try {
      expect(
        await f.service.createCheckout("tenant-a", {
          requestId: randomUUID(),
          planId: primaryPlan.id,
          currency: "USD",
        }),
      ).toMatchObject({ provider: "creem" })
      expect(
        f.request.mock.calls.every(([u]) =>
          fetchUrl(u).startsWith("https://test-api.creem.io/"),
        ),
      ).toBe(true)
    } finally {
      f.service.close()
    }
  })
  it("checks ownership before any canonical payment read", async () => {
    const f = fixture()

    try {
      const c = await f.service.createCheckout("tenant-a", f.input())
      const n = f.request.mock.calls.length
      await expect(
        f.service.stripe!.status("tenant-b", c.transactionId),
      ).rejects.toThrow("notFound")
      expect(f.request).toHaveBeenCalledTimes(n)
    } finally {
      f.service.close()
    }
  })
  it.each([
    { unit_amount: 4501 },
    { currency: "usd" },
    { product: "prod_WrongProduct000" },
    { livemode: true },
    { active: false },
    { tax_behavior: "exclusive" },
    { custom_unit_amount: { minimum: 1 } },
    { transform_quantity: { divide_by: 10, round: "up" } },
  ])(
    "rejects provider price drift before creating an intent: %j",
    async (price) => {
      const f = fixture({ price })

      try {
        await expect(
          f.service.createCheckout("tenant-a", f.input()),
        ).rejects.toThrow()
        expect(
          f.service.database.sql
            .prepare("SELECT COUNT(*) AS n FROM billing_intents")
            .get(),
        ).toMatchObject({ n: 0 })
        expect(f.request.mock.calls.some(([, i]) => i?.method === "POST")).toBe(
          false,
        )
      } finally {
        f.service.close()
      }
    },
  )
  it("grants once from canonical data despite duplicate events; stores no customer/card data", async () => {
    const f = fixture()

    try {
      const c = await f.service.createCheckout("tenant-a", f.input())
      f.paid(c.transactionId)
      const e = f.event("checkout.session.completed", c.transactionId)
      f.deliver(e)
      f.deliver(e)
      f.deliver(
        f.event("checkout.session.async_payment_succeeded", c.transactionId),
      )
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
      expect(
        f.service.database.sql
          .prepare(
            "SELECT amount_minor,currency,provider FROM billing_financial_facts",
          )
          .all(),
      ).toEqual([{ amount_minor: 5000, currency: "GBP", provider: "stripe" }])
      expect(
        f.service.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get(),
      ).toMatchObject({ n: 1 })
      expect(
        JSON.stringify(
          f.service.database.sql
            .prepare("SELECT payload FROM billing_stripe_events")
            .all(),
        ),
      ).not.toMatch(/must-not-be-persisted|never-store-this/u)
      expect(
        await f.service.stripe!.status("tenant-a", c.transactionId),
      ).toMatchObject({ completed: true })
    } finally {
      f.service.close()
    }
  })
  it.each([
    "amount",
    "currency",
    "product",
    "quantity",
    "discount",
    "binding",
    "mode",
    "tax",
  ])("quarantines canonical %s mismatch without fulfilment", async (field) => {
    const f = fixture()

    try {
      const c = await f.service.createCheckout("tenant-a", f.input()),
        s = f.paid(c.transactionId)

      if (field === "amount") {
        s.amount_total = 4499
      }

      if (field === "currency") {
        s.currency = "usd"
      }

      if (field === "product") {
        s.line_items.data[0].price.product = "prod_WrongProduct000"
      }

      if (field === "quantity") {
        s.line_items.data[0].quantity = 2
      }

      if (field === "discount") {
        s.total_details.amount_discount = 1
      }

      if (field === "binding") {
        s.metadata.tadazz_intent_id = "wrong-owner"
      }

      if (field === "mode") {
        s.livemode = true
      }

      if (field === "tax") {
        s.automatic_tax.status = "requires_location_inputs"
      }

      f.deliver(f.event("checkout.session.completed", c.transactionId))
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      expect(
        f.service.database.sql
          .prepare("SELECT processed FROM billing_stripe_events")
          .get(),
      ).toMatchObject({ processed: -1 })
    } finally {
      f.service.close()
    }
  })
  it.each([
    { currency: "usd" },
    { amount: 4501 },
    { amount_received: 4499 },
    { status: "processing" },
    { metadata: { tadazz_intent_id: "other-intent" } },
  ])(
    "requires an actually settled exact GBP PaymentIntent: %j",
    async (payment) => {
      const f = fixture({ payment })

      try {
        const c = await f.service.createCheckout("tenant-a", f.input())
        f.paid(c.transactionId)
        f.deliver(f.event("checkout.session.completed", c.transactionId))
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      } finally {
        f.service.close()
      }
    },
  )
  it("rejects stale/future/altered signatures and cross-mode events", () => {
    const f = fixture(),
      raw = JSON.stringify(
        f.event("checkout.session.completed", "cs_test_ExampleSession0001"),
      ),
      now = Date.now(),
      t = Math.floor(now / 1000)

    try {
      const signature = (stamp: number) =>
        `t=${stamp},v1=${createHmac("sha256", stripe.webhookSecret).update(`${stamp}.${raw}`).digest("hex")}`
      expect(() =>
        f.service.stripe!.receive(raw, signature(t - 301), now),
      ).toThrow("invalidEvent")
      expect(() =>
        f.service.stripe!.receive(raw, signature(t + 301), now),
      ).toThrow("invalidEvent")
      expect(() =>
        f.service.stripe!.receive(`${raw} `, signature(t), now),
      ).toThrow("invalidEvent")
      expect(() =>
        f.service.stripe!.receive(raw, `t=${t},${signature(t)}`, now),
      ).toThrow("invalidEvent")
      expect(() =>
        f.deliver({ ...(JSON.parse(raw) as Json), livemode: true }),
      ).toThrow("invalidEvent")
      expect(() =>
        f.service.stripe!.receive(
          raw,
          `t=${t},v1=${"0".repeat(64)},${signature(t).split(",")[1]}`,
          now,
        ),
      ).not.toThrow()
    } finally {
      f.service.close()
    }
  })
  it("handles expired and failed checkouts without granting a licence", async () => {
    const f = fixture()

    try {
      const a = await f.service.createCheckout("tenant-a", f.input()),
        b = await f.service.createCheckout("tenant-a", f.input(1))
      f.sessions.get(a.transactionId)!.status = "expired"
      f.deliver(f.event("checkout.session.expired", a.transactionId))
      f.deliver(
        f.event(
          "payment_intent.payment_failed",
          f.sessions.get(b.transactionId)!.payment_intent,
        ),
      )
      await f.service.stripe!.drain()
      expect(
        await f.service.stripe!.status("tenant-a", a.transactionId),
      ).toMatchObject({ status: "cancelled", completed: false })
      expect(
        f.service.database.sql
          .prepare(
            "SELECT state FROM billing_stripe_sessions WHERE session_id=?",
          )
          .get(b.transactionId),
      ).toMatchObject({ state: "failed" })
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      expect(
        f.service.database.sql
          .prepare(
            "SELECT state,provider FROM billing_checkout_outcomes ORDER BY state",
          )
          .all(),
      ).toEqual([
        { state: "cancelled", provider: "stripe" },
        { state: "failed", provider: "stripe" },
      ])
      expect(
        f.service.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_financial_facts")
          .get(),
      ).toMatchObject({ n: 0 })
    } finally {
      f.service.close()
    }
  })
  it("recovers a legacy undocumented create response via webhook without replaying its POST", async () => {
    const f = fixture({ failPost: true }),
      req = f.input()

    try {
      await expect(f.service.createCheckout("tenant-a", req)).rejects.toThrow(
        "providerUnavailable",
      )
      // Simulate a pre-recovery deployment: the original provider request is unknown.
      f.service.database.sql.exec("DELETE FROM billing_checkout_requests")
      await expect(f.service.createCheckout("tenant-a", req)).rejects.toThrow(
        "checkoutPending",
      )
      const [id] = f.sessions.keys()
      f.paid(id)
      f.deliver(f.event("checkout.session.completed", id))
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
      expect(
        f.request.mock.calls.filter(([, i]) => i?.method === "POST"),
      ).toHaveLength(1)
    } finally {
      f.service.close()
    }
  })
  it("retains partial refunds, revokes full refunds and processes an early refund after fulfilment", async () => {
    const f = fixture()

    try {
      const c = await f.service.createCheckout("tenant-a", f.input())
      f.paid(c.transactionId)
      f.setRefund(1000)
      f.deliver(f.event("charge.refunded", "ch_ExampleStripeCharge0001"))
      f.deliver(f.event("checkout.session.completed", c.transactionId))
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
      f.setRefund(5000)
      const refund = f.event("charge.refunded", "ch_ExampleStripeCharge0001")
      f.deliver(refund)
      f.deliver(refund)
      await f.service.stripe!.drain()
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      expect(
        f.service.database.sql
          .prepare(
            "SELECT amount_minor,cumulative_minor FROM billing_financial_refunds ORDER BY id",
          )
          .all(),
      ).toEqual([
        { amount_minor: 1000, cumulative_minor: 1000 },
        { amount_minor: 4000, cumulative_minor: 5000 },
      ])
      expect(
        f.service.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get(),
      ).toMatchObject({ n: 1 })
    } finally {
      f.service.close()
    }
  })
  it("preserves pending order product bindings when new routing is disabled or catalog changes", async () => {
    const f = fixture(),
      req = f.input()

    try {
      const c = await f.service.createCheckout("tenant-a", req)
      f.cfg.stripe!.enabled = false
      f.cfg.stripe!.products = {}
      f.cfg.stripe!.catalog = []
      f.paid(c.transactionId)
      expect(await f.service.createCheckout("tenant-a", req)).toMatchObject({
        completed: true,
      })
      expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
    } finally {
      f.service.close()
    }
  })
  it.each(["won", "warning_closed"])(
    "restores a resolved dispute (%s), while retaining full refund revocation",
    async (status) => {
      const f = fixture()

      try {
        const checkout = await f.service.createCheckout("tenant-a", f.input())
        f.paid(checkout.transactionId)
        await f.service.stripe!.status("tenant-a", checkout.transactionId)
        f.deliver(
          f.event("charge.dispute.created", "dp_ExampleStripeDispute0001"),
        )
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
        f.setDispute(status)
        f.deliver(
          f.event("charge.dispute.closed", "dp_ExampleStripeDispute0001"),
        )
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(1)
        f.setRefund(5000)
        f.deliver(f.event("charge.refunded", "ch_ExampleStripeCharge0001"))
        await f.service.stripe!.drain()
        f.deliver(
          f.event("charge.dispute.closed", "dp_ExampleStripeDispute0001"),
        )
        await f.service.stripe!.drain()
        expect(f.service.snapshot("tenant-a").grants).toHaveLength(0)
      } finally {
        f.service.close()
      }
    },
  )
  it("requires live approval/readiness, hides gated GBP and isolates sandbox from live production", () => {
    expect(stripeCheckoutConfigured(stripe)).toBe(true)
    const live = {
      ...stripe,
      environment: "live" as const,
      apiKey: "sk_live_synthetic",
    }
    expect(stripeCheckoutConfigured(live)).toBe(false)
    expect(
      stripeCheckoutConfigured({
        ...live,
        merchantApproved: true,
        readinessVerified: true,
      }),
    ).toBe(true)
    expect(
      stripeCheckoutConfigured({
        ...stripe,
        catalog: [
          {
            ...plans[0],
            prices: [{ ...plans[0].prices[0], amountMinor: 4499 }],
          },
        ],
      }),
    ).toBe(false)
    expect(
      compatibleStripeConfig({ ...config, environment: "live" }),
    ).toBeUndefined()
    const publicCatalog = publicBillingCatalog({
      ...config,
      environment: "live",
      apiKey: "creem_synthetic",
      stripe: { ...live, enabled: false },
    })
    expect(publicCatalog.currencies).toEqual(["USD"])
    expect(JSON.stringify(publicCatalog)).not.toContain("price_Tadazz")
  })
  it("persists one licence across database restart", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tadazz-stripe-")),
      path = join(directory, "billing.sqlite")
    const f = fixture({ path })

    try {
      const c = await f.service.createCheckout("tenant-a", f.input())
      f.paid(c.transactionId)
      f.deliver(f.event("checkout.session.completed", c.transactionId))
      await f.service.stripe!.drain()
      f.service.close()
      const restarted = new BillingService(config, path, f.request)

      try {
        expect(restarted.snapshot("tenant-a").grants).toHaveLength(1)
        await restarted.stripe!.drain()
        expect(
          restarted.database.sql
            .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
            .get(),
        ).toMatchObject({ n: 1 })
      } finally {
        restarted.close()
      }
    } finally {
      try {
        f.service.close()
      } catch {
        /* Service was already closed before testing restart. */
      }

      rmSync(directory, { recursive: true, force: true })
    }
  })
  it.each([
    "http://checkout.stripe.com/c/pay/x",
    "https://checkout.stripe.com.evil.invalid/c/pay/x",
    "https://evil@checkout.stripe.com/c/pay/x",
    "https://checkout.stripe.com:444/c/pay/x",
    "https://checkout.stripe.com/wrong",
  ])("rejects an unsafe hosted checkout URL: %s", (url) => {
    expect(() => stripeCheckoutUrl(url)).toThrow()
  })
})

describe("Stable paid event licence upgrades", () => {
  const upgrade: BillingPlan = {
    ...plans[1],
    id: "upgrade-20-50",
    kind: "upgrade",
    prices: [
      {
        currency: "GBP",
        priceId: "price_Upgrade2050Example",
        amountMinor: 2000,
      },
    ],
  }
  const upgradeConfig = {
    ...config,
    stripe: {
      ...stripe,
      catalog: [...plans, upgrade],
      products: {
        ...stripe.products,
        [upgrade.prices[0].priceId]: "prod_Upgrade2050Example",
      },
    },
  }
  it("charges only the verified difference, locks pending purchases and grants access after confirmed payment", async () => {
    const f = fixture({ config: upgradeConfig })
    const tenant = "tenant-a"

    try {
      const original = await f.service.createCheckout(tenant, {
        ...f.input(),
        quizId: "quiz",
      })
      f.paid(original.transactionId)
      await f.service.stripe!.status(tenant, original.transactionId)
      const [licence] = f.service.snapshot(tenant).eventLicences!
      const request = {
        requestId: randomUUID(),
        planId: upgrade.id,
        currency: "GBP" as const,
        grantId: licence.id,
      }
      expect(f.service.snapshot(tenant).licenceUpgradeOffers).toEqual([
        {
          grantId: licence.id,
          planId: upgrade.id,
          currency: "GBP",
          participants: 50,
          amountMinor: 2000,
        },
      ])
      await expect(
        f.service.createCheckout("tenant-b", request),
      ).rejects.toThrow("invalidRequest")
      await expect(
        f.service.createCheckout(tenant, { ...request, grantId: undefined }),
      ).rejects.toThrow("invalidRequest")
      f.service.entitlements.reserve(tenant, "live", Date.now(), "quiz")
      f.service.entitlements.start(tenant, "live")
      const pending = await f.service.createCheckout(tenant, request)
      expect(f.sessions.get(pending.transactionId)?.amount_total).toBe(2000)
      expect(f.service.snapshot(tenant).eventLicences![0].participants).toBe(20)
      expect(
        f.service.snapshot(tenant).licenceUpgradeOffers?.[0].pendingRequestId,
      ).toBe(request.requestId)
      await expect(
        f.service.createCheckout(tenant, {
          ...request,
          requestId: randomUUID(),
        }),
      ).rejects.toThrow("invalidRequest")
      expect(
        (await f.service.createCheckout(tenant, request)).transactionId,
      ).toBe(pending.transactionId)
      f.paid(pending.transactionId)
      await f.service.stripe!.status(tenant, pending.transactionId)
      const event = f.event("checkout.session.completed", pending.transactionId)
      f.deliver(event)
      f.deliver(event)
      await f.service.stripe!.drain()
      const snapshot = f.service.snapshot(tenant)
      expect(snapshot.eventLicences).toEqual([{ ...licence, participants: 50 }])
      expect(snapshot.grants).toHaveLength(1)
      expect(snapshot.games).toContainEqual(
        expect.objectContaining({
          gameId: "live",
          participantLimit: 50,
          started: true,
        }),
      )
      expect(snapshot.licenceUpgradeOffers).toEqual([])
      expect(
        f.service.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
          .get()?.n,
      ).toBe(2)
      f.service.entitlements.reserve(tenant, "next", Date.now(), "quiz")
      expect(f.service.entitlements.usage(tenant)).toContainEqual(
        expect.objectContaining({ gameId: "next", participantLimit: 50 }),
      )
    } finally {
      f.service.close()
    }
  })
  it("does not grant an expired checkout, and permits a fresh attempt only after provider expiry", async () => {
    const f = fixture({ config: upgradeConfig })
    const tenant = "tenant-a"

    try {
      const original = await f.service.createCheckout(tenant, f.input())
      f.paid(original.transactionId)
      await f.service.stripe!.status(tenant, original.transactionId)
      const [licence] = f.service.snapshot(tenant).eventLicences!
      const request = {
        requestId: randomUUID(),
        planId: upgrade.id,
        currency: "GBP" as const,
        grantId: licence.id,
      }
      const pending = await f.service.createCheckout(tenant, request)
      f.sessions.get(pending.transactionId)!.status = "expired"
      expect(
        await f.service.stripe!.status(tenant, pending.transactionId),
      ).toMatchObject({ status: "cancelled", completed: false })
      expect(f.service.snapshot(tenant).eventLicences![0]).toEqual(licence)
      expect(
        f.service.snapshot(tenant).licenceUpgradeOffers?.[0].pendingRequestId,
      ).toBeUndefined()
      const next = await f.service.createCheckout(tenant, {
        ...request,
        requestId: randomUUID(),
      })
      expect(next.transactionId).not.toBe(pending.transactionId)
    } finally {
      f.service.close()
    }
  })
})
