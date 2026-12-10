import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../show-authoring-convert"
import { tadaShowV1Schema } from "../show-authoring-schema"
import {
  celebrationGame,
  celebrationShow,
} from "../show-library/celebration-games"
import { showThemeDefinitionSchema, SHOW_THEME_LOCALES } from "./definition"
import { openingCoverLayoutSchema } from "./opening-cover-schema"
import {
  PERFECT_PAIR_CHAPTER_VERSION,
  perfectPairChapterArt,
  perfectPairChapterScope,
} from "./perfect-pair-chapter-art"
import { createPerfectPairChapterTheme } from "./perfect-pair-chapters"
import { showThemeRegistry } from "./registry"

const game = celebrationGame("perfect-pair")!

describe("Perfect Pair original chapter revision", () => {
  it("appends an exact 1.2 definition without mutating the saved 1.1 definition", () => {
    const previous = showThemeRegistry.get("perfect-pair", "1.1.0")!
    const before = structuredClone(previous)
    const next = createPerfectPairChapterTheme(previous)
    expect(previous).toEqual(before)
    expect(showThemeDefinitionSchema.safeParse(next).success).toBe(true)
    expect(
      showThemeRegistry.get("perfect-pair", PERFECT_PAIR_CHAPTER_VERSION),
    ).toEqual(next)
    expect(
      Object.isFrozen(
        showThemeRegistry.get("perfect-pair", PERFECT_PAIR_CHAPTER_VERSION),
      ),
    ).toBe(true)

    const restored = structuredClone(next)
    restored.version = previous.version
    restored.provenance = previous.provenance
    const ids = new Set(
      perfectPairChapterArt.map((chapter) => chapter.asset.id),
    )
    restored.assets = restored.assets.filter((asset) => !ids.has(asset.id))
    const variants = new Set(
      perfectPairChapterArt.map((chapter) => chapter.variantId),
    )
    restored.slots.interlude.variants =
      restored.slots.interlude.variants.filter(
        (variant) => !variants.has(variant.id),
      )
    for (const locale of SHOW_THEME_LOCALES) {
      for (const chapter of perfectPairChapterArt) {
        delete restored.localizations![locale]![chapter.labelKey]
      }
    }
    // This covers every legacy field, including opening art, poster, typography,
    // permissions, default slots, audio and choreography, not only selected ones.
    expect(restored).toEqual(previous)
    expect(showThemeRegistry.get("perfect-pair", "1.0.0")).toBeDefined()
    expect(() =>
      createPerfectPairChapterTheme(
        showThemeRegistry.get("perfect-pair", "1.0.0")!,
      ),
    ).toThrow("exact 1.1.0")
  })

  it("retains only full-size Round 1 and 4 sources with original-size pinned derivatives", () => {
    expect(perfectPairChapterArt.map((chapter) => chapter.round)).toEqual([
      1, 4,
    ])
    const theme = showThemeRegistry.get(
      "perfect-pair",
      PERFECT_PAIR_CHAPTER_VERSION,
    )!
    for (const chapter of perfectPairChapterArt) {
      const asset = theme.assets.find((item) => item.id === chapter.asset.id)!
      const bytes = readFileSync(
        join(import.meta.dirname, "../../../../packages/web/public", asset.url),
      )
      expect(bytes.byteLength).toBe(asset.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        asset.sha256,
      )
      expect(bytes.subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      )
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
        1672, 941,
      ])
      expect([chapter.asset.width, chapter.asset.height]).toEqual([1672, 941])
      expect(asset.provenance).toContain("not a pixel-identical original")
      expect(asset.provenance).toContain(chapter.asset.sourceSha256)
      for (const area of [
        chapter.title,
        chapter.subtitle,
        chapter.eyebrow?.area,
      ].filter(Boolean)) {
        expect(
          openingCoverLayoutSchema.safeParse({
            fallbackColor: "#123c2c",
            title: area,
          }).success,
        ).toBe(true)
      }
      const variant = theme.slots.interlude.variants.find(
        (item) => item.id === chapter.variantId,
      )!
      expect(variant.backgroundAssetId).toBe(asset.id)
      expect(variant.rendererId).toBe("classic-interlude")
      expect(variant).not.toHaveProperty("openingCover")
      expect(variant).not.toHaveProperty("inheritance")
      for (const locale of SHOW_THEME_LOCALES) {
        expect(
          theme.localizations?.[locale]?.[variant.labelKey]?.trim(),
        ).toBeTruthy()
      }
    }
    expect(perfectPairChapterScope(2)).toBeUndefined()
    expect(perfectPairChapterScope(3)).toBeUndefined()
    expect(perfectPairChapterScope(0)).toBeUndefined()
    expect(perfectPairChapterScope(5)).toBeUndefined()
  })

  it("changes only new Perfect Pair selection and its two intentional chapter choices", () => {
    const show = tadaShowV1Schema.parse(celebrationShow(game))
    expect(show.defaults?.showTheme).toMatchObject({
      id: "perfect-pair",
      version: "1.2.0",
    })
    const themed = show.cards.filter((card) => card.themeOverrides)
    expect(themed.map((card) => card.key)).toEqual(["round-1", "round-4"])
    for (const chapter of perfectPairChapterArt) {
      const card = themed.find((item) => item.key === `round-${chapter.round}`)!
      expect(card.kind).toBe("transition")
      expect(card.themeOverrides).toEqual(
        perfectPairChapterScope(chapter.round),
      )
      expect(card).not.toHaveProperty("background")
    }
    const questions = show.cards.filter(
      (card) => card.kind === "quiz" || card.kind === "survey",
    )
    expect(questions.map((card) => card.question)).toEqual(game.questions)
    const instructions = show.cards.find((card) => card.key === "how-to-play")
    expect(instructions).toMatchObject({
      kind: "animation",
      preset: "phone-instructions",
    })
    expect(instructions).not.toHaveProperty("title")
    const birthday = celebrationShow(celebrationGame("birthday-spotlight")!)
    expect(birthday.defaults?.showTheme?.version).toBe("1.1.0")
    expect(birthday.cards.every((card) => !card.themeOverrides)).toBe(true)
  })

  it("preserves registered chapter identity through real native IDs and authored reopen", () => {
    const show = celebrationShow(game)
    for (const [index, card] of show.cards.entries()) {
      if (card.kind === "transition" && card.themeOverrides) {
        // A user can rename both title and card key without losing the selected art.
        card.key = `customer-section-${index}`
        card.title = `כותרת אישית לפרק ${index}`
        card.description = "Personal wording remains editable."
      }
    }
    const compiled = authoredShowToNativeBundleDraft(
      show,
      "b0000000-0000-4000-8000-000000000012",
    )
    expect(compiled.ok, JSON.stringify(compiled.diagnostics)).toBe(true)
    if (!compiled.ok || !compiled.bundleDraft)
      throw new Error("Native conversion failed")
    const reopened = tadaShowV1Schema.parse(
      nativeBundleToAuthoredShow(compiled.bundleDraft),
    )
    expect(reopened.defaults?.showTheme).toEqual(
      tadaShowV1Schema.parse(show).defaults?.showTheme,
    )
    const before = show.cards
      .filter((card) => card.kind === "transition")
      .filter((card) => card.themeOverrides)
    const after = reopened.cards
      .filter((card) => card.kind === "transition")
      .filter((card) => card.themeOverrides)
    expect(after).toHaveLength(2)
    for (const [index, card] of after.entries()) {
      expect(card.key).not.toBe(before[index].key)
      expect(card).toMatchObject({
        kind: "transition",
        title: before[index].title,
        description: before[index].description,
        themeOverrides: before[index].themeOverrides,
      })
      expect(card.background).toBeUndefined()
    }
    expect(compiled.bundleDraft.quizz.questions).toHaveLength(20)
  })

  it("preserves explicit customer chapter backgrounds through the native roundtrip", () => {
    const show = celebrationShow(game)
    const card = show.cards.find((item) => item.key === "round-1")!
    card.background = {
      url: "/media/customer-chapter.webp",
      fit: "contain",
      position: "top",
      treatment: { brightness: 0.8 },
    }
    const compiled = authoredShowToNativeBundleDraft(
      show,
      "b0000000-0000-4000-8000-000000000013",
    )
    expect(compiled.ok, JSON.stringify(compiled.diagnostics)).toBe(true)
    if (!compiled.ok || !compiled.bundleDraft)
      throw new Error("Native conversion failed")
    const reopened = nativeBundleToAuthoredShow(compiled.bundleDraft)
    const chapter = reopened.cards.find(
      (item) =>
        item.themeOverrides?.overrides.slots?.interlude?.variantId ===
        perfectPairChapterArt[0].variantId,
    )!
    expect(chapter.background).toEqual(card.background)
    expect(chapter.themeOverrides).toEqual(card.themeOverrides)
  })
})
