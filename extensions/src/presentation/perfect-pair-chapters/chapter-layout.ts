import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import {
  PERFECT_PAIR_CHAPTER_VERSION,
  perfectPairChapterArt,
  type PerfectPairChapterArt,
} from "../../core/show-themes/perfect-pair-chapter-art"

function sameAsset(
  actual: string,
  expected: string,
  baseUrl?: string,
): boolean {
  if (actual === expected) return true
  if (!baseUrl) return false
  try {
    return new URL(actual, baseUrl).href === new URL(expected, baseUrl).href
  } catch {
    return false
  }
}

/** Choose composition only from the admitted exact variant and painted source.
 * Raw rejected/inherited overrides cannot suppress valid resolved artwork.
 * No scene-ID, card position, title matching, or second background painter.
 */
export function resolvePerfectPairChapterLayout({
  theme,
  slot,
  backgroundUrl,
  hasFillOrTreatment = false,
  hasAuthoredMedia = false,
  assetBaseUrl,
}: {
  theme: ResolvedShowTheme
  slot: ShowThemeSlotId
  backgroundUrl?: string | null
  hasFillOrTreatment?: boolean
  hasAuthoredMedia?: boolean
  assetBaseUrl?: string
}): PerfectPairChapterArt | undefined {
  if (
    theme.definition.id !== "perfect-pair" ||
    theme.definition.version !== PERFECT_PAIR_CHAPTER_VERSION ||
    theme.definition.kind !== "declarative" ||
    theme.definition.rendererId !== "tadazz-classic-stage" ||
    slot !== "interlude" ||
    hasFillOrTreatment ||
    hasAuthoredMedia ||
    !backgroundUrl
  )
    return undefined

  const background = theme.elements?.background
  if (
    background?.imageUrl ||
    background?.backgroundColor ||
    background?.hidden ||
    (background?.opacity !== undefined && background.opacity !== 1) ||
    (background?.width !== undefined && background.width !== 100) ||
    background?.offsetX ||
    background?.offsetY ||
    background?.rotation ||
    background?.borderRadius
  )
    return undefined

  const visual = theme.slots[slot]
  if (
    visual.mediaUrl ||
    visual.fill ||
    visual.treatment ||
    visual.inheritance === "independent"
  )
    return undefined

  const chapter = perfectPairChapterArt.find(
    (item) => item.variantId === visual.id,
  )
  if (!chapter || visual.backgroundAssetId !== chapter.asset.id)
    return undefined
  const asset = theme.definition.assets.find(
    (item) => item.id === chapter.asset.id,
  )
  if (
    asset?.kind !== "image" ||
    asset.sha256 !== chapter.asset.sha256 ||
    asset.bytes !== chapter.asset.bytes ||
    !sameAsset(asset.url, chapter.asset.url, assetBaseUrl) ||
    !sameAsset(backgroundUrl, asset.url, assetBaseUrl)
  )
    return undefined
  return chapter
}
