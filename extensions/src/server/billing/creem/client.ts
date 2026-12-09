import { z } from "zod"
import type { BillingConfig } from "../config"
import { BillingError } from "../errors"

export const creemCheckoutId = /^ch_[A-Za-z0-9]{10,64}$/u

const productId = z.string().regex(/^prod_[A-Za-z0-9]{10,64}$/u)
const mode = z.enum(["prod", "test", "sandbox"])
const money = z.number().int().nonnegative().max(100_000_000)

export const creemProductSchema = z.object({
  id: productId,
  mode,
  price: money,
  currency: z.enum(["USD", "EUR"]),
  billing_type: z.string(),
  status: z.string(),
  pay_what_you_want: z.boolean().optional(),
})

export const creemCheckoutSchema = z.object({
  id: z.string().regex(creemCheckoutId),
  mode,
  status: z.string(),
  request_id: z.string().max(128).optional(),
  units: z.number().int(),
  product: z.union([productId, creemProductSchema]),
  metadata: z
    .object({
      tadazz_intent_id: z
        .string()
        .regex(/^[a-f0-9]{64}$/u)
        .optional(),
    })
    .optional(),
  checkout_url: z.string().max(2048).optional(),
  order: z
    .object({
      id: z.string().regex(/^ord_[A-Za-z0-9]{10,64}$/u),
      mode,
      product: productId,
      amount: money,
      currency: z.enum(["USD", "EUR"]),
      status: z.string(),
      amount_due: money,
      amount_paid: money.nullish(),
      discount_amount: money.nullish(),
    })
    .nullish(),
})

export type CreemCheckoutData = z.infer<typeof creemCheckoutSchema>

export function creemCheckoutUrl(value: string): string {
  const url = new URL(value)

  if (
    url.protocol !== "https:" ||
    !["creem.io", "www.creem.io", "checkout.creem.io"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !url.pathname.startsWith("/")
  ) {
    throw new BillingError("providerUnavailable", 502)
  }

  return url.href
}

export class CreemClient {
  private readonly config: BillingConfig
  private readonly request: typeof fetch

  constructor(config: BillingConfig, request: typeof fetch = fetch) {
    this.config = config
    this.request = request
  }
  validMode(value: string) {
    return this.config.environment === "live"
      ? value === "prod"
      : ["test", "sandbox"].includes(value)
  }
  async call(path: string, body?: unknown): Promise<unknown> {
    const origin =
      this.config.environment === "live"
        ? "https://api.creem.io/v1"
        : "https://test-api.creem.io/v1"

    try {
      const response = await this.request(`${origin}${path}`, {
        method: body === undefined ? "GET" : "POST",
        redirect: "error",
        headers: {
          "x-api-key": this.config.apiKey,
          "Content-Type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15000),
      })

      if (!response.ok) {
        throw new Error("Provider rejected request")
      }

      return await response.json()
    } catch {
      throw new BillingError("providerUnavailable", 502)
    }
  }
  async product(id: string) {
    return creemProductSchema.parse(
      await this.call(`/products?product_id=${encodeURIComponent(id)}`),
    )
  }
  async checkout(id: string) {
    if (!creemCheckoutId.test(id)) {
      throw new BillingError("invalidRequest", 400)
    }

    return creemCheckoutSchema.parse(
      await this.call(`/checkouts?checkout_id=${encodeURIComponent(id)}`),
    )
  }
}
