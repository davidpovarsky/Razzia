import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { ShowThemeScope } from "../show-themes/context"
import { OriginalThemeScene } from "./OriginalThemeScene"
import { APPROVED_THEME_IDS } from "./approved-theme-contract"
import type { OriginalThemeId } from "../../core/show-themes/original-theme-families"
import type { TadazzV4Data, TadazzV4Scene } from "../tadazz-v4/types"
import { FivePictureAnswersV4 } from "../tadazz-v4/components"

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: "he", fallbackLng: "en", resources: {} })
})
const sample: TadazzV4Data = {
  questionKey: "stable-question",
  question: "מה בוחרים?",
  number: 3,
  totalQuestions: 8,
  answers: [
    { title: "תשובה ראשונה" },
    { title: "תשובה שנייה" },
    { title: "תשובה שלישית" },
  ],
  seconds: 30,
  remainingSeconds: 30,
  counts: [1, 5, 2],
  mode: "quiz",
  solutions: [1],
  title: "כותרת המסך",
  subtitle: "תיאור המסך",
}
function render(family: OriginalThemeId, scene: TadazzV4Scene, data = sample) {
  const theme = resolveShowTheme({
    selection: {
      id: family,
      version: family === "family-mixup" ? "1.0.0" : "1.1.0",
      overrides: {},
    },
    role: "manager",
  })

  return renderToString(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        ShowThemeScope,
        { theme },
        createElement(OriginalThemeScene, { family, scene, data }),
      ),
    ),
  )
}

describe("Studio semantic selection uses authored identities", () => {
  it.each([...APPROVED_THEME_IDS, "family-mixup"] as OriginalThemeId[])(
    "selects live title, timer and original answer indices in %s",
    (family) => {
      const html = render(family, "countdown")
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain('data-studio-element="timer"')
      expect(html).toContain('data-studio-element="answers"')
      for (const index of [0, 1, 2]) {
        expect(html).toContain(`data-studio-element="answer:${index}"`)
        expect(html).toContain(`data-studio-element="answer-badge:${index}"`)
        expect(html).toContain(sample.answers![index].title)
      }
      expect(html).not.toContain('data-studio-element="answer:3"')
    },
  )

  it.each([...APPROVED_THEME_IDS, "family-mixup"] as OriginalThemeId[])(
    "keeps runtime recap values read-only in %s",
    (family) => {
      const html = render(family, "round-recap", {
        ...sample,
        winners: sample.answers,
      })
      expect(html).toContain('data-studio-element="results"')
      expect(html).not.toContain('data-studio-element="answer:')
    },
  )

  it("also marks Classic recap entries as results rather than current answers", () => {
    const html = renderToString(
      createElement(FivePictureAnswersV4, {
        data: { ...sample, winners: sample.answers },
        recap: true,
      }),
    )
    expect(html).toContain('data-studio-element="results"')
    expect(html).not.toContain('data-studio-element="answer:')
  })
})
