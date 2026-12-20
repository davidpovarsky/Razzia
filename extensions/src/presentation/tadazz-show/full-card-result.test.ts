import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

describe("Legacy full-card result fill", () => {
  it("fills the full answer card and preserves verdict colours", () => {
    const css = readFileSync(
      new URL("./tadazz-motion-kit.css", import.meta.url),
      "utf8",
    )
    expect(css).toMatch(/\.tz-result-track \{position:absolute;inset:0;/u)
    expect(css).toMatch(/\.tz-result-fill \{height:100%;width:0;/u)
    expect(css).toMatch(/\.tz-card\.is-correct \.tz-result-fill \{background:/u)
    expect(css).toMatch(
      /\.tz-card\.is-incorrect \.tz-result-fill \{background:/u,
    )
  })
})
