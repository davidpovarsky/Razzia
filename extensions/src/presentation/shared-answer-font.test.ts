import { describe, expect, it } from "vitest"
import {
  grownSharedAnswerFont,
  largestSharedAnswerFont,
  settledAnswerFont,
  wholeWordFont,
} from "./shared-answer-font"
import { readableTextColor, textContrast } from "./show-themes/text-contrast"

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

describe("words stay whole", () => {
  // A box of 100px and a word 5.2px wide per pixel of type. While breaking is
  // allowed the word never overflows, which is what hid the fault.
  const measure = (perPixel: number) => {
    let wrap = ""

    return {
      fits: (size: number) => wrap === "anywhere" || size * perPixel <= 100,
      setWrap: (value: string) => {
        wrap = value
      },
      wrap: () => wrap,
    }
  }

  it("shrinks the shared size instead of cutting the longest word", () => {
    const box = measure(5.2)
    const size = wholeWordFont(
      48,
      box.fits,
      box.setWrap,
      largestSharedAnswerFont,
    )
    expect(box.wrap()).toBe("normal")
    expect(size).toBeCloseTo(19.2, 0)
  })

  it("breaks only what no readable size can hold", () => {
    const box = measure(60)
    expect(
      wholeWordFont(48, box.fits, box.setWrap, largestSharedAnswerFont),
    ).toBe(48)
    expect(box.wrap()).toBe("anywhere")
  })
})

describe("answers that fit the theme size", () => {
  it("grows to the largest size that still fits, up to twice the theme", () => {
    expect(grownSharedAnswerFont(40, () => true)).toBe(80)
    expect(grownSharedAnswerFont(40, (size) => size <= 61)).toBeCloseTo(61, 0)
    expect(grownSharedAnswerFont(40, (size) => size <= 40)).toBe(40)
  })

  it("keeps the voting size when the results offer more room", () => {
    expect(settledAnswerFont("a", 36, false)).toBe(36)
    expect(settledAnswerFont("a", 42, true)).toBe(36)
    expect(settledAnswerFont("a", 30, true)).toBe(30)
    // A box a pixel lower holds the voted size; it must not visibly shrink.
    expect(settledAnswerFont("a", 35, true, (size) => size <= 36)).toBe(36)
    expect(settledAnswerFont("a", 30, true, (size) => size <= 33)).toBe(30)
    expect(settledAnswerFont("b", 42, true)).toBe(42)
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
