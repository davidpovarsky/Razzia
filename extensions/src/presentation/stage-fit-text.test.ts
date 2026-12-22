import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fitStageText } from "./stage-fit-text"

const theme = 88

/** One line of Heebo: its ink is taller than the line box it sits in. */
function slot({ lines = 1, limit = Infinity, fixed = 0 }) {
  const child = { style: { fontSize: `${theme}px` } }
  const size = () => Number.parseFloat(child.style.fontSize)
  Object.defineProperties(child, {
    scrollHeight: { get: () => Math.round(size() * (1.12 * lines + 0.38)) },
    scrollWidth: { get: () => 900 },
  })
  const box = {
    clientWidth: 960,
    get clientHeight() {
      return fixed || Math.round(Math.min(limit, size() * (1.12 * lines + 0.2)))
    },
  }
  const refit = () =>
    fitStageText(box as HTMLElement, child as unknown as HTMLElement, 36)

  return { size, refit }
}

describe("Stage text fitting", () => {
  beforeEach(() => {
    vi.stubGlobal("getComputedStyle", () => ({
      fontSize: `${theme}px`,
      paddingBottom: "0px",
      paddingLeft: "0px",
      paddingRight: "0px",
      paddingTop: "0px",
    }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("keeps one size when its frame follows the text", () => {
    const { size, refit } = slot({})
    refit()
    const first = size()

    for (let pass = 0; pass < 20; pass += 1) {
      refit()
      expect(size()).toBe(first)
    }
    expect(first).toBeGreaterThan(theme * 0.8)
  })

  it("still shrinks long text to the frame's limit, once", () => {
    const { size, refit } = slot({ lines: 3, limit: 230 })
    expect(refit()).toBe(false)
    const first = size()
    expect(first * (1.12 * 3 + 0.38)).toBeLessThanOrEqual(232)
    expect(first).toBeGreaterThan(55)
    refit()
    expect(size()).toBe(first)
  })

  it("leaves text that fits a fixed frame at the theme size", () => {
    const { size, refit } = slot({ fixed: 200 })
    expect(refit()).toBe(false)
    expect(size()).toBe(theme)
  })

  it("reports text that cannot fit at the smallest size", () => {
    const { size, refit } = slot({ lines: 6, fixed: 100 })
    expect(refit()).toBe(true)
    expect(size()).toBe(36)
  })
})
