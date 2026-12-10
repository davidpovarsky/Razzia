import type { BackgroundFill } from "../background-fill"
import type { BackgroundTreatment } from "../background-treatment"
import type { OpeningCoverLayout } from "./opening-cover-schema"
import type { ResolvedShowTheme } from "./resolve"

export interface OpeningCover {
  themeId: string
  themeVersion: string
  assetId: string
  url: string
  layout: OpeningCoverLayout
}

export interface OpeningCoverOptions {
  backgroundUrl?: string | null
  backgroundFill?: BackgroundFill
  backgroundTreatment?: BackgroundTreatment
  hasAuthoredMedia?: boolean
}

// Shared selection for catalogue, editor and native live openings.
// Explicit authoring always owns the screen ahead of the theme's artwork.
// No theme identity or latest-version lookup may override the saved pin.
//
export function resolveOpeningCover(
  theme: ResolvedShowTheme | null | undefined,
  options: OpeningCoverOptions = {},
): OpeningCover | undefined {
  const visual = theme?.slots.opening
  const layout = visual?.openingCover

  if (
    !theme ||
    !visual ||
    !layout ||
    options.hasAuthoredMedia ||
    options.backgroundFill ||
    options.backgroundTreatment ||
    visual.mediaUrl ||
    visual.fill ||
    visual.treatment ||
    (visual.inheritanceExplicit && visual.inheritance === "independent")
  ) {
    return undefined
  }

  const asset = theme.definition.assets.find(
    (candidate) =>
      candidate.id === visual.backgroundAssetId && candidate.kind === "image",
  )

  const backgroundElement = Object.hasOwn(theme.elements ?? {}, "background")
    ? theme.elements?.background
    : undefined

  if (
    !asset ||
    (options.backgroundUrl && options.backgroundUrl !== asset.url) ||
    (backgroundElement?.imageUrl && backgroundElement.imageUrl !== asset.url)
  ) {
    return undefined
  }

  return {
    themeId: theme.definition.id,
    themeVersion: theme.definition.version,
    assetId: asset.id,
    url: asset.url,
    layout,
  }
}

/** The branded intro must not paint its decorative scrim over authored media. */
export function hasAuthoredOpeningBackground(
  theme: ResolvedShowTheme | null | undefined,
  options: OpeningCoverOptions,
): boolean {
  if (options.backgroundFill || options.backgroundTreatment) {
    return true
  }

  if (!options.backgroundUrl) {
    return false
  }

  const visual = theme?.slots.opening

  if (visual?.mediaUrl) {
    return true
  }

  const declaredUrl = theme?.definition.assets.find(
    (asset) => asset.id === visual?.backgroundAssetId,
  )?.url

  return options.backgroundUrl !== declaredUrl
}
