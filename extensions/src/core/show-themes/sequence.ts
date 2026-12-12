import {
  createDefaultShowTheme,
  type SequenceThemeAssignment,
  type SequenceThemeChoice,
  type ShowThemeSelection,
  type ThemeOverrides,
} from "./selection"
import type { ApplicationCompositionPin } from "../show-library/application-composition-pin-schema"
import type { ShowThemeRegistry } from "./registry"

export interface ThemeSequenceItem {
  themeAssignment?: SequenceThemeAssignment
}

export interface ThemeSequenceDefaults {
  showTheme?: Omit<ShowThemeSelection, "overrides"> & {
    overrides?: ThemeOverrides
  }
  showComposition?: ApplicationCompositionPin
  motionKit?: string
}

export interface SequenceAppearance {
  selection: ShowThemeSelection | undefined
  composition?: ApplicationCompositionPin
}

export const hasThemeSequence = (items: readonly ThemeSequenceItem[]) =>
  items.some(
    (item) =>
      item.themeAssignment?.round !== undefined ||
      item.themeAssignment?.card !== undefined,
  )

export const themeSelectionKey = (value: { id: string; version: string }) =>
  `${value.id}@${value.version}`

export const compositionSelectionKey = (pin: ApplicationCompositionPin) =>
  JSON.stringify([
    pin.workspaceId,
    pin.documentId,
    pin.version,
    pin.digest,
    pin.rendererBuildSha256,
  ])

function choose(
  base: SequenceAppearance,
  choice: SequenceThemeChoice,
): SequenceAppearance {
  if (choice === "default") {
    return base
  }

  const game = base.selection ?? createDefaultShowTheme()
  const selection =
    themeSelectionKey(choice) === themeSelectionKey(game)
      ? game
      : {
          id: choice.id,
          version: choice.version,
          overrides: {},
          legacyPolicy: "theme-defaults" as const,
        }

  return { selection, composition: choice.composition }
}

// Portable identity resolution does not consult a bundled catalogue or grant
// execution. The authorized caller binds the returned identities to its own
// immutable registry and published composition receipts.
//
export function resolveSequenceAppearance(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
  index: number,
): SequenceAppearance {
  const base: SequenceAppearance = {
    selection: defaults?.showTheme
      ? { ...defaults.showTheme, overrides: defaults.showTheme.overrides ?? {} }
      : undefined,
    composition: defaults?.showComposition,
  }

  if (index < 0 || index >= items.length || !hasThemeSequence(items)) {
    return base
  }

  let round = base
  for (let i = 0; i <= index; i += 1) {
    const choice = items[i]?.themeAssignment?.round

    if (choice !== undefined) {
      round = choose(base, choice)
    }
  }
  const card = items[index]?.themeAssignment?.card

  return card === undefined ? round : choose(base, card)
}

export function resolveSequenceTheme(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
  index: number,
): ShowThemeSelection | undefined {
  return resolveSequenceAppearance(defaults, items, index).selection
}

// Every explicit reference, even a dormant override, must be authorized by
// the account/room owner. A portable file parser cannot know that registry.
//
export function sequenceAppearanceReferences(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
): SequenceAppearance[] {
  const base = resolveSequenceAppearance(defaults, items, -1)
  const choices = [base]
  for (const item of items) {
    for (const choice of [
      item.themeAssignment?.round,
      item.themeAssignment?.card,
    ]) {
      if (choice !== undefined) {
        choices.push(choose(base, choice))
      }
    }
  }

  return [
    ...new Map(
      choices.map((entry) => [
        JSON.stringify([
          entry.selection && themeSelectionKey(entry.selection),
          entry.composition && compositionSelectionKey(entry.composition),
        ]),
        entry,
      ]),
    ).values(),
  ]
}

export function validateThemeSequence(
  defaults: ThemeSequenceDefaults | undefined,
  items: readonly ThemeSequenceItem[],
  registry: ShowThemeRegistry,
): Array<{ index: number; scope: "round" | "card"; reason: string }> {
  const errors: Array<{
    index: number
    scope: "round" | "card"
    reason: string
  }> = []
  for (const [index, item] of items.entries()) {
    for (const scope of ["round", "card"] as const) {
      const choice = item.themeAssignment?.[scope]

      if (choice === undefined) {
        continue
      }

      const selection =
        choose(resolveSequenceAppearance(defaults, items, -1), choice)
          .selection ?? createDefaultShowTheme()

      if (!registry.get(selection.id, selection.version)) {
        errors.push({ index, scope, reason: "mixed-theme-pin-unavailable" })
      }
    }
  }

  return errors
}
