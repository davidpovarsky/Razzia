import artwork from "./approved-theme-assets.json" with { type: "json" }
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "./definition"
import { bundledOriginalThemes } from "./original-themes"
import {
  APPROVED_THEME_VERSION,
  isApprovedThemeId,
  type ApprovedThemeId,
} from "./approved-theme-versions"

interface ApprovedArtworkAsset {
  family: ApprovedThemeId
  name: "backdrop" | "poster" | "logo"
  url: string
  sha256: string
  bytes: number
  provenance: string
}

/** New immutable revisions; legacy definitions and their assets are untouched. */
function makeApprovedTheme(previous: ShowThemeDefinition): ShowThemeDefinition {
  const theme = structuredClone(previous)
  const assets = (artwork as readonly ApprovedArtworkAsset[]).filter(
    (asset) => asset.family === theme.id,
  )
  theme.version = APPROVED_THEME_VERSION
  theme.provenance =
    "First-party Tadazz stage revision authored from the six owner-approved gameshow references, 29 November 2026. Original live React layouts and Motion choreography; image-generated stage artwork with no baked question, answer, timer, player or score data. Legacy 1.0.0 definitions, asset URLs and room pins are retained."
  // Shared intro and instrumental recordings retain their exact original pins.
  theme.assets = theme.assets.filter(
    (asset) =>
      ![`${theme.id}.backdrop`, `${theme.id}.poster`].includes(asset.id),
  )
  theme.assets.push(
    ...assets.map((asset) => ({
      id: `${theme.id}.approved.${asset.name}`,
      url: asset.url,
      kind: "image" as const,
      sha256: asset.sha256,
      bytes: asset.bytes,
      rights: "owner-authorized" as const,
      provenance: asset.provenance,
      preload:
        asset.name === "backdrop" ? ("critical" as const) : ("slot" as const),
    })),
  )
  const backdrop = `${theme.id}.approved.backdrop`
  theme.posterAssetId = `${theme.id}.approved.poster`
  theme.adapterAssets.questionBackdrop = backdrop
  theme.adapterAssets.showBackdrop = backdrop

  if (assets.some((asset) => asset.name === "logo")) {
    theme.adapterAssets.brandLogo = `${theme.id}.approved.logo`
  }

  for (const slot of Object.values(theme.slots)) {
    for (const variant of slot.variants) {
      if (variant.backgroundAssetId === `${theme.id}.backdrop`) {
        variant.backgroundAssetId = backdrop
      }
    }
  }

  return showThemeDefinitionSchema.parse(theme)
}

export const bundledApprovedThemes = Object.freeze(
  bundledOriginalThemes
    .filter((theme) => isApprovedThemeId(theme.id))
    .map(makeApprovedTheme),
)
