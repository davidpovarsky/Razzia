import { existsSync, readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { ScoredWinnerStage } from "../tadazz-show/WinnerCelebration"

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8")
const gameplay = read("./occasion-gameplay.css")
const big12 = read("./big12-redesign.css")
const cinematic = read("./big12-cinematic.css")
const birthday = read("./birthday-motion.css")
const years = read("./through-the-years.css")
const publicRoot = new URL("../../../../packages/web/public/", import.meta.url)

describe("occasion game screens follow the approved designs", () => {
  it("leaves the phone layout alone", () => {
    const starts = gameplay.match(/^\.tzv4-stage[^{]*\{/gmu) ?? []
    expect(starts.length).toBeGreaterThan(0)
    for (const start of starts) {
      expect(start).toContain('[data-native-layout="portrait"]')
    }
  })

  it("never cuts an answer word in two", () => {
    // StageFitText sets overflow-wrap inline, so only !important reaches it.
    for (const css of [gameplay, big12]) {
      expect(css).toContain("overflow-wrap: normal !important")
    }
  })

  it("keeps the wording inside demonstration drawings whole", () => {
    expect(birthday).toMatch(
      /birthday-spotlight-example-family-"\] \{\s*object-fit: contain/u,
    )
    expect(years).toMatch(
      /through-the-years-example-archive-"\] \{\s*object-fit: contain/u,
    )
    expect(big12).toMatch(
      /the-big-12-example-handwriting-"\][\s\S]{0,120}object-fit: contain/u,
    )
  })

  it("puts no panel behind the Big 12 film titles", () => {
    expect(cinematic).not.toContain("rgb(65 31 73 / 86%)")
    expect(cinematic).not.toContain("rgb(255 245 232 / 84%)")
  })

  it("shows one trophy on the Big 12 winner screen", () => {
    const html = renderToStaticMarkup(
      createElement(ScoredWinnerStage, {
        names: ["Nava"],
        score: "430 points",
        themeId: "the-big-12",
      }),
    )
    expect(html).not.toContain("rotating-gold-cup")
  })

  it("keeps the round in the Perfect Pair standings title", () => {
    const titles = (getPublicDemo("perfect-pair")?.show.cards ?? []).flatMap(
      (card) =>
        "title" in card && typeof card.title === "string" ? [card.title] : [],
    )
    // LeaderboardV4 splits exactly this wording into heading and round line.
    expect(titles).toContain("The Family Scoreboard · Round 1")
  })

  it("ships every picture its styles ask for", () => {
    const paths = [gameplay, big12].flatMap((css) =>
      [...css.matchAll(/url\("\/([^"]+)"\)/gu)].map((match) => match[1]),
    )
    expect(paths.length).toBeGreaterThan(3)
    for (const path of paths) {
      expect(existsSync(new URL(path, publicRoot)), path).toBe(true)
    }
  })
})
