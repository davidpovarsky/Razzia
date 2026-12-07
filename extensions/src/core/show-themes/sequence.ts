import {
  createDefaultShowTheme,
  type SequenceThemeAssignment,
  type SequenceThemeChoice,
  type ShowThemeSelection,
} from "./selection"
import { showThemeRegistry } from "./registry"

export interface ThemeSequenceItem {
  themeAssignment?: SequenceThemeAssignment
}

export interface ThemeSequenceDefaults {
  showTheme?: ShowThemeSelection
  showComposition?: unknown
  motionKit?: string
}

const hasChoice = (item: ThemeSequenceItem) =>
  item.themeAssignment?.round !== undefined ||
  item.themeAssignment?.card !== undefined

/** A mixed show currently uses trusted bundled native renderers only.
 * Installed sandboxed packages/compositions have separate execution pins and
 * admission; do not grant a second package execution through a card identity.
 */
export function supportsThemeSequence(
  defaults?: ThemeSequenceDefaults,
): boolean {
  const theme = defaults?.showTheme ?? createDefaultShowTheme()
  const definition = showThemeRegistry.get(theme.id, theme.version)
  return (
    !defaults?.showComposition &&
    defaults?.motionKit !== "legacy" &&
    Boolean(definition && definition.kind !== "sandboxed-react")
  )
}

function choose(
  base: ShowThemeSelection,
  choice?: SequenceThemeChoice,
): ShowThemeSelection {
  if (!choice || choice === "default") return base
  if (choice.id === base.id && choice.version === base.version) return base
  return { ...choice, overrides: {}, legacyPolicy: "theme-defaults" }
}

/** Resolve by authored order, never by mutable game state. Seeking backwards
 * or reconnecting computes the same result; the score engine is not involved.
 */
export function resolveSequenceTheme(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
  index: number,
): ShowThemeSelection | undefined {
  const base = defaults?.showTheme
  if (index < 0 || index >= items.length || !items.some(hasChoice)) return base
  if (!supportsThemeSequence(defaults)) return base
  const game = base ?? createDefaultShowTheme()
  let round = game
  for (let i = 0; i <= index; i += 1) {
    const choice = items[i]?.themeAssignment?.round
    if (choice !== undefined) round = choose(game, choice)
  }
  const card = items[index]?.themeAssignment?.card
  return card === undefined ? round : choose(game, card)
}

/** Validate every explicit pin including currently dormant card overrides. */
export function validateThemeSequence(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
): Array<{ index: number; scope: "round" | "card"; reason: string }> {
  const errors: Array<{
    index: number
    scope: "round" | "card"
    reason: string
  }> = []
  for (const [index, item] of items.entries()) {
    for (const scope of ["round", "card"] as const) {
      const choice = item.themeAssignment?.[scope]
      if (choice === undefined) continue
      if (!supportsThemeSequence(defaults)) {
        errors.push({ index, scope, reason: "mixed-theme-base-unavailable" })
      } else if (choice !== "default") {
        const definition = showThemeRegistry.get(choice.id, choice.version)
        if (!definition || definition.kind === "sandboxed-react") {
          errors.push({ index, scope, reason: "mixed-theme-pin-unavailable" })
        }
      }
    }
  }
  return errors
}
