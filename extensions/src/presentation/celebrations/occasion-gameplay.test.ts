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
const stage = read("../tadazz-v4/celebration-stage.css")
const pairFonts = read("../perfect-pair-instructions/perfect-pair-fonts.css")
const publicRoot = new URL("../../../../packages/web/public/", import.meta.url)

describe("occasion game screens follow the approved designs", () => {
  it("leaves the phone layout alone", () => {
    const starts = gameplay.match(/^\.tzv4-stage[^{]*\{/gmu) ?? []
    expect(starts.length).toBeGreaterThan(0)
    for (const start of starts) {
      expect(start).toContain('[data-native-layout="portrait"]')
    }
  })

  const occasions = [
    "perfect-pair",
    "birthday-spotlight",
    "through-the-years",
    "the-big-12",
  ]

  it("never cuts a word in two in any occasion game", () => {
    // StageFitText sets overflow-wrap inline, so only !important reaches it.
    // Without this, "Manchester" broke and the shared size did not shrink.
    const rule =
      /([^{}]*)\{\s*overflow-wrap: normal !important;\s*word-break: normal !important;/u.exec(
        stage,
      )?.[1]
    expect(rule).toContain(".stage-fit-text")
    expect(rule).toContain(".answer-title")
    for (const game of occasions) {
      expect(rule).toContain(`[data-theme-palette="${game}"]`)
    }
  })

  it("keeps the wording inside demonstration drawings whole", () => {
    const rule = /([^{}]*)\{\s*object-fit: contain !important;/u.exec(
      stage,
    )?.[1]
    for (const drawing of [
      "birthday-spotlight-example-family-",
      "perfect-pair-example-family-",
      "the-big-12-example-costume-",
      "through-the-years-example-archive-",
      "through-the-years-example-gathering-",
      "through-the-years-example-object-",
    ]) {
      expect(rule).toContain(drawing)
    }
    expect(big12).toMatch(
      /the-big-12-example-handwriting-"\][\s\S]{0,120}object-fit: contain/u,
    )
  })

  it("defines every font face the occasion games name", () => {
    // Deleting the old lobby sheet removed Perfect Pair's only definition.
    expect(pairFonts).toContain("--pp-font:")
    for (const family of ["Heebo Perfect Pair"]) {
      expect(pairFonts).toMatch(
        new RegExp(`@font-face \\{\\s*font-family: "${family}"`, "u"),
      )
    }
    for (const [, path] of pairFonts.matchAll(/url\("([^"]+)"\)/gu)) {
      expect(existsSync(new URL(`.${path}`, publicRoot))).toBe(true)
    }
    expect(read("../tadazz-v4/TadazzV4Stage.tsx")).toContain(
      'import "../perfect-pair-instructions/perfect-pair-fonts.css"',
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

  it("sets the prescribed Heebo on Through the Years", () => {
    // The theme scope writes --show-theme-font inline on the same element, so a
    // rule that uses that name shows Rubik instead.
    expect(years).toContain('--years-font: "Heebo Anniversary"')
    expect(years).not.toContain("var(--show-theme-font")
  })

  it("ends every question before the enlarged clocks", () => {
    const later = (css: string) =>
      css.slice(css.indexOf("Compared with the original design"))
    // Every dial fills at most the first 85% of its square artwork.
    const reaches = (css: string) =>
      [
        ...later(css).matchAll(
          /\.countdown-floater \{\s*top: \d+(?:px)?;\s*right: (\d+)px;\s*width: (\d+)px/gu,
        ),
      ].map(([, right, width]) => Number(right) + Number(width) * 0.85)
    const edge = Number(/--title-edge: (\d+)px/u.exec(later(gameplay))?.[1])
    // Through the Years sets its question frame from fixed sides instead.
    const page = Number(
      /:is\(\.q-frame, \.photo-question-panel\) \{\s*left: 200px;\s*right: (\d+)px/u.exec(
        years,
      )?.[1],
    )
    expect(reaches(gameplay)).toHaveLength(2)
    expect(reaches(years)).toHaveLength(1)
    expect(Math.max(...reaches(gameplay))).toBeLessThanOrEqual(edge)
    expect(Math.max(...reaches(years))).toBeLessThanOrEqual(page)
  })

  it("puts no plate behind the Birthday film titles", () => {
    const copy = /\.tdz-birthday-copy \{([^}]*)\}/u.exec(birthday)?.[1]
    expect(copy).toBeDefined()
    expect(copy).not.toContain("background")
  })

  it("ships every picture its styles ask for", () => {
    const paths = [gameplay, big12, years].flatMap((css) =>
      [...css.matchAll(/url\("\/([^"]+)"\)/gu)].map((match) => match[1]),
    )
    expect(paths.length).toBeGreaterThan(3)
    for (const path of paths) {
      expect(existsSync(new URL(path, publicRoot)), path).toBe(true)
    }
  })
})
