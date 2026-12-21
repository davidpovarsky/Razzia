import { randomUUID } from "node:crypto"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { vi } from "vitest"

export type RecoveryProvider = "stripe" | "creem"

export type FailurePoint = "before-create" | "after-create"

interface RecordEntry {
  provider: RecoveryProvider
  intentId: string
  checkoutId: string
  paymentId: string
  body: string
  paid: boolean
  original: unknown
}

const stripePrice = {
  id: "price_TqlRecovery0001",
  active: true,
  livemode: false,
  currency: "gbp",
  unit_amount: 5000,
  type: "one_time",
  product: "prod_TqlRecovery0001",
  tax_behavior: "inclusive",
  recurring: null,
  custom_unit_amount: null,
  transform_quantity: null,
}
const creemProduct = {
  id: "prod_TqlCreemRecovery0001",
  mode: "test",
  price: 6013,
  currency: "USD",
  billing_type: "onetime",
  status: "active",
}

export const recoverySecrets = {
  stripe: "whsec_TqlSyntheticRecoverySecret0001",
  creem: "tql-synthetic-creem-recovery-webhook-secret",
}

const basePlan = {
  id: "single-20",
  version: 1,
  kind: "single",
  participants: 20,
  games: 1,
  phoneMinutes: 0,
}

export function configureRecoveryBilling() {
  const directory = process.env.CONFIG_PATH

  if (!directory) {
    throw new Error("An isolated test configuration directory is required")
  }

  const primaryPath = join(directory, "tql-creem-catalog.json")
  const stripePath = join(directory, "tql-stripe-catalog.json")
  writeFileSync(
    primaryPath,
    JSON.stringify([
      {
        ...basePlan,
        prices: [
          { currency: "USD", priceId: creemProduct.id, amountMinor: 6013 },
        ],
      },
    ]),
  )
  writeFileSync(
    stripePath,
    JSON.stringify({
      plans: [
        {
          ...basePlan,
          prices: [
            { currency: "GBP", priceId: stripePrice.id, amountMinor: 5000 },
          ],
        },
      ],
      products: { [stripePrice.id]: stripePrice.product },
    }),
  )
  for (const [key, value] of Object.entries({
    TADAZZ_BILLING_PROVIDER: "creem",
    CREEM_ENVIRONMENT: "sandbox",
    CREEM_API_KEY: "creem_test_syntheticRecovery",
    CREEM_WEBHOOK_SECRET: recoverySecrets.creem,
    TADAZZ_BILLING_CATALOG_PATH: primaryPath,
    TADAZZ_STRIPE_ENABLED: "true",
    STRIPE_ENVIRONMENT: "sandbox",
    STRIPE_SECRET_KEY: "sk_test_syntheticRecovery",
    STRIPE_WEBHOOK_SECRET: recoverySecrets.stripe,
    STRIPE_ACCOUNT_ID: "acct_TqlRecovery0001",
    STRIPE_BILLING_CATALOG_PATH: stripePath,
    STRIPE_AUTOMATIC_TAX: "false",
  })) {
    vi.stubEnv(key, value)
  }
}

