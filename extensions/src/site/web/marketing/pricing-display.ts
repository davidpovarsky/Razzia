import type { BillingPublicCatalog } from "../../../core/billing"

type PublicPrice = BillingPublicCatalog["plans"][number]["prices"][number]

// Same BOI reference used to set the live catalog (27 November 2026).
// This is a display quote; the provider's checkout currency stays unchanged.
const usdToGbp = 3.293 / 4.3227
const quoteIncrementMinor = 500

function roundedSterlingQuote(amountMinor: number) {
  const quote = amountMinor * usdToGbp
  return quote < quoteIncrementMinor
    ? Math.round(quote)
    : Math.round(quote / quoteIncrementMinor) * quoteIncrementMinor
}

export function formatSterlingPrice(amountMinor: number, locale?: string) {
  const digits = amountMinor % 100 === 0 ? 0 : 2
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "GBP",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 100)
}

export function sterlingPrice(prices: PublicPrice[]) {
  const sterling = prices.find((price) => price.currency === "GBP")

  if (sterling) {
    return { amountMinor: sterling.amountMinor, indicative: false }
  }

  const dollars = prices.find((price) => price.currency === "USD")

  return dollars
    ? {
        amountMinor: roundedSterlingQuote(dollars.amountMinor),
        indicative: true,
      }
    : null
}
