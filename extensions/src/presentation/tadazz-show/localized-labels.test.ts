import { describe, expect, it } from "vitest"
import { PRESENTATION_LOCALES } from "../../core/presentation-language"
import manifest from "../../core/show-themes/razzia.manifest.json" with { type: "json" }
import { showThemeDefinitionSchema } from "../../core/show-themes/definition"
import { showThemeRegistry } from "../../core/show-themes/registry"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { createLocalizedStageLabels, createLocalizedV4Labels } from "./labels"

describe("shared semantic presentation labels", () => {
  it.each(PRESENTATION_LOCALES)(
    "uses the same keys and translations for the live stage and preview in %s",
    (locale) => {
      const preview = previewNativeLabels(locale)
      const translate = (
        key: string,
        fallback: string,
        vars?: Record<string, unknown>,
      ) => preview.i18n.t(key, { defaultValue: fallback, ...vars })
      const live = createLocalizedStageLabels(locale, translate)
      const liveV4 = createLocalizedV4Labels(locale, translate)
      expect(liveV4).toEqual(preview.v4Labels)
      expect(live.questionReady).toBe(preview.labels.questionReady)
      expect(live.streak).toBe(preview.i18n.t("game:streak"))
      expect(live.points(1234)).toBe(preview.labels.points(1234))
      expect(live.roundLabel({ round: 2, number: 3, totalQuestions: 12 })).toBe(
        preview.labels.roundLabel({ round: 2, number: 3, totalQuestions: 12 }),
      )
      for (const value of Object.values(liveV4) as string[]) {
        expect(value.trim()).not.toBe("")
        expect(value).not.toMatch(/^(?:extensions:|tadazzShow\.|v4\.)|\{\{/u)
      }
    },
  )
  const definitions = showThemeRegistry.list()
  it.each(PRESENTATION_LOCALES)(
    `resolves the shared labels for all ${definitions.length} registered theme versions in %s`,
    (locale) => {
      expect(definitions.length).toBeGreaterThan(0)
      for (const theme of definitions) {
        const preview = previewNativeLabels(locale, theme)
        const labels = [
          ...(Object.values(preview.v4Labels) as string[]),
          preview.labels.questionReady,
          preview.labels.answerChoices,
          preview.labels.streak,
          preview.labels.points(1234),
          preview.labels.roundLabel({
            round: 2,
            number: 3,
            totalQuestions: 12,
          }),
        ]
        for (const label of labels) {
          expect(label.trim(), `${theme.id}@${theme.version}`).not.toBe("")
          expect(label).not.toMatch(/^(?:extensions:|tadazzShow\.|v4\.)|\{\{/u)
        }
      }
    },
  )
  it("allows exact-language theme presentation copy without inheriting English into Hebrew", () => {
    const theme = showThemeDefinitionSchema.parse({
      ...manifest,
      localizations: {
        ...manifest.localizations,
        en: {
          ...manifest.localizations.en,
          "tadazzShow.votingOpen": "START VOTING NOW",
          "tadazzShow.v4.questionLabel": "CHALLENGE",
        },
        he: {
          ...manifest.localizations.he,
          "tadazzShow.votingOpen": "ההצבעה החלה",
          "tadazzShow.v4.questionLabel": "{{bad}}",
          "tadazzShow.points": "OVERRIDE {{score}}",
        },
      },
    })
    const he = previewNativeLabels("he", theme)
    const en = previewNativeLabels("en", theme)
    expect(he.labels.votingOpen).toBe("ההצבעה החלה")
    expect(he.v4Labels.votingOpen).toBe("ההצבעה החלה")
    expect(en.labels.votingOpen).toBe("START VOTING NOW")
    expect(en.v4Labels.questionLabel).toBe("CHALLENGE")
    expect(he.v4Labels.questionLabel).toBe(
      previewNativeLabels("he").v4Labels.questionLabel,
    )
    expect(he.labels.points(13)).toBe(
      previewNativeLabels("he").labels.points(13),
    )
    expect(previewNativeLabels("fr", theme).labels.votingOpen).toBe(
      previewNativeLabels("fr").labels.votingOpen,
    )
  })
})
