import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { PerfectPairInstructions } from "../perfect-pair-instructions/PerfectPairInstructions"
import { PerfectPairMotion } from "../perfect-pair-instructions/PerfectPairMotion"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { ShowThemeScope } from "../show-themes/context"
import { AnswerSlotV4, LeaderboardV4 } from "../tadazz-v4/components"
import { BirthdayMotionLayer } from "./BirthdayMotion"

const games = [
  "perfect-pair",
  "through-the-years",
  "the-big-12",
  "birthday-spotlight",
] as const

const css = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8")
const flat = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/([([]) /g, "$1")
    .replace(/ ([)\]])/g, "$1")

/** The last declaration block whose selector contains every given part. */
function lastRule(sheet: string, ...parts: string[]) {
  const rules = [...flat(sheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  const rule = rules.findLast(([, selector]) =>
    parts.every((part) => selector.includes(part)),
  )
  expect(rule, parts.join(" ")).toBeDefined()

  return rule![2]
}
const px = (body: string, name: string) =>
  Number(new RegExp(`(?:^|[ ;])${name}: ([\\d.]+)px`).exec(body)?.[1])

function render(id: string, element: ReturnType<typeof createElement>) {
  const { showTheme } = celebrationShow(celebrationGame(id)!).defaults

  return renderToStaticMarkup(
    createElement(
      ShowThemeScope,
      { theme: resolveShowTheme({ selection: showTheme, role: "spectator" }) },
      element,
    ),
  )
}

describe("occasion game stages", () => {
  it("prepares question art from scenes that come before the questions", () => {
    for (const [file, art] of [
      ["./ThroughTheYearsMotion.tsx", '"gameplay"'],
      ["./Big12Motion.tsx", "big12Art.gameplayBackground"],
    ]) {
      const source = css(file)
      expect(source).toContain(art)
      expect(source).toContain(
        'usePreparedArt(questionArt, clip === "opening" || clip === "round")',
      )
    }
  })

  it("keeps Big 12 photo answers between the balloon and the percentage", () => {
    const sheet = css("./big12-redesign.css")
    const row = lastRule(
      sheet,
      "the-big-12",
      ":not([data-original-family])",
      '.photo-options[data-answer-layout="text"] .photo-option',
    )
    const [, , right, , left] =
      /padding: (\d+)px (\d+)px (\d+)px (\d+)px !important/
        .exec(row)!
        .map(Number)
    const balloon = lastRule(
      sheet,
      "the-big-12",
      ".photo-option .photo-choice-label",
    )
    expect(left).toBeGreaterThanOrEqual(11 + px(balloon, "width"))
    // "100%" with its padding and border, from the 19px edge offset.
    expect(right).toBeGreaterThanOrEqual(145)
  })

  it("gives five Through the Years photos the same tall cards as four", () => {
    const sheet = css("./through-the-years.css")
    const photos = '[data-answer-layout="image"]'
    expect(
      lastRule(
        sheet,
        `.answers[data-count="5"]${photos}`,
        ":not(.recap-answers)",
      ),
    ).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))")
    expect(
      lastRule(sheet, `.answers[data-count="5"]${photos}`, "> .choice-slot"),
    ).toContain("height: 100%")
    for (const part of [
      ":not(.recap-answers)",
      ".answer-figure",
      ".answer-image",
    ]) {
      lastRule(
        sheet,
        `.answers:is([data-count="4"], [data-count="5"])${photos}`,
        part,
      )
    }
  })

  it("draws every Through the Years card on the paper its result fills", () => {
    const sheet = flat(css("./through-the-years.css"))
    const cards = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      ([, selector, body]) =>
        selector.includes(':not([data-native-layout="portrait"])') &&
        selector.trim().endsWith(".answer-card") &&
        body.includes("paper-card.png"),
    )
    expect(cards.length).toBeGreaterThan(0)
    for (const [, , body] of cards) {
      expect(body).toContain("center / var(--years-paper-size)")
    }
  })

  it("opts all four games out of the lime voting glow", () => {
    const sheet = flat(css("../tadazz-v4/celebration-stage.css"))
    const rule =
      /([^{}]+)\.choice-slot\.tz-card\.is-vote-open \{([^{}]*)\}/.exec(sheet)!
    for (const id of games) {
      expect(rule[1]).toContain(`[data-theme-palette="${id}"]`)
    }
    expect(rule[2]).toContain("animation: none")
  })

  it.each([
    // Dial widths were measured on the supplied clock artwork.
    {
      sheet: "../perfect-pair-instructions/perfect-pair-scenes.css",
      theme: "[data-perfect-pair-theme]:not([data-original-family])",
      dial: 0.7,
    },
    { sheet: "./big12-redesign.css", theme: "the-big-12", dial: 0.62 },
    {
      sheet: "./through-the-years.css",
      theme: "through-the-years",
      dial: 0.56,
    },
  ])(
    "keeps the timer digits inside the $theme dial",
    ({ sheet, theme, dial }) => {
      const text = css(sheet)
      const [, , floater] = [
        ...flat(text).matchAll(/([^{}]+)\{([^{}]*)\}/g),
      ].findLast(
        ([, selector, body]) =>
          selector.includes(theme) &&
          selector.trim().endsWith(".countdown-floater") &&
          selector.includes('not([data-native-layout="portrait"])') &&
          body.includes("width:"),
      )!
      const value = lastRule(
        text,
        theme,
        ".countdown-floater .countdown-value {".slice(0, -2),
      )
      const values = [...flat(text).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
        ([, selector, body]) =>
          selector.includes(theme) &&
          selector.trim().endsWith(".countdown-value") &&
          body.includes("font-size:"),
      )
      expect(value).toBeDefined()
      const width = px(floater, "width")
      const [, , size] = values.at(-1)!
      const relative = Number(/font-size: ([\d.]+)cqw/.exec(size)?.[1])
      const font = relative ? (relative / 100) * width : px(size, "font-size")
      // "00:25" in these faces is about 2.75em; keep 12% clear on each side.
      expect(width).toBeGreaterThanOrEqual(240)
      expect(font * 2.75).toBeLessThanOrEqual(width * dial * 0.88)
    },
  )

  it("keeps the rainbow rail off the three framed games", () => {
    const rule = lastRule(css("../tadazz-v4/celebration-stage.css"), ".rail")
    expect(rule).toContain("display: none")
  })

  it("registers the Big 12 faces from a sheet the shadow preview can read", () => {
    expect(css("./big12-redesign.css")).not.toContain("@font-face")
    expect(css("./big12-cinematic.css").match(/@font-face/g)).toHaveLength(3)
  })

  it.each([
    ["perfect-pair", "../perfect-pair-instructions/perfect-pair-motion.css"],
    ["through-the-years", "./through-the-years.css"],
    ["the-big-12", "./big12-redesign.css"],
  ])("does not flash the shared navy behind %s scenes", (id, sheet) => {
    const rule = lastRule(css(sheet), id, ".tdz-stage-motion-layer")
    expect(rule).toMatch(/background: #/)
    expect(rule).not.toContain("#101c46")
  })

  it("leaves a gap between neighbouring Birthday plaques", () => {
    const sheet = flat(css("./birthday-motion.css"))
    const width = Number(
      /top: var\(--birthday-rank-y\); width: (\d+)%/.exec(sheet)?.[1],
    )
    // Gold sits at 50%, bronze at 74%.
    expect(width).toBeLessThan(24)
  })

  it.each([
    ["the-big-12", "./big12-redesign.css"],
    ["birthday-spotlight", "./birthday-motion.css"],
  ])("keeps phone answer numbers inside their rows in %s", (id, sheet) => {
    const rule = lastRule(
      css(sheet),
      id,
      '[data-native-layout="portrait"]',
      '.choice-slot.is-text-answer[data-answer-layout="text"] .answer-index',
    )
    expect(rule).toContain("position: absolute")
    expect(rule).toContain("inset: 50% auto auto calc(")
  })

  it("anchors phone Big 12 balloons to their own photo", () => {
    const rule = lastRule(
      css("./big12-redesign.css"),
      '[data-native-layout="portrait"]',
      '.choice-slot[data-answer-layout="image"] .answer-index',
    )
    expect(rule).toContain("grid-area: auto")
  })

  it("anchors phone album tags to their own card", () => {
    const rule = lastRule(
      css("./through-the-years.css"),
      '[data-native-layout="portrait"]',
      ".answer-index",
    )
    expect(rule).toContain("grid-area: auto")
  })

  it("shows the Big 12 instruction steps while the scene is held", () => {
    const rule = lastRule(
      css("./big12-redesign.css"),
      '[data-scene-paused="true"]',
      ".guide-steps li",
    )
    expect(rule).toContain("animation: none")
  })

  it("prints Big 12 answers in plum on their pale stationery", () => {
    const sheet = flat(css("./big12-redesign.css"))
    expect(sheet).toContain("--answer-caption-ink: var(--big12-plum)")
    expect(
      lastRule(
        sheet,
        "the-big-12",
        ".choice-slot[data-answer-layout] .answer-card .answer-title",
      ),
    ).toContain("color: var(--big12-plum)")
  })

  it.each(["perfect-pair", "through-the-years", "birthday-spotlight"])(
    "shows single answer digits in %s",
    (id) => {
      const html = render(
        id,
        createElement(AnswerSlotV4, { answer: { title: "London" }, index: 0 }),
      )
      expect(html).toMatch(/class="answer-index[^>]*>1</)
      expect(html).not.toContain(">01<")
    },
  )

  it.each(games)("shows single rank digits in %s", (id) => {
    const html = render(
      id,
      createElement(LeaderboardV4, {
        data: {
          title: "Round 1",
          revealFromRank: 5,
          teams: [
            { id: "a", name: "Cohen", score: 20 },
            { id: "b", name: "Levy", score: 10 },
          ],
        },
      }),
    )
    expect(html).toMatch(/team-rank[^>]*>1</)
    expect(html).not.toMatch(/team-rank[^>]*>01</)
  })

  it("raises each podium once and holds it under the names", () => {
    for (const layer of [PerfectPairMotion, BirthdayMotionLayer]) {
      expect(layer({ clip: "podium" }).props).toMatchObject({
        loop: false,
        holdPoster: true,
      })
      expect(layer({ clip: "winner" }).props).toMatchObject({ loop: true })
    }
  })

  it("holds Perfect Pair instruction cards until their panels can be painted", () => {
    const html = render(
      "perfect-pair",
      createElement(
        I18nextProvider,
        { i18n: previewNativeLabels("en").i18n },
        createElement(PerfectPairInstructions, { data: {} }),
      ),
    )
    expect(html).toContain('data-card-art="loading"')
    expect(
      lastRule(
        css("../perfect-pair-instructions/perfect-pair-instructions.css"),
        '[data-card-art="loading"]',
      ),
    ).toContain("visibility: hidden")
  })

  it("ends every game on its tribute, before the single signature curtain", () => {
    for (const id of games) {
      const { cards } = celebrationShow(celebrationGame(id)!)
      expect(cards.at(-1)).toMatchObject({ key: "tribute" })
      expect(cards.some(({ kind }) => kind === "closing")).toBe(false)
      expect(cards.slice(-4).map(({ key }) => key)).toEqual([
        "results-are-in",
        "final-podium",
        "celebration-finale",
        "tribute",
      ])
    }
  })
})
