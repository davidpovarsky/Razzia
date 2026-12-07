import type { OriginalThemeId } from "../../core/show-themes/original-theme-families"

/** New art is an explicit version, never a visual mutation of pinned 1.0 rooms. */
export const APPROVED_THEME_VERSION = "1.1.0"

export const APPROVED_THEME_IDS = [
  "royal-quiz",
  "neon-arcade",
  "mystery-noir",
  "sports-arena",
  "magic-storybook",
  "retro-tv",
] as const satisfies readonly OriginalThemeId[]

export type ApprovedThemeId = (typeof APPROVED_THEME_IDS)[number]

export function isApprovedTheme(
  family: OriginalThemeId,
  version: string | undefined,
): family is ApprovedThemeId {
  return (
    version === APPROVED_THEME_VERSION &&
    (APPROVED_THEME_IDS as readonly OriginalThemeId[]).includes(family)
  )
}

export const APPROVED_THEME_NAMES: Record<ApprovedThemeId, string> = {
  "royal-quiz": "Royal Quiz",
  "neon-arcade": "Neon Arcade",
  "mystery-noir": "Mystery Noir",
  "sports-arena": "Sports Arena",
  "magic-storybook": "Magic Storybook",
  "retro-tv": "Retro TV",
}
