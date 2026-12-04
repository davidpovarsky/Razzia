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

export async function openBillingCheckout(
  checkout: CheckoutResponse,
  refresh: (completed: boolean) => void,
) {
  if (checkout.provider === "stripe") {
    const url = new URL(checkout.checkoutUrl ?? "")

    if (
      url.protocol !== "https:" ||
      url.hostname !== "checkout.stripe.com" ||
      url.port ||
      url.username ||
      url.password ||
      !/^\/[cg]\/pay\/cs_(?:test|live)_[A-Za-z0-9]{8,200}$/u.test(
        url.pathname,
      ) ||
      !url.pathname.endsWith(`/${checkout.transactionId}`)
    ) {
      throw new Error("extensions:billing.errors.providerUnavailable")
    }

    window.dispatchEvent(
      new CustomEvent("tadazz:checkout-opened", {
        detail: { provider: "stripe" },
      }),
    )
    window.location.assign(url.href)

    return
  }

  if (checkout.provider === "creem") {
    const url = new URL(checkout.checkoutUrl ?? "")

    if (
      url.protocol !== "https:" ||
      !["creem.io", "www.creem.io"].includes(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    ) {
      throw new Error("extensions:billing.errors.providerUnavailable")
    }

    window.dispatchEvent(
      new CustomEvent("tadazz:checkout-opened", {
        detail: { provider: "creem" },
      }),
    )
    window.location.assign(url.href)

    return
  }

  await openPaddleCheckout(checkout, refresh)
  window.dispatchEvent(
    new CustomEvent("tadazz:checkout-opened", {
      detail: { provider: "paddle" },
    }),
  )
}
