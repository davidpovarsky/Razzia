import {
  showThemeDefinitionSchema,
  SHOW_THEME_LOCALES,
  type ShowThemeDefinition,
} from "./definition"
import {
  PERFECT_PAIR_CHAPTER_VERSION,
  perfectPairChapterArt,
} from "./perfect-pair-chapter-art"

/** Append a new immutable revision; never mutate the existing 1.0/1.1 objects. */
export function createPerfectPairChapterTheme(
  previous: ShowThemeDefinition,
): ShowThemeDefinition {
  if (previous.id !== "perfect-pair" || previous.version !== "1.1.0") {
    throw new Error("Perfect Pair chapters require the exact 1.1.0 definition")
  }
  const theme = structuredClone(previous)
  theme.version = PERFECT_PAIR_CHAPTER_VERSION
  theme.provenance =
    "Perfect Pair native chapter revision from full-size owner-provided original references. Title-free generated derivatives and source provenance are retained. Existing 1.1 opening, cover, audio and other slots remain unchanged."
  for (const chapter of perfectPairChapterArt) {
    theme.assets.push({
      id: chapter.asset.id,
      url: chapter.asset.url,
      kind: "image",
      sha256: chapter.asset.sha256,
      bytes: chapter.asset.bytes,
      rights: "owner-authorized",
      provenance:
        "Title-free generated derivative of the full-size original chapter. Source SHA-256: " +
        chapter.asset.sourceSha256 +
        ". Only dynamic lettering was requested for removal; not a pixel-identical original.",
      preload: "slot",
    })
    theme.slots.interlude.variants.push({
      id: chapter.variantId,
      labelKey: chapter.labelKey,
      rendererId: "classic-interlude",
      backgroundAssetId: chapter.asset.id,
    })
    for (const locale of SHOW_THEME_LOCALES) {
      const labels = theme.localizations?.[locale]
      if (!labels)
        throw new Error("Missing Perfect Pair chapter locale: " + locale)
      labels[chapter.labelKey] = chapter.labels[locale]
    }
  }
  return showThemeDefinitionSchema.parse(theme)
}
