import { openPaddleCheckout } from "./paddle-checkout"

export interface CheckoutResponse {
  provider?: "paddle" | "creem"
  completed: boolean
  transactionId: string
  checkoutUrl?: string
  clientToken: string
  environment: "sandbox" | "live"
}

export async function openBillingCheckout(
  checkout: CheckoutResponse,
  refresh: (completed: boolean) => void,
) {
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

    window.location.assign(url.href)

    return
  }

  await openPaddleCheckout(checkout, refresh)
}
