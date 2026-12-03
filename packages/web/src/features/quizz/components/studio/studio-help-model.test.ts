import { describe, expect, it } from "vitest"
import { getStudioHelpCopy, HELP_TOPIC_IDS } from "./studio-help-content"
import {
  clipStudioHelpTarget,
  helpTopicFromSemanticElement,
  placeStudioHelpCard,
  type HelpRect,
} from "./studio-help-model"

describe("editor help geometry", () => {
  it("clips spotlight padding to the visible viewport, including zoom offsets", () => {
    expect(
      clipStudioHelpTarget(
        { left: 80, top: 40, width: 500, height: 600 },
        { left: 100, top: 50, width: 320, height: 480 },
      ),
    ).toEqual({ left: 104, top: 54, width: 312, height: 472 })
  })

  it("does not spotlight hidden, zero-size or entirely off-screen targets", () => {
    const viewport = { left: 0, top: 0, width: 390, height: 700 }
    expect(
      clipStudioHelpTarget(
        { left: 10, top: 10, width: 0, height: 40 },
        viewport,
      ),
    ).toBeNull()
    expect(
      clipStudioHelpTarget(
        { left: 500, top: 10, width: 30, height: 40 },
        viewport,
      ),
    ).toBeNull()
    expect(
      clipStudioHelpTarget(
        { left: 10, top: -90, width: 30, height: 40 },
        viewport,
      ),
    ).toBeNull()
  })

  const viewports: HelpRect[] = [
    { left: 0, top: 0, width: 320, height: 568 },
    { left: 0, top: 0, width: 1024, height: 768 },
    { left: 180, top: 90, width: 360, height: 420 },
    { left: 0, top: 0, width: 844, height: 300 },
  ]
  for (const viewport of viewports) {
    it(`keeps long text and controls inside a ${viewport.width}×${viewport.height} viewport`, () => {
      const target = {
        left: viewport.left + 5,
        top: viewport.top + 5,
        width: 280,
        height: 500,
      }
      for (const menu of [false, true]) {
        const card = placeStudioHelpCard(viewport, target, {
          cardHeight: 1400,
          menu,
        })
        expect(card.left).toBeGreaterThanOrEqual(viewport.left + 12)
        expect(card.top).toBeGreaterThanOrEqual(viewport.top + 12)
        expect(card.left + card.width).toBeLessThanOrEqual(
          viewport.left + viewport.width - 12,
        )
        expect(card.top + card.height).toBeLessThanOrEqual(
          viewport.top + viewport.height - 12,
        )
      }
    })
  }

  it("keeps the explanation beside a narrow panel when there is space", () => {
    const target = { left: 14, top: 80, width: 230, height: 620 }
    const card = placeStudioHelpCard(
      { left: 0, top: 0, width: 1440, height: 900 },
      target,
      { cardHeight: 320 },
    )
    expect(card.left).toBeGreaterThanOrEqual(target.left + target.width)
  })

  it("centres an unanchored menu", () => {
    expect(
      placeStudioHelpCard({ left: 0, top: 0, width: 1440, height: 900 }, null, {
        cardHeight: 500,
        menu: true,
      }),
    ).toEqual({ left: 440, top: 200, width: 560, height: 500 })
  })
})

describe("editor help content", () => {
  for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    it(`covers every topic and screen type in ${locale}`, () => {
      const copy = getStudioHelpCopy(locale)
      expect(Object.keys(copy.topic).sort()).toEqual([...HELP_TOPIC_IDS].sort())
      expect(Object.keys(copy.screens).sort()).toEqual(
        [
          "quiz",
          "survey",
          "opening",
          "closing",
          "media",
          "animation",
          "transition",
          "countdown",
          "leaderboard",
          "interimResults",
          "answerRecap",
        ].sort(),
      )
      for (const [title, body] of Object.values(copy.topic)) {
        expect(title.trim().length).toBeGreaterThan(1)
        expect(body.trim().length).toBeGreaterThan(10)
      }
      for (const body of Object.values(copy.screens)) {
        expect(body.trim().length).toBeGreaterThan(5)
      }
    })
  }

  it("accepts regional language codes and falls back to English", () => {
    expect(getStudioHelpCopy("he-IL").help).toBe(getStudioHelpCopy("he").help)
    expect(getStudioHelpCopy("fr_FR").help).toBe(getStudioHelpCopy("fr").help)
    expect(getStudioHelpCopy("unknown").help).toBe(getStudioHelpCopy("en").help)
  })

  it("matches canvas and inspector element IDs to the same explanation", () => {
    expect(helpTopicFromSemanticElement("answer-badge:2")).toBe("answers")
    expect(helpTopicFromSemanticElement("answer:0")).toBe("answers")
    expect(helpTopicFromSemanticElement("subtitle")).toBe("question")
    expect(helpTopicFromSemanticElement("timer")).toBe("timer")
    expect(helpTopicFromSemanticElement("media")).toBe("media")
    expect(helpTopicFromSemanticElement("background")).toBe("canvas")
  })
})
