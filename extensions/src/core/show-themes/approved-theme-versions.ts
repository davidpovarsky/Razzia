/** Exact, compiled revisions approved from the six visual references. */
export const APPROVED_THEME_IDS = [
  "royal-quiz",
  "neon-arcade",
  "retro-tv",
  "magic-storybook",
  "sports-arena",
  "mystery-noir",
] as const

export type ApprovedThemeId = (typeof APPROVED_THEME_IDS)[number]

export const APPROVED_THEME_VERSION = "1.1.0" as const

export const FAMILY_INHERITANCE_VERSION = "1.1.0" as const

export const SCHOOL_FILES_THEME_VERSION = "1.1.0" as const

export function isApprovedThemeId(id: string): id is ApprovedThemeId {
  return (APPROVED_THEME_IDS as readonly string[]).includes(id)
}

/** Other revisions remain unknown; authored JSON cannot register a renderer. */
export function isCompiledOriginalThemeVersion(id: string, version: string) {
  if (id === "school-files") {
    return version === SCHOOL_FILES_THEME_VERSION
  }

  return (
    version === "1.0.0" ||
    (version === APPROVED_THEME_VERSION && isApprovedThemeId(id)) ||
    (id === "family-mixup" && version === FAMILY_INHERITANCE_VERSION)
  )
}

export function currentOriginalThemeVersion(id: string): string {
  if (id === "school-files") {
    return SCHOOL_FILES_THEME_VERSION
  }

  if (id === "family-mixup") {
    return FAMILY_INHERITANCE_VERSION
  }

  return isApprovedThemeId(id) ? APPROVED_THEME_VERSION : "1.0.0"
}
