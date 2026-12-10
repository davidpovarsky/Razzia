import { createHash } from "node:crypto"
import { z } from "zod"
import type { BillingConfig } from "./config"
import type { CheckoutRequest } from "./checkout"
import type { StripeBillingConfig } from "./stripe/config"
import type { StripeSession } from "./stripe/client"
import { PriceBarrier } from "./checkout-provider-price-barrier"

export { PriceBarrier }

export type Provider = "paddle" | "stripe" | "creem"

export type TestCurrency = "GBP" | "USD"

export const paddlePrice = `pri_${"a".repeat(26)}`

export const stripePrice = "price_ProviderBinding20"

export const stripeProduct = "prod_ProviderBinding20"

export const creemProduct = "prod_ProviderBindingUSD20"

export const stripeAccount = "acct_ProviderBinding20"

export function intentKey(
  provider: Provider,
  tenant: string,
  requestId: string,
) {
  const prefix = provider === "paddle" ? "" : `${provider}:`

  return createHash("sha256")
    .update(`${prefix}${tenant}:${requestId}`)
    .digest("hex")
}

export function testConfig(
  primary: "paddle" | "creem",
  currency: TestCurrency,
  withStripe = false,
): BillingConfig {
  if (primary === "creem" && currency !== "USD") {
    throw new Error("This fixture never invents a Creem GBP offer")
  }

  const basePlan = {
    id: "single-20",
    version: 1,
    kind: "single" as const,
    participants: 20,
    games: 1,
    phoneMinutes: 0,
  }
  const stripe: StripeBillingConfig = {
    enabled: true,
    environment: "sandbox",
    // Deliberately short, non-issued value for the offline SyntheticProvider.
    apiKey: "sk_test_x",
    webhookSecret: "whsec_syntheticProviderBindingSecret",
    accountId: stripeAccount,
    merchantApproved: false,
    readinessVerified: false,
    catalog: [
      {
        ...basePlan,
        prices: [{ currency: "GBP", priceId: stripePrice, amountMinor: 5000 }],
      },
    ],
    products: { [stripePrice]: stripeProduct },
  }

  return {
    enabled: true,
    provider: primary,
    environment: "sandbox",
    apiKey:
      primary === "creem"
        ? "creem_test_syntheticProviderBinding"
        : "synthetic-paddle-key",
    clientToken: `test_${"a".repeat(27)}`,
    webhookSecret: "synthetic-provider-binding-webhook-secret",
    graceMs: 72 * 3_600_000,
    catalog: [
      {
        ...basePlan,
        prices: [
          {
            currency,
            priceId: primary === "creem" ? creemProduct : paddlePrice,
            amountMinor: currency === "GBP" ? 5000 : 6013,
          },
        ],
      },
    ],
    ...(withStripe ? { stripe } : {}),
  }
}

