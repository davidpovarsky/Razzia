import {
  backgroundFillSchema,
  createDefaultShowTheme,
  SHOW_THEME_SLOTS,
  type ShowThemeSelection,
} from "@razzia/extensions/core"
import type { MoodBackgroundFill } from "./mood-preset-model"

/** The explicit game-wide choice leaves role, card, scene, audio and motion edits intact. */
export function withMoodBackground(
  selection: ShowThemeSelection | undefined,
  fill: MoodBackgroundFill | null,
): ShowThemeSelection | undefined {
  if (!selection && fill === null) {
    return undefined
  }

  const selected = selection ?? createDefaultShowTheme()
  const parsed = fill === null ? null : backgroundFillSchema.parse(fill)
  let slots = { ...selected.overrides.slots }

  for (const slot of SHOW_THEME_SLOTS) {
    const current = slots[slot]

    if (parsed === null && current?.fill === undefined) {
      continue
    }

    const next = { ...current }

    if (parsed) {
      next.fill = structuredClone(parsed)
      delete next.mediaUrl
      next.inheritance =
        next.inheritance === "independent" ? "independent" : "extended"
    } else {
      delete next.fill
    }

    if (Object.keys(next).length) {
      slots[slot] = next
    } else {
      const { [slot]: _removed, ...remaining } = slots
      slots = remaining
    }
  }

  const overrides = { ...selected.overrides }

  if (Object.keys(slots).length) {
    overrides.slots = slots
  } else {
    delete overrides.slots
  }

  return { ...selected, overrides }
}
