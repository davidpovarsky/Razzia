import type { BillingPublicCatalog } from "../../../core/billing"

type PublicPrice = BillingPublicCatalog["plans"][number]["prices"][number]

// Same BOI reference used to set the live catalog (27 November 2026).
// This is a display quote; the provider's checkout currency stays unchanged.
const usdToGbp = 3.293 / 4.3227

export function sterlingPrice(prices: PublicPrice[]) {
  const sterling = prices.find((price) => price.currency === "GBP")

  if (sterling) {
    return { amountMinor: sterling.amountMinor, indicative: false }
  }

  const dollars = prices.find((price) => price.currency === "USD")

  return dollars
    ? {
        amountMinor: Math.round(dollars.amountMinor * usdToGbp),
        indicative: true,
      }
    : null
}
