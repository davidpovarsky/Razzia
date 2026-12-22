import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8")
const stage = read("./celebration-stage.css")
const shared = read("./tadazz-v4.css")
const pair = read("../perfect-pair-instructions/perfect-pair-scenes.css")

const px = (css: string, pattern: RegExp) => {
  const value = pattern.exec(css)?.[1]
  expect(value, String(pattern)).toBeDefined()

  return Number(value)
}

// A one-line question ran under the clock when the Perfect Pair clock grew.
describe("room for the clock beside a celebration question", () => {
  it("ends titles before the shared clock", () => {
    const edge = px(stage, /--title-edge: (\d+)px/u)
    const right = px(stage, /\.countdown-floater \{[^}]*?right: (\d+)px/u)
    const width = px(
      shared,
      /:not\(\[data-original-family\]\) \.countdown-floater \{[^}]*?width: (\d+)px/u,
    )

    expect(edge).toBeGreaterThanOrEqual(right + width + 15)
  })

  it("ends titles before the larger Perfect Pair dial", () => {
    const edge = px(
      stage,
      /\[data-perfect-pair-theme\] \{\s*--title-edge: (\d+)px/u,
    )
    const clock =
      /\.countdown-floater \{\s*top: \d+px;\s*right: (\d+)px;\s*width: (\d+)px/u.exec(
        pair,
      )
    expect(clock).not.toBeNull()
    // The dial fills the middle 70% of the square artwork.
    const dial = Number(clock?.[1]) + Number(clock?.[2]) * 0.85

    expect(edge).toBeGreaterThanOrEqual(dial + 15)
  })

  it("reserves that room for text and photo questions", () => {
    expect(
      stage.match(/padding-right: calc\(var\(--title-edge\)/gu),
    ).toHaveLength(2)
  })
})
