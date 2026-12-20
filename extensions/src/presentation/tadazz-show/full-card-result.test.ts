import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

describe("Legacy full-card result fill", () => {
  it("fills the full answer card and preserves verdict colours", () => {
    const css = readFileSync(new URL("./tadazz-show-adaptations.css", import.meta.url), "utf8")
    expect(css).toMatch(/\.tz-result-track\s*\{\s*position:\s*absolute;\s*inset:\s*0;/u)
    expect(css).toMatch(/\.tz-result-fill\s*\{\s*height:\s*100%;\s*width:\s*0;/u)
    expect(css).toMatch(/\.tz-card\.is-correct \.tz-result-fill\s*\{\s*background:/u)
    expect(css).toMatch(/\.tz-card\.is-incorrect \.tz-result-fill\s*\{\s*background:/u)
  })
})
