import { describe, expect, it } from "vitest"
import { sterlingPrice } from "../web/marketing/pricing-display"

describe("sterling pricing display", () => {
  it("quotes the current USD catalog in GBP without changing the checkout amounts", () => {
    const amounts = [6013, 8351, 10689, 16702]

    expect(
      amounts.map((amountMinor) =>
        sterlingPrice([{ currency: "USD", amountMinor }]),
      ),
    ).toEqual([
      { amountMinor: 4581, indicative: true },
      { amountMinor: 6362, indicative: true },
      { amountMinor: 8143, indicative: true },
      { amountMinor: 12723, indicative: true },
    ])
    expect(amounts).toEqual([6013, 8351, 10689, 16702])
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
