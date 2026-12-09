import { readFileSync } from "node:fs"
import { z } from "zod"
import { billingCatalogSchema, type BillingPlan } from "../../../core/billing"
import { validLicenceUpgradePlan } from "../upgrade-plans"

export const approvedSterlingAmounts = new Map([
  [20, 5000],
  [50, 7000],
  [100, 10000],
  [250, 20000],
])

export interface StripeBillingConfig {
  enabled: boolean
  environment: "sandbox" | "live"
  apiKey: string
  webhookSecret: string
  accountId: string
  merchantApproved: boolean
  readinessVerified: boolean
  automaticTax?: boolean
  catalog: BillingPlan[]
  products: Record<string, string>
}

const catalogSchema = z.strictObject({
  plans: billingCatalogSchema,
  products: z.record(z.string(), z.string().regex(/^prod_[A-Za-z0-9]{8,80}$/u)),
})

export function readStripeBillingConfig(
  env: NodeJS.ProcessEnv,
): StripeBillingConfig | undefined {
  if (
    !env.TADAZZ_STRIPE_ENABLED &&
    !env.STRIPE_SECRET_KEY &&
    !env.STRIPE_WEBHOOK_SECRET &&
    !env.STRIPE_BILLING_CATALOG_PATH
  ) {
    return undefined
  }

  const parsed = z
    .enum(["sandbox", "live"])
    .parse(env.STRIPE_ENVIRONMENT ?? "sandbox")
  const catalog = env.STRIPE_BILLING_CATALOG_PATH
    ? catalogSchema.parse(
        JSON.parse(readFileSync(env.STRIPE_BILLING_CATALOG_PATH, "utf8")),
      )
    : { plans: [], products: {} }

  return {
    enabled: env.TADAZZ_STRIPE_ENABLED === "true",
    environment: parsed,
    apiKey: env.STRIPE_SECRET_KEY ?? "",
    webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
    accountId: env.STRIPE_ACCOUNT_ID ?? "",
    merchantApproved: env.TADAZZ_STRIPE_MERCHANT_APPROVED === "true",
    readinessVerified: env.TADAZZ_STRIPE_LIVE_READY === "true",
    automaticTax:
      z.enum(["true", "false"]).parse(env.STRIPE_AUTOMATIC_TAX ?? "true") ===
      "true",
    catalog: catalog.plans,
    products: catalog.products,
  }
}

export function stripeCheckoutConfigured(
  config: StripeBillingConfig | undefined,
): boolean {
  if (
    !config?.enabled ||
    !/^acct_[A-Za-z0-9]{8,80}$/u.test(config.accountId) ||
    !/^whsec_[A-Za-z0-9]{16,}$/u.test(config.webhookSecret)
  ) {
    return false
  }

  const live = config.environment === "live"
  const singles = config.catalog.filter((p) => p.kind !== "upgrade")

  if (
    !(
      live ? /^(?:sk|rk)_live_[A-Za-z0-9]+$/u : /^(?:sk|rk)_test_[A-Za-z0-9]+$/u
    ).test(config.apiKey)
  ) {
    return false
  }

  if (
    live &&
    (!config.merchantApproved ||
      !config.readinessVerified ||
      singles.length !== 4)
  ) {
    return false
  }

  return (
    singles.length > 0 &&
    new Set(singles.map((p) => p.participants)).size === singles.length &&
    config.catalog.every(
      (p) =>
        (p.kind === "upgrade"
          ? validLicenceUpgradePlan(p, singles)
          : p.id === `single-${p.participants}` &&
            p.kind === "single" &&
            p.games === 1 &&
            p.phoneMinutes === 0 &&
            p.prices[0].amountMinor ===
              approvedSterlingAmounts.get(p.participants)) &&
        p.prices.length === 1 &&
        p.prices[0].currency === "GBP" &&
        /^price_[A-Za-z0-9]{8,80}$/u.test(p.prices[0].priceId) &&
        /^prod_[A-Za-z0-9]{8,80}$/u.test(
          config.products[p.prices[0].priceId] ?? "",
        ),
    )
  )
}

/** Same limits are required when adding GBP to an existing plan. */
export function withStripePlans(
  primary: BillingPlan[],
  stripe: StripeBillingConfig | undefined,
): BillingPlan[] {
  if (!stripe || !stripeCheckoutConfigured(stripe)) {
    return primary
  }

  const result = primary.map((plan) => ({ ...plan, prices: [...plan.prices] }))
  for (const plan of stripe.catalog) {
    const existing = result.find((p) => p.id === plan.id)

    if (!existing) {
      result.push(plan)

      continue
    }

    if (
      ["version", "kind", "participants", "games", "phoneMinutes"].some(
        (key) =>
          existing[key as keyof BillingPlan] !== plan[key as keyof BillingPlan],
      )
    ) {
      throw new Error("Stripe plan limits differ from primary catalog")
    }

    existing.prices = [
      ...existing.prices.filter((p) => p.currency !== "GBP"),
      ...plan.prices,
    ]
  }

  return result
}
