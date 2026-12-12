import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import type { TadazzV4Data } from "../tadazz-v4/types"

export type InstructionBackdropData = Pick<
  TadazzV4Data,
  | "backgroundUrl"
  | "backgroundFit"
  | "backgroundPosition"
  | "backgroundOverlayOpacity"
  | "backgroundFill"
  | "backgroundTreatment"
>

export interface InstructionBackdropOptions {
  theme?: ResolvedShowTheme | null
  data?: InstructionBackdropData
  /** The stage context wins; native phone-instructions otherwise uses lobby. */
  visualSlot?: ShowThemeSlotId
  /** The renderer's document.baseURI, when available. Never infer its origin. */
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
    // Keep origin, query and fragment identity. A foreign URL with the same
    // pathname is authored media, not the local declared theme asset.
    return new URL(first, baseUrl).href === new URL(second, baseUrl).href
  } catch {
    // SSR without a document base cannot identify mixed relative/absolute URLs.
    return false
  }
}

/** Decides only our decorative layer. Native stage backdrop/treatment stays owner. */
export function resolveInstructionBackdrop({
  theme,
  data = {},
  visualSlot = "lobby",
  assetBaseUrl,
}: InstructionBackdropOptions): {
  useOriginalBackdrop: boolean
  headingInk: string
} {
  const visual = theme?.slots[visualSlot]
  const spec = theme?.definition.slots[visualSlot]
  const defaultVariant = spec?.variants.find(
    (variant) => variant.id === spec.defaultVariantId,
  )
  const assetUrl = (id: string | undefined) =>
    theme?.definition.assets.find(
      (asset) => asset.id === id && asset.kind === "image",
    )?.url
  const declaredUrl = assetUrl(visual?.backgroundAssetId)
  const defaultUrl = assetUrl(defaultVariant?.backgroundAssetId)
  const background = theme?.elements?.background
  const authoredElement = Boolean(
    background?.imageUrl ||
    background?.backgroundColor ||
    background?.hidden ||
    (background?.opacity !== undefined && background.opacity !== 1) ||
    (background?.width !== undefined && background.width !== 100) ||
    background?.offsetX ||
    background?.offsetY ||
    background?.rotation ||
    background?.borderRadius,
  )
  const authoredPresentation = Boolean(
    Boolean(data.backgroundFill) ||
    Boolean(data.backgroundTreatment) ||
    (data.backgroundFit && data.backgroundFit !== "cover") ||
    (data.backgroundPosition && data.backgroundPosition !== "center") ||
    data.backgroundOverlayOpacity ||
    visual?.mediaUrl ||
    visual?.fill ||
    visual?.treatment ||
    (visual?.fit && visual.fit !== "cover") ||
    visual?.inheritance === "independent" ||
    authoredElement,
  )
  const declaredDefault = theme
    ? theme.definition.id === "perfect-pair" &&
      sameAsset(declaredUrl, defaultUrl, assetBaseUrl)
    : !data.backgroundUrl
  const sourceIsDefault =
    !data.backgroundUrl ||
    sameAsset(data.backgroundUrl, declaredUrl, assetBaseUrl)
  const useOriginalBackdrop =
    declaredDefault && sourceIsDefault && !authoredPresentation

  return {
    useOriginalBackdrop,
    // Match the foreground used by StageBackdropV4's automatic contrast layer
    // on authored surfaces. Explicit title CSS retains its existing precedence.
    headingInk: useOriginalBackdrop
      ? "#123923"
      : (theme?.definition.tokens.foreground ?? "#fff9ef"),
  }
}
