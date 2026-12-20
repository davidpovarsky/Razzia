export const PERFECT_PAIR_THEME_VERSION = "1.2.0"

export function isPerfectPairTheme(
  theme?: { id: string; version: string } | null,
) {
  return (
    theme?.id === "perfect-pair" && theme.version === PERFECT_PAIR_THEME_VERSION
  )
}
