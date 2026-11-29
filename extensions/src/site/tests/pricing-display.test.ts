import { describe, expect, it } from "vitest"
import {
  formatSterlingPrice,
  sterlingPrice,
} from "../web/marketing/pricing-display"

describe("sterling pricing display", () => {
  it("quotes the current USD catalog in GBP without changing the checkout amounts", () => {
    const amounts = [6013, 8351, 10689, 16702]

    expect(
      amounts.map((amountMinor) =>
        sterlingPrice([{ currency: "USD", amountMinor }]),
      ),
    ).toEqual([
      { amountMinor: 4500, indicative: true },
      { amountMinor: 6500, indicative: true },
      { amountMinor: 8000, indicative: true },
      { amountMinor: 12500, indicative: true },
    ])
    expect(amounts).toEqual([6013, 8351, 10689, 16702])
  })
  it("shows whole-pound quotes without unnecessary decimal places", () => {
    expect(
      [4500, 6500, 8000, 12500].map((amount) =>
        formatSterlingPrice(amount, "en-GB"),
      ),
    ).toEqual(["£45", "£65", "£80", "£125"])
    expect(formatSterlingPrice(4580, "en-GB")).toBe("£45.80")
  })
  it("uses an actual GBP offer before quoting USD, and never invents an unsupported conversion", () => {
    expect(
      sterlingPrice([
        { currency: "USD", amountMinor: 6013 },
        { currency: "GBP", amountMinor: 4580 },
      ]),
    ).toEqual({ amountMinor: 4580, indicative: false })
    expect(sterlingPrice([{ currency: "EUR", amountMinor: 6000 }])).toBeNull()
  })
})
