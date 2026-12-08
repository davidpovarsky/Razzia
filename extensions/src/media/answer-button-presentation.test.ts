import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  AnswerPercentageBar,
  AnswerPercentageLabel,
} from "./answer-button-presentation"

describe("native answer card result fill", () => {
  const render = (percentage?: number, correct?: boolean) =>
    renderToStaticMarkup(
      createElement(AnswerPercentageBar, { percentage, correct }),
    )
  it("has no result layer while voting", () => {
    expect(render()).toBe("")
  })
  it("spans the card height and follows exact percentage without delayed transitions", () => {
    for (const value of [0, 17, 65, 100]) {
      const html = render(value)
      expect(html).toContain("absolute inset-y-0 left-0")
      expect(html).toContain("width:" + value + "%")
      expect(html).toContain("aria-hidden")
      expect(html).not.toContain("transition")
    }
  })
  it("retains a neutral fill until the authoritative verdict", () => {
    expect(render(42)).toContain("#ffffff40")
    expect(render(42, true)).toContain("#4ade8073")
    expect(render(42, false)).toContain("#f8717173")
  })
  it("does not wrap or reverse the percentage label", () => {
    const html = renderToStaticMarkup(
      createElement(AnswerPercentageLabel, { percentage: 100 }),
    )
    expect(html).toContain("whitespace-nowrap")
    expect(html).toContain('dir="ltr"')
    expect(html).toContain("100%")
  })
})
