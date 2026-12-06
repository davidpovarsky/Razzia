import { afterEach, describe, expect, it, vi } from "vitest"
import { openBillingCheckout, type CheckoutResponse } from "./open-checkout"
import { openPaddleCheckout } from "./paddle-checkout"

vi.mock("./paddle-checkout", () => ({ openPaddleCheckout: vi.fn() }))

const checkout: CheckoutResponse = {
  provider: "stripe",
  completed: false,
  transactionId: "cs_test_ExampleSession0001",
  environment: "sandbox",
  clientToken: "",
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("provider-specific hosted checkout", () => {
  it.each(["c", "g"])(
    "opens the canonical Stripe /%s/pay path",
    async (prefix) => {
      const assign = vi.fn()
      const dispatchEvent = vi.fn()
      vi.stubGlobal("window", { location: { assign }, dispatchEvent })
      const checkoutUrl = `https://checkout.stripe.com/${prefix}/pay/${checkout.transactionId}#provider-fragment`
      await openBillingCheckout({ ...checkout, checkoutUrl }, vi.fn())
      expect(assign).toHaveBeenCalledWith(checkoutUrl)
      expect(dispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "tadazz:checkout-opened",
          detail: { provider: "stripe" },
        }),
      )
      expect(openPaddleCheckout).not.toHaveBeenCalled()
    },
  )

  it.each([
    "http://checkout.stripe.com/g/pay/cs_test_ExampleSession0001",
    "https://checkout.stripe.com.evil.invalid/g/pay/cs_test_ExampleSession0001",
    "https://user@checkout.stripe.com/g/pay/cs_test_ExampleSession0001",
    "https://checkout.stripe.com:444/g/pay/cs_test_ExampleSession0001",
    "https://checkout.stripe.com/other/cs_test_ExampleSession0001",
    "https://checkout.stripe.com/g/pay/cs_test_OtherSession0001",
  ])("rejects a foreign or unbound destination: %s", async (checkoutUrl) => {
    const assign = vi.fn()
    const dispatchEvent = vi.fn()
    vi.stubGlobal("window", { location: { assign }, dispatchEvent })
    await expect(
      openBillingCheckout({ ...checkout, checkoutUrl }, vi.fn()),
    ).rejects.toThrow()
    expect(assign).not.toHaveBeenCalled()
    expect(dispatchEvent).not.toHaveBeenCalled()
  })

  it("preserves Creem redirects", async () => {
    const assign = vi.fn()
    const dispatchEvent = vi.fn()
    vi.stubGlobal("window", { location: { assign }, dispatchEvent })
    const checkoutUrl = "https://www.creem.io/test/payment/example"
    await openBillingCheckout(
      { ...checkout, provider: "creem", checkoutUrl },
      vi.fn(),
    )
    expect(assign).toHaveBeenCalledWith(checkoutUrl)
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "tadazz:checkout-opened",
        detail: { provider: "creem" },
      }),
    )
    expect(openPaddleCheckout).not.toHaveBeenCalled()
  })

  it("preserves the Paddle SDK flow", async () => {
    const refresh = vi.fn()
    const dispatchEvent = vi.fn()
    vi.stubGlobal("window", { dispatchEvent })
    await openBillingCheckout({ ...checkout, provider: "paddle" }, refresh)
    expect(openPaddleCheckout).toHaveBeenCalledWith(
      { ...checkout, provider: "paddle" },
      refresh,
    )
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "tadazz:checkout-opened",
        detail: { provider: "paddle" },
      }),
    )
  })
})
