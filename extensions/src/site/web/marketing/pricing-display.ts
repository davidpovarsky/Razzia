import type { BillingPublicCatalog } from "../../../core/billing"

type PublicPlan = BillingPublicCatalog["plans"][number]
type PublicPrice = PublicPlan["prices"][number]

export function commonEventLicenceDays(plans: PublicPlan[]) {
  const days = plans[0]?.validityDays

  return days &&
    plans.every(
      (plan) =>
        plan.kind === "single" &&
        plan.phoneUnlimited &&
        plan.validityDays === days,
    )
    ? days
    : undefined
}

/** Display an actual available offer, without FX estimates or cosmetic rounding. */
export function billingDisplayPrice(prices: PublicPrice[]): PublicPrice | null {
  return (
    prices.find((p) => p.currency === "GBP") ??
    prices.find((p) => p.currency === "USD") ??
    prices.at(0) ??
    null
  )
}

export function formatBillingPrice(price: PublicPrice, locale?: string) {
  const digits = price.amountMinor % 100 === 0 ? 0 : 2

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: price.currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(price.amountMinor / 100)
}
