import { z } from "zod"
import { BillingError } from "../errors"
import type { StripeBillingConfig } from "./config"

export const stripeSessionId = /^cs_(?:test|live)_[A-Za-z0-9]{8,200}$/u

const id = z.string().max(240)
const price = z.object({
  id,
  active: z.boolean(),
  livemode: z.boolean(),
  currency: z.string(),
  unit_amount: z.number().int().nonnegative(),
  type: z.literal("one_time"),
  product: id,
  tax_behavior: z.literal("inclusive"),
  recurring: z.null(),
  custom_unit_amount: z.null(),
  transform_quantity: z.null().optional(),
})

export const stripePriceSchema = price

export const stripeSessionSchema = z.object({
  id: z.string().regex(stripeSessionId),
  livemode: z.boolean(),
  mode: z.literal("payment"),
  status: z.enum(["open", "complete", "expired"]),
  payment_status: z.enum(["paid", "unpaid", "no_payment_required"]),
  client_reference_id: id,
  metadata: z.object({ tadazz_intent_id: id }),
  currency: z.literal("gbp"),
  amount_subtotal: z.number().int(),
  amount_total: z.number().int(),
  url: z.string().nullish(),
  payment_intent: z.union([id, z.object({ id })]).nullish(),
  total_details: z.object({
    amount_discount: z.number().int(),
    amount_shipping: z.number().int(),
    amount_tax: z.number().int(),
  }),
  line_items: z.object({
    has_more: z.literal(false),
    data: z.array(z.object({ quantity: z.literal(1), price })).length(1),
  }),
  automatic_tax: z.object({
    enabled: z.boolean(),
    status: z.string().nullable(),
  }),
  adaptive_pricing: z.object({ enabled: z.literal(false) }),
})

export type StripeSession = z.infer<typeof stripeSessionSchema>

export function stripeCheckoutUrl(value: string, sessionId?: string): string {
  const url = new URL(value)

  if (
    url.protocol !== "https:" ||
    url.hostname !== "checkout.stripe.com" ||
    url.port ||
    url.username ||
    url.password ||
    !/^\/[cg]\/pay\/cs_(?:test|live)_[A-Za-z0-9]{8,200}$/u.test(url.pathname) ||
    (sessionId !== undefined && !url.pathname.endsWith(`/${sessionId}`))
  ) {
    throw new BillingError("providerUnavailable", 502)
  }

  return url.href
}

function append(form: URLSearchParams, key: string, value: unknown) {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      append(form, `${key}[${i}]`, item)
    }
  } else if (value !== null && typeof value === "object") {
    for (const [name, item] of Object.entries(value)) {
      append(form, `${key}[${name}]`, item)
    }
  } else if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    form.append(key, String(value))
  } else if (value !== undefined) {
    throw new BillingError("invalidRequest", 400)
  }
}

export class StripeBillingClient {
  readonly config: StripeBillingConfig
  private readonly request: typeof fetch

  constructor(config: StripeBillingConfig, request: typeof fetch = fetch) {
    this.config = config
    this.request = request
  }
  async call(
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const form = new URLSearchParams()

    if (body) {
      for (const [key, value] of Object.entries(body)) {
        append(form, key, value)
      }
    }

    try {
      const response = await this.request(`https://api.stripe.com/v1${path}`, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Stripe-Version": "2026-11-18.endive",
          ...(body
            ? { "Content-Type": "application/x-www-form-urlencoded" }
            : {}),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        ...(body ? { body: form.toString() } : {}),
      })

      if (!response.ok) {
        throw new Error("Stripe request rejected")
      }

      return await response.json()
    } catch {
      throw new BillingError("providerUnavailable", 502)
    }
  }
  async session(value: string) {
    if (!stripeSessionId.test(value)) {
      throw new BillingError("invalidRequest", 400)
    }

    return stripeSessionSchema.parse(
      await this.call(
        `/checkout/sessions/${encodeURIComponent(value)}?expand[]=line_items`,
      ),
    )
  }
}
