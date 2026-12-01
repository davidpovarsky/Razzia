import { describe, expect, it } from "vitest"
import {
  formatBillingPrice,
  billingDisplayPrice,
} from "../web/marketing/pricing-display"

describe("actual checkout price display", () => {
  it("preserves USD checkout amounts without inventing GBP offers", () => {
    const amounts = [6013, 8351, 10689, 16702]

    expect(
      amounts.map((amountMinor) =>
        billingDisplayPrice([{ currency: "USD", amountMinor }]),
      ),
    ).toEqual([
      { amountMinor: 6013, currency: "USD" },
      { amountMinor: 8351, currency: "USD" },
      { amountMinor: 10689, currency: "USD" },
      { amountMinor: 16702, currency: "USD" },
    ])
    expect(amounts).toEqual([6013, 8351, 10689, 16702])
  })
  it("shows whole-pound quotes without unnecessary decimal places", () => {
    expect(
      [5000, 7000, 10000, 20000].map((amount) =>
        formatBillingPrice({ currency: "GBP", amountMinor: amount }, "en-GB"),
      ),
    ).toEqual(["£50", "£70", "£100", "£200"])
    expect(
      formatBillingPrice({ currency: "GBP", amountMinor: 4580 }, "en-GB"),
    ).toBe("£45.80")
    expect(
      formatBillingPrice({ currency: "USD", amountMinor: 6013 }, "en-US"),
    ).toBe("$60.13")
  })
  it("uses an actual GBP offer before quoting USD, and never invents an unsupported conversion", () => {
    expect(
      billingDisplayPrice([
        { currency: "USD", amountMinor: 6013 },
        { currency: "GBP", amountMinor: 4580 },
      ]),
    ).toEqual({ amountMinor: 4580, currency: "GBP" })
    expect(
      billingDisplayPrice([{ currency: "EUR", amountMinor: 6000 }]),
    ).toEqual({ currency: "EUR", amountMinor: 6000 })
    expect(billingDisplayPrice([])).toBeNull()
  })
})
