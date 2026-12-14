import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type {
  ShowThemeSlotId,
  ThemeElementStyle,
} from "../../core/show-themes/selection"
import type { TadazzV4Data } from "../tadazz-v4/types"

export const BIG12_STAR_LIST_ART = {
  url: "/tadazz-show/celebrations/the-big-12/1.2.0/star-list-trophy.png",
  width: 1180,
  height: 1333,
  sha256: "eff7814d4dcd4fe7c1de4ca7da2d4d12b6083a5122977bb5f1907a724ee4714b",
} as const

/** Reconstructed blank ribbon; the existing live heading remains native text. */
export const BIG12_STAR_LIST_RIBBON = {
  url: "/tadazz-show/celebrations/the-big-12/1.3.0/star-list-ribbon.png",
  width: 2163,
  height: 727,
  sha256: "cb0d3108fa0ad25e291949d4a4b2987ce71cbb039bfc5188b3043f03cdd21b8b",
  /** Measured visible alpha bounds; exclude the generated transparent padding. */
  content: { x: 40, y: 135, width: 2079, height: 436 },
  /** Broad blank face inside the real pixels, not the full PNG rectangle. */
  title: { x: 330, y: 215, width: 1500, height: 215 },
} as const

interface StarListOptions {
  visualSlot?: ShowThemeSlotId
  /** Actual renderer document.baseURI; never guess a local origin during SSR. */
  assetBaseUrl?: string
}

function sameAsset(
  first: string | null | undefined,
  second: string | undefined,
  baseUrl: string | undefined,
): boolean {
  if (!first || !second) {
    return false
  }

  if (first === second) {
    return true
  }

  try {
    // Preserve origin, query and fragment. A foreign same-path image is custom.
    return new URL(first, baseUrl).href === new URL(second, baseUrl).href
  } catch {
    return false
  }
}

function changesLayout(style: ThemeElementStyle | undefined): boolean {
  return Boolean(
    style?.imageUrl ||
    style?.hidden ||
    (style?.width !== undefined && style.width !== 100) ||
    style?.offsetX ||
    style?.offsetY ||
    style?.rotation,
  )
}

/** Decorate the effective native Star List, preserving authored media/layout. */
export function usesBig12StarListArt(
  theme: ResolvedShowTheme | null | undefined,
  data: TadazzV4Data,
  { visualSlot = "leaderboard", assetBaseUrl }: StarListOptions = {},
): boolean {
  if (
    theme?.definition.id !== "the-big-12" ||
    theme.definition.kind !== "declarative" ||
    theme.definition.rendererId !== "tadazz-classic-stage" ||
    visualSlot !== "leaderboard" ||
    data.revealFromRank !== 5 ||
    !data.teams?.length
  ) {
    return false
  }

  const slot = theme.slots.leaderboard
  const spec = theme.definition.slots.leaderboard
  const original = spec.variants.find(
    (variant) => variant.id === spec.defaultVariantId,
  )
  const assetUrl = (id: string | undefined) =>
    theme.definition.assets.find(
      (asset) => asset.id === id && asset.kind === "image",
    )?.url
  const defaultUrl = assetUrl(original?.backgroundAssetId)
  const selectedUrl = assetUrl(slot.backgroundAssetId)
  const background = theme.elements?.background
  const leaderboard = theme.elements?.leaderboard

  // Read resolved values only. Rejected raw choices and explicit inherited
  // defaults must not suppress the original composition. Native typography
  // keeps its !important authoring precedence without removing the trophy.
  const authoredLayout = Boolean(
    changesLayout(background) ||
    background?.backgroundColor ||
    (background?.opacity !== undefined && background.opacity !== 1) ||
    background?.borderRadius ||
    changesLayout(theme.elements?.title) ||
    changesLayout(leaderboard) ||
    leaderboard?.backgroundColor,
  )
  const authoredBackdrop = Boolean(
    slot.inheritance === "independent" ||
    slot.fill ||
    slot.treatment ||
    (slot.fit && slot.fit !== "cover") ||
    (slot.mediaUrl && !sameAsset(slot.mediaUrl, defaultUrl, assetBaseUrl)) ||
    data.backgroundFill ||
    data.backgroundTreatment ||
    (data.backgroundFit && data.backgroundFit !== "cover") ||
    (data.backgroundPosition && data.backgroundPosition !== "center") ||
    data.backgroundOverlayOpacity,
  )
  const changedDeclaredComposition =
    !original ||
    slot.rendererId !== original.rendererId ||
    slot.mediaAssetId !== original.mediaAssetId ||
    slot.logoAssetId !== original.logoAssetId ||
    slot.overlayAssetId !== original.overlayAssetId

  return (
    !authoredLayout &&
    !authoredBackdrop &&
    !changedDeclaredComposition &&
    sameAsset(selectedUrl, defaultUrl, assetBaseUrl) &&
    (!data.backgroundUrl ||
      sameAsset(data.backgroundUrl, selectedUrl, assetBaseUrl))
  )
}
