import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { TadazzV4Data } from "../tadazz-v4/types"

export const BIG12_STAR_LIST_ART = {
  url: "/tadazz-show/celebrations/the-big-12/1.2.0/star-list-trophy.png",
  width: 1180,
  height: 1333,
  sha256: "eff7814d4dcd4fe7c1de4ca7da2d4d12b6083a5122977bb5f1907a724ee4714b",
} as const

/** Preserve authored scenes; the new prop belongs only to the default Star List. */
export function usesBig12StarListArt(
  theme: ResolvedShowTheme | null | undefined,
  data: TadazzV4Data,
): boolean {
  if (
    !theme ||
    theme.definition.id !== "the-big-12" ||
    theme.definition.kind !== "declarative" ||
    theme.definition.rendererId !== "tadazz-classic-stage" ||
    data.revealFromRank !== 5 ||
    !data.teams?.length
  ) {
    return false
  }

  const slot = theme.slots.leaderboard
  if (
    slot.inheritance === "independent" ||
    slot.mediaUrl ||
    slot.fill ||
    slot.treatment ||
    data.backgroundFill ||
    data.backgroundTreatment
  ) {
    return false
  }

  // Show-wide, role-specific and card-specific customization keep their current
  // native composition, including an explicitly chosen variant or typography.
  const overrides = [
    theme.requested.overrides,
    theme.requested.overrides.roles?.[theme.role],
    theme.scopeOverrides,
    theme.scopeOverrides.roles?.[theme.role],
  ]
  if (
    overrides.some(
      (value) =>
        Object.keys(value?.slots?.leaderboard ?? {}).length > 0 ||
        Object.keys(value?.elements?.leaderboard ?? {}).length > 0 ||
        Object.keys(value?.elements?.title ?? {}).length > 0,
    )
  ) {
    return false
  }

  const backdrop = theme.definition.assets.find(
    (asset) => asset.id === theme.definition.adapterAssets.showBackdrop,
  )
  return Boolean(
    backdrop &&
    slot.backgroundAssetId === backdrop.id &&
    (!data.backgroundUrl || data.backgroundUrl === backdrop.url),
  )
}