export async function within<T>(
  promise: Promise<T>,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  const timeout = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Bounded fixture wait expired: ${label}`))
    }, 2000)
  })

  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

interface RequestObservation {
  provider: Provider
  method: string
  path: string
}

function stripePriceObject() {
  return {
    id: stripePrice,
    active: true,
    livemode: false,
    currency: "gbp",
    unit_amount: 5000,
    type: "one_time" as const,
    product: stripeProduct,
    tax_behavior: "inclusive" as const,
    recurring: null,
    custom_unit_amount: null,
    transform_quantity: null,
  }
}

export class SyntheticProvider {
  readonly requests: RequestObservation[] = []
  readonly posts: Array<{
    provider: Provider
    intentId: string
    transactionId: string
  }> = []
  readonly unexpected: string[] = []
  readonly barriers = new Map<Provider, PriceBarrier>()
  readonly stripeSessions = new Map<string, StripeSession>()
  readonly creemSessions = new Map<
    string,
    {
      id: string
      mode: "test"
      status: "pending"
      request_id: string
      units: number
      product: string
      metadata: { tadazz_intent_id: string }
      checkout_url: string
    }
  >()
  loseNextPaddlePostResponse = false
  private counter = 0

  constructor(readonly currency: TestCurrency) {}

  private number() {
    this.counter += 1

    return String(this.counter).padStart(26, "0")
  }

  readonly stripePriceObject = stripePriceObject

  seedStripeSession(intentId: string): StripeSession {
    const id = `cs_test_ProviderBinding${this.number()}`
    const session: StripeSession = {
      id,
      livemode: false,
      mode: "payment",
      status: "open",
      payment_status: "unpaid",
      client_reference_id: intentId,
      metadata: { tadazz_intent_id: intentId },
      currency: "gbp",
      amount_subtotal: 5000,
      amount_total: 5000,
      url: `https://checkout.stripe.com/c/pay/${id}`,
      payment_intent: null,
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
      line_items: {
        has_more: false,
        data: [{ quantity: 1, price: this.stripePriceObject() }],
      },
      automatic_tax: { enabled: true, status: null },
      adaptive_pricing: { enabled: false },
    }
    this.stripeSessions.set(id, session)

    return session
  }

  readonly request: typeof fetch = async (requestInput, init) => {
    const url = new URL(
      requestInput instanceof Request ? requestInput.url : String(requestInput),
    )
    const method = init?.method ?? "GET"
    const hosts: Partial<Record<string, Provider>> = {
      "sandbox-api.paddle.com": "paddle",
      "api.stripe.com": "stripe",
      "test-api.creem.io": "creem",
    }
    const provider = hosts[url.hostname]

    if (
      !provider ||
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password
    ) {
      this.unexpected.push("prohibited synthetic origin")
      throw new Error("Synthetic provider has no network fallback")
    }

    this.requests.push({ provider, method, path: url.pathname })

    if (
      provider === "paddle" &&
      method === "GET" &&
      url.pathname === `/prices/${paddlePrice}`
    ) {
      await this.barriers.get("paddle")?.wait()

      return Response.json({
        data: {
          status: "active",
          unit_price: {
            currency_code: this.currency,
            amount: this.currency === "GBP" ? "5000" : "6013",
          },
          billing_cycle: null,
        },
      })
    }

    if (
      provider === "paddle" &&
      method === "POST" &&
      url.pathname === "/transactions"
    ) {
      const body = z
        .object({
          items: z
            .array(
              z.object({
                price_id: z.literal(paddlePrice),
                quantity: z.literal(1),
              }),
            )
            .length(1),
          custom_data: z.object({ tadazz_intent_id: z.string() }),
        })
        .parse(JSON.parse(z.string().parse(init?.body)))
      const transactionId = `txn_${this.number()}`
      this.posts.push({
        provider,
        intentId: body.custom_data.tadazz_intent_id,
        transactionId,
      })

      if (this.loseNextPaddlePostResponse) {
        this.loseNextPaddlePostResponse = false
        throw new Error(
          "Synthetic response lost after Paddle created transaction",
        )
      }

      return Response.json({
        data: { id: transactionId, checkout: { url: null } },
      })
    }

    if (
      provider === "stripe" &&
      method === "GET" &&
      url.pathname === "/v1/account"
    ) {
      return Response.json({
        id: stripeAccount,
        country: "GB",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      })
    }

    if (
      provider === "stripe" &&
      method === "GET" &&
      url.pathname === `/v1/prices/${stripePrice}`
    ) {
      await this.barriers.get("stripe")?.wait()

      return Response.json(this.stripePriceObject())
    }

    if (
      provider === "stripe" &&
      method === "GET" &&
      url.pathname === `/v1/products/${stripeProduct}`
    ) {
      return Response.json({ id: stripeProduct, active: true, livemode: false })
    }

    if (
      provider === "stripe" &&
      method === "POST" &&
      url.pathname === "/v1/checkout/sessions"
    ) {
      const body = new URLSearchParams(z.string().parse(init?.body))
      const intentId = z
        .string()
        .regex(/^[a-f0-9]{64}$/u)
        .parse(body.get("client_reference_id"))

      if (
        body.get("metadata[tadazz_intent_id]") !== intentId ||
        body.get("line_items[0][price]") !== stripePrice ||
        body.get("line_items[0][quantity]") !== "1"
      ) {
        throw new Error(
          "Synthetic Stripe request did not preserve server bindings",
        )
      }

      const session = this.seedStripeSession(intentId)
      this.posts.push({ provider, intentId, transactionId: session.id })

      return Response.json(session)
    }

    if (
      provider === "stripe" &&
      method === "GET" &&
      url.pathname.startsWith("/v1/checkout/sessions/")
    ) {
      const id = url.pathname.slice("/v1/checkout/sessions/".length)
      const session = this.stripeSessions.get(id)

      if (session) {
        return Response.json(session)
      }
    }

    if (
      provider === "creem" &&
      method === "GET" &&
      url.pathname === "/v1/products" &&
      url.searchParams.get("product_id") === creemProduct
    ) {
      await this.barriers.get("creem")?.wait()

      return Response.json({
        id: creemProduct,
        mode: "test",
        price: 6013,
        currency: "USD",
        billing_type: "onetime",
        status: "active",
      })
    }

    if (
      provider === "creem" &&
      method === "POST" &&
      url.pathname === "/v1/checkouts"
    ) {
      const body = z
        .object({
          product_id: z.literal(creemProduct),
          request_id: z.string().regex(/^[a-f0-9]{64}$/u),
          units: z.literal(1),
          metadata: z.object({ tadazz_intent_id: z.string() }),
        })
        .parse(JSON.parse(z.string().parse(init?.body)))

      if (body.request_id !== body.metadata.tadazz_intent_id) {
        throw new Error("Synthetic Creem request lost its original binding")
      }

      const id = `ch_ProviderBinding${this.number()}`
      const session = {
        id,
        mode: "test" as const,
        status: "pending" as const,
        request_id: body.request_id,
        units: 1,
        product: creemProduct,
        metadata: body.metadata,
        checkout_url: "https://www.creem.io/test/payment/provider-binding",
      }
      this.creemSessions.set(id, session)
      this.posts.push({
        provider,
        intentId: body.request_id,
        transactionId: id,
      })

      return Response.json(session)
    }

    if (
      provider === "creem" &&
      method === "GET" &&
      url.pathname === "/v1/checkouts"
    ) {
      const session = this.creemSessions.get(
        url.searchParams.get("checkout_id") ?? "",
      )

      if (session) {
        return Response.json(session)
      }
    }

    this.unexpected.push(`${provider}:${method}:${url.pathname}`)
    throw new Error("Unexpected synthetic provider request")
  }
}

export function input(
  currency: TestCurrency,
  requestId: string,
): CheckoutRequest {
  return {
    planId: "single-20",
    currency,
    requestId,
    quizId: "owned-saved-quiz",
  }
}
