import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import classic from "./classic.manifest.json" with { type: "json" }
import { bundledGalleryThemes } from "./bundled-gallery-themes"
import { schoolFilesTheme } from "./school-files-theme"
import { showThemeRegistry } from "./registry"
import { resolveShowTheme } from "./resolve"
import {
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_ROLES,
  updateScopedTheme,
} from "./selection"
import { SHOW_THEME_LOCALES, showThemeDefinitionSchema } from "./definition"
import {
  currentOriginalThemeVersion,
  isCompiledOriginalThemeVersion,
} from "./approved-theme-versions"
import { getPublicDemo } from "../show-library/public-demo-catalogue"

describe("School Files original archive revision", () => {
  it("registers the exact new native revision for every existing role and locale", () => {
    expect(
      showThemeRegistry
        .listLatest()
        .find((theme) => theme.id === "school-files")?.version,
    ).toBe("1.1.0")
    expect(currentOriginalThemeVersion("school-files")).toBe("1.1.0")
    expect(schoolFilesTheme.rendererId).toBe("tadazz-original-stage")
    expect(schoolFilesTheme.tokens.background).toBe("#1d1730")
    expect(schoolFilesTheme.tokens.palette.cream).toBe("#fff7e9")
    for (const locale of SHOW_THEME_LOCALES) {
      expect(
        schoolFilesTheme.localizations?.[locale]?.[schoolFilesTheme.nameKey],
        locale,
      ).toBeTruthy()
    }
    for (const role of SHOW_THEME_ROLES) {
      const result = resolveShowTheme({
        selection: { id: "school-files", version: "1.1.0", overrides: {} },
        role,
      })
      expect(result.diagnostics, role).toEqual([])
      expect(result.definition.id).toBe("school-files")
      expect(result.definition.version).toBe("1.1.0")
    }
  })

  it("retains the historical 1.0.0 definition and explicit personalized pin", () => {
    const historical = bundledGalleryThemes.find(
      (theme) => theme.id === "school-files",
    )
    expect(historical).toBeDefined()
    expect(showThemeRegistry.get("school-files", "1.0.0")).toEqual(historical)
    const selection = { id: "school-files", version: "1.0.0", overrides: {} }
    const scope = updateScopedTheme(undefined, selection, {
      slots: {
        question: {
          mediaUrl: "https://example.invalid/owned-background.png",
          fit: "contain",
          inheritance: "extended",
        },
      },
    })
    const before = structuredClone({ selection, scope })
    const resolved = resolveShowTheme({ selection, scope, role: "manager" })
    expect(resolved.definition).toEqual(historical)
    expect(resolved.slots.question.mediaUrl).toBe(
      "https://example.invalid/owned-background.png",
    )
    expect(resolved.slots.question.fit).toBe("contain")
    expect({ selection, scope }).toEqual(before)
  })

  it("does not permit JSON to opt an uncompiled revision into native rendering", () => {
    expect(isCompiledOriginalThemeVersion("school-files", "1.1.0")).toBe(true)
    for (const version of ["1.0.0", "1.1.1", "2.0.0"]) {
      expect(isCompiledOriginalThemeVersion("school-files", version)).toBe(
        false,
      )
      expect(
        showThemeDefinitionSchema.safeParse({ ...schoolFilesTheme, version })
          .success,
      ).toBe(false)
    }
  })

  it("retains all current platform music and choreography policies", () => {
    for (const event of SHOW_THEME_AUDIO_EVENTS) {
      const actual = structuredClone(schoolFilesTheme.audioEvents[event])
      actual.defaultVariantId = actual.defaultVariantId.replace(
        /^school-files\./u,
        "tadazz-classic.",
      )
      for (const variant of actual.variants) {
        variant.id = variant.id.replace(/^school-files\./u, "tadazz-classic.")
      }
      expect(actual, event).toEqual(classic.audioEvents[event])
    }
    const cues = structuredClone(schoolFilesTheme.choreographyCues)
    for (const cue of Object.values(cues)) {
      cue.variantId = cue.variantId.replace(
        /^school-files\./u,
        "tadazz-classic.",
      )
    }
    expect(cues).toEqual(classic.choreographyCues)
    expect(
      schoolFilesTheme.assets
        .filter((asset) => asset.id.startsWith("school-files."))
        .every((asset) => asset.kind === "image"),
    ).toBe(true)
  })

  it("uses the exact owner-authorized unbranded original backdrop", () => {
    const bytes = readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../packages/web/public/tadazz-show/school-files/archive-backdrop.png",
      ),
    )
    expect(bytes.length).toBe(5007)
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      "0a8f09d3db4843b73d5410ef7c515011953d041212a70b118f9fdb5aa07334e6",
    )
    const poster = readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../packages/web/public/tadazz-show/school-files/poster.png",
      ),
    )
    expect(poster.length).toBe(390819)
    expect(createHash("sha256").update(poster).digest("hex")).toBe(
      "3c2631627a501fb901de89e0ee4c3fce84b5059cba1e1670d8ed37df3f27508d",
    )
    expect(poster.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    expect([poster.readUInt32BE(16), poster.readUInt32BE(20)]).toEqual([
      1280, 720,
    ])
    expect(schoolFilesTheme.posterAssetId).toBe("school-files.poster")
    expect(
      schoolFilesTheme.assets.find(
        (asset) => asset.id === "school-files.poster",
      ),
    ).toMatchObject({
      kind: "image",
      url: "/tadazz-show/school-files/poster.png",
      rights: "owner-authorized",
      preload: "slot",
      bytes: 390819,
      sha256:
        "3c2631627a501fb901de89e0ee4c3fce84b5059cba1e1670d8ed37df3f27508d",
    })
    const paths = schoolFilesTheme.assets.map((asset) => asset.url).join("\n")
    expect(paths).not.toMatch(
      /bms-wordmark|memory-files-poster|bms-memory-files|scottbuckley|incompetech/u,
    )
  })

  it("keeps the approved eight public questions, answers, keys, scores and timers", () => {
    const demo = getPublicDemo("classroom")

    if (!demo) {
      throw new Error(
        "The existing public School Files game must remain available",
      )
    }

    const questions = demo.show.cards.filter(
      (card) => card.kind === "quiz" || card.kind === "survey",
    )
    expect(
      questions.map((card) => [
        card.key,
        card.question,
        card.answers.map((answer) => answer.text),
        card.correctAnswers,
      ]),
    ).toEqual([
      ["maths", "What is 8 × 6?", ["42", "46", "48", "56"], [3]],
      [
        "language",
        "Which word is an adjective?",
        ["Jump", "Quickly", "Bright", "Pencil"],
        [3],
      ],
      [
        "science",
        "What do plants absorb through their roots?",
        ["Sunlight", "Water", "Clouds", "Moonlight"],
        [2],
      ],
      [
        "geometry",
        "How many degrees are there in a right angle?",
        ["45", "90", "180", "360"],
        [2],
      ],
      [
        "fractions",
        "Which fraction is equal to one half?",
        ["2/4", "1/4", "3/4", "4/4"],
        [1],
      ],
      [
        "science-sky",
        "Which object orbits Earth?",
        ["The Sun", "Mars", "The Moon", "Venus"],
        [3],
      ],
      [
        "time",
        "How many minutes are there in an hour and a half?",
        ["60", "75", "90", "120"],
        [3],
      ],
      [
        "reflection",
        "Which discovery would you like to explore next?",
        [
          "Space and planets",
          "Animals and nature",
          "Numbers and puzzles",
          "Stories and imagination",
        ],
        [],
      ],
    ])
    expect(
      questions.map((card) => [card.timeSeconds, card.maxPoints, card.penalty]),
    ).toEqual([
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 1000, 0],
      [25, 0, 0],
    ])
    expect(demo.metadata.title).toBe("School Files")
    expect(demo.metadata.questionCount).toBe(8)
    expect(demo.metadata.coverUrl).toBe("/tadazz-show/school-files/poster.png")
    expect(demo.show.defaults?.showTheme).toEqual({
      id: "school-files",
      version: "1.1.0",
      overrides: {},
    })
    expect(demo.show.cards.map((card) => card.key)).toEqual([
      "welcome",
      "maths",
      "language",
      "science",
      "geometry",
      "halfway",
      "fractions",
      "science-sky",
      "time",
      "reflection",
      "final-scores",
      "thank-you",
    ])
    expect(demo.show.cards[0]).toMatchObject({
      kind: "opening",
      title: "Class Files",
      durationMs: 4000,
      advance: "auto",
    })
  })
})
