import { describe, expect, it } from "vitest"
import { showThemeRegistry, showThemeText } from "../../../core"
import { themeCatalogText } from "@razzia/web/features/quizz/components/studio/theme-catalog-copy"
import { compileFullShowPreviewTimeline } from "../../../core/show-library/full-show-preview-timeline"
import { resolveSequenceTheme } from "../../../core/show-themes/sequence"
import {
  filterThemeDesigns,
  isBundledTheme,
  THEME_PREVIEW_PHASES,
  themePreviewModel,
} from "./studio-theme-preview-model"

const definitions = showThemeRegistry.listLatest()

describe("exact theme catalogue previews", () => {
  it("retains literal characters in an authored theme name", () => {
    const name = "Family $&"
    for (const locale of ["en", "he"]) {
      expect(themeCatalogText(locale, "useTitle", { name })).toContain(name)
    }
  })

  it("finds designs by their localized names and exact versions", () => {
    const definition = showThemeRegistry.get("the-big-12", "1.1.0")

    if (!definition) {
      throw new Error("The approved Big 12 definition is required")
    }

    const localizedName = showThemeText(
      definition,
      definition.nameKey,
      "he",
      (key) => key,
    )
    expect(
      filterThemeDesigns(
        [definition],
        { search: localizedName, source: "all" },
        () => localizedName,
      ),
    ).toEqual([definition])
    expect(
      filterThemeDesigns(
        [definition],
        { search: definition.version, source: "all" },
        () => localizedName,
      ),
    ).toEqual([definition])
    expect(
      filterThemeDesigns(
        [definition],
        { search: "unrelated customer game", source: "all" },
        () => localizedName,
      ),
    ).toEqual([])
  })

  it("finds the official Class Files brand without changing its registered design", () => {
    const school = showThemeRegistry.get("school-files", "1.1.0")

    if (!school) {
      throw new Error("The approved School Files definition is required")
    }

    const label = (definition: typeof school) =>
      showThemeText(definition, definition.nameKey, "en", (key) => key)

    expect(label(school)).toBe("School Files")
    expect(
      filterThemeDesigns(
        definitions,
        { search: "Class Files", source: "all" },
        label,
      ),
    ).toEqual([school])
    expect(school.id).toBe("school-files")
    expect(school.version).toBe("1.1.0")
    expect(label(school)).toBe("School Files")
  })

  it("keeps an installed version distinct from the bundled family", () => {
    const original = showThemeRegistry.classic()
    const installed = { ...original, version: "19.0.0" }
    const available = [original, installed]
    expect(isBundledTheme(original)).toBe(true)
    expect(isBundledTheme(installed)).toBe(false)
    expect(
      filterThemeDesigns(
        available,
        { search: "", source: "included" },
        () => "",
      ),
    ).toEqual([original])
    expect(
      filterThemeDesigns(
        available,
        { search: "", source: "installed" },
        () => "",
      ),
    ).toEqual([installed])
  })

  it("previews every offered stage with its exact theme binding", () => {
    for (const definition of definitions) {
      const model = themePreviewModel(
        definition,
        "Theme preview",
        "How will your question look?",
      )
      for (const phase of THEME_PREVIEW_PHASES) {
        const sample = model.forPhase(phase)
        const chapter = compileFullShowPreviewTimeline(sample.show)[
          sample.chapterIndex
        ]
        expect(
          chapter,
          `${definition.id}@${definition.version} ${phase}`,
        ).toBeDefined()
        const effective = resolveSequenceTheme(
          sample.show.defaults,
          sample.show.cards,
          chapter.cardIndex,
        )
        expect(effective).toMatchObject({
          id: definition.id,
          version: definition.version,
        })
      }
    }
  })

  it("does not borrow the public cover/content of a different installed version", () => {
    const definition = { ...showThemeRegistry.classic(), version: "19.0.0" }
    const model = themePreviewModel(
      definition,
      "My installed design",
      "My read-only sample",
    )
    for (const phase of THEME_PREVIEW_PHASES) {
      const sample = model.forPhase(phase)
      expect(sample.source).toBe("readonly-theme-sample")
      expect(sample.show.defaults?.showTheme).toEqual({
        id: definition.id,
        version: "19.0.0",
        overrides: {},
      })
      expect(sample.show.title).toBe("My installed design")
    }
  })
})
