import { describe, expect, it } from "vitest"
import { smallStageScale } from "./small-stage"

describe("small preview stage", () => {
  it("draws the whole shared screen in the phone preview box", () => {
    const scale = smallStageScale("staff-party-original", 376, 212)

    expect(376 / scale).toBeGreaterThanOrEqual(1279)
    expect(212 / scale).toBeGreaterThanOrEqual(719)
  })

  it("leaves large, upright and other stages alone", () => {
    expect(smallStageScale("staff-party-original", 1280, 720)).toBe(1)
    expect(smallStageScale("staff-party-original", 390, 844)).toBe(1)
    expect(smallStageScale("staff-party-original", 0, 0)).toBe(1)
    expect(smallStageScale("office-plot-twist-atelier", 376, 212)).toBe(1)
  })
})
