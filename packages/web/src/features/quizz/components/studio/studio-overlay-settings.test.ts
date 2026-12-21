import { describe, expect, it } from "vitest"
import { overlayOpacityFromPercent } from "./studio-overlay-settings"

describe("overlay opacity input", () => {
  it.each([
    ["zero means fully transparent", 0, 0],
    ["ordinary percent remains editable", 70, 0.7],
    ["one hundred means fully opaque", 100, 1],
    ["negative input is bounded at zero", -5, 0],
    ["above one hundred is bounded at one", 125, 1],
    ["fractional percent retains existing precision", 33.333, 0.33],
    ["empty number input uses the existing default", Number.NaN, 1],
    ["positive infinity is invalid and bounded", Number.POSITIVE_INFINITY, 1],
    ["negative infinity is invalid and bounded", Number.NEGATIVE_INFINITY, 1],
  ] as const)("%s", (_label, input, expected) => {
    expect(overlayOpacityFromPercent(input)).toBe(expected)
  })
})
