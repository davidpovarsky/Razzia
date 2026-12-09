import { openPaddleCheckout } from "./paddle-checkout"

export interface CheckoutResponse {
  provider?: "paddle" | "creem" | "stripe"
  completed: boolean
  transactionId: string
  checkoutUrl?: string
  clientToken: string
  environment: "sandbox" | "live"
  status?: string
}

/** Reuse the same verified hosted destination for account and live host. */
export function hostedCheckoutUrl(checkout: CheckoutResponse): string {
  const url = new URL(checkout.checkoutUrl ?? "")
  const validOrigin =
    url.protocol === "https:" && !url.port && !url.username && !url.password
  const stripe =
    checkout.provider === "stripe" &&
    url.hostname === "checkout.stripe.com" &&
    /^\/[cg]\/pay\/cs_(?:test|live)_[A-Za-z0-9]{8,200}$/u.test(url.pathname) &&
    url.pathname.endsWith(`/${checkout.transactionId}`)
  const creem =
    checkout.provider === "creem" &&
    ["creem.io", "www.creem.io", "checkout.creem.io"].includes(url.hostname)

  if (!validOrigin || (!stripe && !creem)) {
    throw new Error("extensions:billing.errors.providerUnavailable")
  }

  return url.href
}

export async function openBillingCheckout(
  checkout: CheckoutResponse,
  refresh: (completed: boolean) => void,
) {
  if (checkout.provider === "stripe" || checkout.provider === "creem") {
    const url = hostedCheckoutUrl(checkout)
    window.dispatchEvent(
      new CustomEvent("tadazz:checkout-opened", {
        detail: { provider: checkout.provider },
      }),
    )
    window.location.assign(url)

    return
  }

  await openPaddleCheckout(checkout, refresh)
  window.dispatchEvent(
    new CustomEvent("tadazz:checkout-opened", {
      detail: { provider: "paddle" },
    }),
  )
}