export class SyntheticCheckoutProvider {
  readonly entries: RecordEntry[] = []
  readonly posts: Array<{
    provider: RecoveryProvider
    key: string
    body: string
  }> = []
  private readonly failures = new Map<RecoveryProvider, FailurePoint>()
  private readonly responses = new Map<RecoveryProvider, unknown>()
  creemProductPrice = 6013
  respondNextCreate(provider: RecoveryProvider, response: unknown) {
    this.responses.set(provider, response)
  }
  constructor(private readonly localFetch: typeof fetch) {}
  failNext(provider: RecoveryProvider, point: FailurePoint) {
    this.failures.set(provider, point)
  }
  private static stripe(entry: RecordEntry) {
    return {
      id: entry.checkoutId,
      livemode: false,
      mode: "payment",
      status: entry.paid ? "complete" : "open",
      payment_status: entry.paid ? "paid" : "unpaid",
      client_reference_id: entry.intentId,
      metadata: { tadazz_intent_id: entry.intentId },
      currency: "gbp",
      amount_subtotal: 5000,
      amount_total: 5000,
      url: ["https://checkout.stripe.com/c/pay", entry.checkoutId].join("/"),
      payment_intent: entry.paymentId,
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
      line_items: {
        has_more: false,
        data: [{ quantity: 1, price: stripePrice }],
      },
      automatic_tax: { enabled: false, status: null },
      adaptive_pricing: { enabled: false },
    }
  }
  static creem(entry: RecordEntry) {
    return {
      id: entry.checkoutId,
      mode: "test",
      status: entry.paid ? "completed" : "pending",
      product: creemProduct.id,
      units: 1,
      request_id: entry.intentId,
      metadata: { tadazz_intent_id: entry.intentId },
      checkout_url: [
        "https://www.creem.io/test/payment",
        entry.checkoutId,
      ].join("/"),
      ...(entry.paid
        ? {
            order: {
              id: entry.paymentId,
              mode: "test",
              product: creemProduct.id,
              amount: 6013,
              currency: "USD",
              status: "paid",
              amount_due: 6013,
              amount_paid: 6013,
              discount_amount: 0,
            },
          }
        : {}),
    }
  }
  latest(provider: RecoveryProvider) {
    const entry = this.entries
      .filter((item) => item.provider === provider)
      .at(-1)

    if (!entry) {
      throw new Error("The synthetic provider has no checkout")
    }

    return entry
  }
  private create(
    provider: RecoveryProvider,
    body: string,
    identity: { key: string; intentId: string },
  ) {
    const { key, intentId } = identity
    this.posts.push({ provider, key, body })
    const failure = this.failures.get(provider)
    this.failures.delete(provider)

    if (failure === "before-create") {
      throw new Error("Synthetic timeout before provider accepted request")
    }

    let entry = this.entries.find(
      (item) => item.provider === provider && item.intentId === intentId,
    )

    if (entry && entry.body !== body) {
      throw new Error(
        "Idempotent recovery changed original provider parameters",
      )
    }

    if (!entry) {
      const suffix = randomUUID().replaceAll("-", "")
      entry = {
        provider,
        intentId,
        body,
        paid: false,
        original: null,
        checkoutId: [
          provider === "stripe" ? "cs_test_Tql" : "ch_Tql",
          suffix,
        ].join(""),
        paymentId: [provider === "stripe" ? "pi_Tql" : "ord_Tql", suffix].join(
          "",
        ),
      }
      entry.original =
        provider === "stripe"
          ? SyntheticCheckoutProvider.stripe(entry)
          : SyntheticCheckoutProvider.creem(entry)
      this.entries.push(entry)
    }

    if (failure === "after-create") {
      throw new Error("Synthetic loss of successful creation response")
    }

    const response = this.responses.get(provider) ?? entry.original
    this.responses.delete(provider)

    return Response.json(response)
  }
  request: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())

    if (url.hostname === "127.0.0.1") {
      return this.localFetch(input, init)
    }

    const providers: Record<string, RecoveryProvider | undefined> = {
      "api.stripe.com": "stripe",
      "test-api.creem.io": "creem",
    }
    const provider = providers[url.hostname]

    if (!provider) {
      throw new Error(
        "External network is prohibited by this synthetic fixture",
      )
    }

    const body = typeof init?.body === "string" ? init.body : ""

    if (provider === "stripe") {
      if (url.pathname === "/v1/account") {
        return Response.json({
          id: "acct_TqlRecovery0001",
          country: "GB",
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
        })
      }

      if (url.pathname.startsWith("/v1/prices/")) {
        return Response.json(stripePrice)
      }

      if (url.pathname.startsWith("/v1/products/")) {
        return Response.json({
          id: stripePrice.product,
          active: true,
          livemode: false,
        })
      }

      if (url.pathname === "/v1/checkout/sessions" && init?.method === "POST") {
        const form = new URLSearchParams(body)
        const intentId = form.get("client_reference_id") ?? ""
        const key = new Headers(init.headers).get("Idempotency-Key") ?? ""

        if (key !== ["tadazz-stripe", intentId].join("-")) {
          throw new Error("Missing stable Stripe idempotency key")
        }

        return this.create(provider, body, { key, intentId })
      }

      const entry = this.entries.find(
        (item) =>
          item.provider === provider &&
          (url.pathname.endsWith(item.checkoutId) ||
            url.pathname.endsWith(item.paymentId)),
      )

      if (!entry) {
        throw new Error("Unknown synthetic Stripe object")
      }

      if (url.pathname.startsWith("/v1/payment_intents/")) {
        return Response.json({
          id: entry.paymentId,
          livemode: false,
          currency: "gbp",
          status: entry.paid ? "succeeded" : "processing",
          metadata: { tadazz_intent_id: entry.intentId },
          amount: 5000,
          amount_received: entry.paid ? 5000 : 0,
        })
      }

      return Response.json(SyntheticCheckoutProvider.stripe(entry))
    }

    if (url.pathname === "/v1/products") {
      return Response.json({ ...creemProduct, price: this.creemProductPrice })
    }

    if (url.pathname === "/v1/checkouts" && init?.method === "POST") {
      const parsed = JSON.parse(body) as { request_id: string }

      return this.create(provider, body, {
        key: parsed.request_id,
        intentId: parsed.request_id,
      })
    }

    const entry = this.entries.find(
      (item) =>
        item.provider === provider &&
        item.checkoutId === url.searchParams.get("checkout_id"),
    )

    if (!entry) {
      throw new Error("Unknown synthetic Creem checkout")
    }

    return Response.json(SyntheticCheckoutProvider.creem(entry))
  }
}
