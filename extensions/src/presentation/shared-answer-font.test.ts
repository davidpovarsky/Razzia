import { describe, expect, it } from "vitest"
import { largestSharedAnswerFont } from "./shared-answer-font"
import {
  readableTextColor,
  textContrast,
} from "./show-themes/text-contrast"

describe("shared answer typography", () => {
  it("keeps the theme ceiling when it fits all labels", () => {
    expect(largestSharedAnswerFont(48, (size) => size <= 50)).toBe(48)
  })

  it("uses the largest common size for the most demanding wrapped caption", () => {
    const availableHeights = [76, 45, 58, 94]
    const lineCounts = [1, 2, 1, 3]
    const fits = (size: number) =>
      availableHeights.every(
        (height, index) => size * lineCounts[index] * 1.15 <= height,
      )
    const actual = largestSharedAnswerFont(48, fits)
    expect(fits(actual)).toBe(true)
    expect(fits(actual + 0.25)).toBe(false)
  })
})

describe("presentation text contrast", () => {
  it.each([
    ["#ffffff", "#fff5db", "#21122f"],
    ["#21122f", "#250d43", "#fff8ec"],
    ["#142750", "#fff4c9", "#142750"],
    ["#ffffff", "#131313", "#ffffff"],
  ])("keeps or corrects %s against %s", (ink, surface, expected) => {
    const color = readableTextColor(ink, surface)
    expect(color).toBe(expected)
    expect(textContrast(color, surface)).toBeGreaterThanOrEqual(4.5)
  })
})
