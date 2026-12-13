import { createContext, useContext, useId, useLayoutEffect } from "react"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type {
  ShowThemeSlotId,
  ThemeElementStyle,
} from "../../core/show-themes/selection"
import type { TadazzV4Data } from "./types"

export interface NativeStageLayout {
  portrait: boolean
  width: number
  height: number
  scale: number
}

export const CANONICAL_STAGE_LAYOUT: NativeStageLayout = {
  portrait: false,
  width: 1920,
  height: 1080,
  scale: 1,
}

/** Native geometry uses the local untransformed viewport, including editor hosts. */
export function resolveNativeStageLayout(
  viewportWidth: number,
  viewportHeight: number,
  enabled: boolean,
): NativeStageLayout {
  const valid =
    Number.isFinite(viewportWidth) &&
    Number.isFinite(viewportHeight) &&
    viewportWidth > 0 &&
    viewportHeight > 0
  const portrait =
    valid && enabled && viewportWidth <= 700 && viewportHeight >= viewportWidth
  const width = portrait ? 960 : 1920
  const height = portrait ? (width * viewportHeight) / viewportWidth : 1080
  const scale = valid
    ? Math.min(viewportWidth / width, viewportHeight / height)
    : 0.0001

  return { portrait, width, height, scale: Math.max(0.0001, scale) }
}

function changesGeometry(style: ThemeElementStyle | undefined): boolean {
  return Boolean(
    style?.imageUrl ||
    style?.hidden ||
    (style?.width !== undefined && style.width !== 100) ||
    style?.offsetX ||
    style?.offsetY ||
    style?.rotation,
  )
}

function sameAsset(
  first: string | null | undefined,
  second: string | undefined,
  assetBaseUrl?: string,
): boolean {
  if (first === second || (!first && !second)) {
    return true
  }

  if (!first || !second) {
    return false
  }

  try {
    return (
      new URL(first, assetBaseUrl).href === new URL(second, assetBaseUrl).href
    )
  } catch {
    return false
  }
}

/**
 * Opt in only to the known native composition. Resolved typography remains
 * editable; custom artwork, authored geometry and independent scenes retain
 * their existing canvas. Rejected/stale raw selections do not disable a scene.
 */
export function supportsNativeStagePortrait(
  theme: ResolvedShowTheme | null | undefined,
  visualSlot: ShowThemeSlotId,
  {
    data = {},
    assetBaseUrl,
  }: { data?: TadazzV4Data; assetBaseUrl?: string } = {},
): boolean {
  if (!theme) {
    return false
  }

  const nativeQuestionSlot = [
    "question",
    "answerCards",
    "voting",
    "voteLock",
    "resultsReveal",
  ].includes(visualSlot)
  const celebration =
    theme.definition.kind === "declarative" &&
    theme.definition.rendererId === "tadazz-classic-stage" &&
    (["perfect-pair", "birthday-spotlight"].includes(theme.definition.id) ||
      (theme.definition.id === "through-the-years" &&
        theme.definition.version === "1.1.0" &&
        nativeQuestionSlot) ||
      (theme.definition.id === "the-big-12" &&
        (visualSlot === "interlude" ||
          (theme.definition.version === "1.1.0" &&
            [
              "question",
              "answerCards",
              "voting",
              "voteLock",
              "resultsReveal",
            ].includes(visualSlot)) ||
          (visualSlot === "leaderboard" &&
            data.revealFromRank === 5 &&
            Boolean(data.teams?.length)))))
  const royalFinale =
    theme.definition.id === "royal-quiz" &&
    theme.definition.version === "1.1.0" &&
    theme.definition.kind === "code-backed" &&
    theme.definition.rendererId === "tadazz-original-stage" &&
    visualSlot === "closing"

  if (!celebration && !royalFinale) {
    return false
  }

  const slot = theme.slots[visualSlot]
  const spec = theme.definition.slots[visualSlot]
  const original = spec.variants.find(
    (variant) => variant.id === spec.defaultVariantId,
  )

  if (!original) {
    return false
  }

  const assetUrl = (id: string | undefined) =>
    theme.definition.assets.find(
      (asset) => asset.id === id && asset.kind === "image",
    )?.url
  const defaultUrl = assetUrl(original.backgroundAssetId)
  const selectedUrl = assetUrl(slot.backgroundAssetId)
  const background = theme.elements?.background
  const customGeometry = Object.values(theme.elements ?? {}).some(
    changesGeometry,
  )
  const customBackground = Boolean(
    background?.backgroundColor ||
    (background?.opacity !== undefined && background.opacity !== 1) ||
    background?.borderRadius ||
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

  return (
    !customGeometry &&
    !customBackground &&
    slot.rendererId === original.rendererId &&
    slot.mediaAssetId === original.mediaAssetId &&
    slot.logoAssetId === original.logoAssetId &&
    slot.overlayAssetId === original.overlayAssetId &&
    sameAsset(selectedUrl, defaultUrl, assetBaseUrl) &&
    (!data.backgroundUrl ||
      sameAsset(data.backgroundUrl, selectedUrl, assetBaseUrl))
  )
}

export type NativeStageCapability =
  | "perfect-pair-instructions"
  | "big12-interlude"
  | "big12-star-list"
  | "royal-winner"

export type RegisterNativeStageCapability = (
  instanceId: string,
  capability: NativeStageCapability,
) => () => void

const NativeStageLayoutContext = createContext(CANONICAL_STAGE_LAYOUT)
const NativeStageCapabilityContext =
  createContext<RegisterNativeStageCapability>(() => () => undefined)

export const NativeStageLayoutProvider = NativeStageLayoutContext.Provider

export const NativeStageCapabilityProvider =
  NativeStageCapabilityContext.Provider

export function useNativeStageLayout(): NativeStageLayout {
  return useContext(NativeStageLayoutContext)
}

/** Registration is instance-scoped and removed when that actual scene unmounts. */
export function useNativeStageCapability(
  capability: NativeStageCapability,
  enabled = true,
): void {
  const register = useContext(NativeStageCapabilityContext)
  const instanceId = useId()
  useLayoutEffect(
    () => (enabled ? register(instanceId, capability) : undefined),
    [capability, enabled, instanceId, register],
  )
}
