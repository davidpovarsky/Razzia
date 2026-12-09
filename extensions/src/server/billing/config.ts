import { readFileSync } from "node:fs"
import { billingCatalogSchema, type BillingPlan } from "../../core/billing"
import { BillingError } from "./errors"
import { validLicenceUpgradePlan } from "./upgrade-plans"
import {
  readStripeBillingConfig,
  stripeCheckoutConfigured,
  withStripePlans,
  type StripeBillingConfig,
} from "./stripe/config"

export interface BillingConfig {
  provider?: "paddle" | "creem"
  enabled: boolean
  publishPricing?: boolean
  environment: "sandbox" | "live"
  apiKey: string
  clientToken: string
  webhookSecret: string
  catalog: BillingPlan[]
  graceMs: number
  stripe?: StripeBillingConfig
}

export function readBillingConfig(env = process.env): BillingConfig {
  const enabled = env.TADAZZ_BILLING_ENABLED === "true"
  const provider = env.TADAZZ_BILLING_PROVIDER ?? "paddle"

  if (provider !== "paddle" && provider !== "creem") {
    throw new BillingError("configuration", 503)
  }

  const environment =
    (provider === "creem" ? env.CREEM_ENVIRONMENT : env.PADDLE_ENVIRONMENT) ??
    "sandbox"

  if (environment !== "sandbox" && environment !== "live") {
    throw new BillingError("configuration", 503)
  }

  if (enabled && env.TADAZZ_ACCOUNTS_ENABLED !== "true") {
    throw new BillingError("configuration", 503)
  }

  let catalog: BillingPlan[] = []

  const publishPricing = env.TADAZZ_PRICING_PUBLISHED === "true"

  if ((enabled || publishPricing) && env.TADAZZ_BILLING_CATALOG_PATH) {
    catalog = billingCatalogSchema.parse(
      JSON.parse(readFileSync(env.TADAZZ_BILLING_CATALOG_PATH, "utf8")),
    )
  }

  const graceHours = Number(env.TADAZZ_BILLING_GRACE_HOURS ?? 72)

  if (!Number.isFinite(graceHours) || graceHours < 0 || graceHours > 168) {
    throw new BillingError("configuration", 503)
  }

  const stripe = readStripeBillingConfig(env)

  return {
    provider,
    enabled,
    publishPricing,
    environment,
    catalog,
    graceMs: graceHours * 3_600_000,
    ...(stripe ? { stripe } : {}),
    apiKey:
      (provider === "creem" ? env.CREEM_API_KEY : env.PADDLE_API_KEY) ?? "",
    clientToken: env.PADDLE_CLIENT_TOKEN ?? "",
    webhookSecret:
      (provider === "creem"
        ? env.CREEM_WEBHOOK_SECRET
        : env.PADDLE_WEBHOOK_SECRET) ?? "",
  }
}

export function hasBillingClientToken(config: BillingConfig): boolean {
  const prefix = config.environment === "live" ? "live" : "test"

  return new RegExp(`^${prefix}_[a-zA-Z0-9]{27}$`, "u").test(config.clientToken)
}

/** Local readiness only; provider prices are still verified at checkout. */
export function isPrimaryBillingCheckoutConfigured(
  config: BillingConfig,
): boolean {
  if (config.provider === "creem") {
    return Boolean(
      config.enabled &&
      config.webhookSecret.trim() &&
      (config.environment === "live"
        ? /^creem_(?!test_)[A-Za-z0-9]+$/u
        : /^creem_test_[A-Za-z0-9]+$/u
      ).test(config.apiKey) &&
      config.catalog.length &&
      config.catalog.every(
        (plan) =>
          (plan.kind === "single" ||
            validLicenceUpgradePlan(plan, config.catalog)) &&
          plan.games === 1 &&
          plan.prices.every(
            (price) =>
              /^prod_[A-Za-z0-9]{10,64}$/u.test(price.priceId) &&
              ["USD", "EUR"].includes(price.currency),
          ),
      ),
    )
  }

  return Boolean(
    config.enabled &&
    config.apiKey.trim() &&
    config.webhookSecret.trim() &&
    config.catalog.length &&
    hasBillingClientToken(config),
  )
}

export function compatibleStripeConfig(config: BillingConfig) {
  return config.stripe?.environment === config.environment
    ? config.stripe
    : undefined
}

export function isBillingCheckoutConfigured(config: BillingConfig): boolean {
  return (
    config.enabled &&
    (isPrimaryBillingCheckoutConfigured(config) ||
      stripeCheckoutConfigured(compatibleStripeConfig(config)))
  )
}

export function billingOfferPlans(config: BillingConfig): BillingPlan[] {
  const stripe = compatibleStripeConfig(config)

  return stripeCheckoutConfigured(stripe)
    ? withStripePlans(
        isPrimaryBillingCheckoutConfigured(config) ? config.catalog : [],
        stripe,
      )
    : config.catalog
}
