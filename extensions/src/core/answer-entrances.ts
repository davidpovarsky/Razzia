import { z } from "zod"

/** Shared answer-card entrance presets. No artwork, colors or layout ownership. */
export const ANSWER_ENTRANCE_PRESETS = [
  "cascade-drop",
  "magnetic-flip",
  "snap-build",
] as const

export const answerEntrancePresetSchema = z.enum([
  "native",
  ...ANSWER_ENTRANCE_PRESETS,
])

export type AnswerEntrancePreset = z.infer<typeof answerEntrancePresetSchema>
export type SharedAnswerEntrancePreset =
  (typeof ANSWER_ENTRANCE_PRESETS)[number]

export const ANSWER_ENTRANCE_LIBRARY = {
  "cascade-drop": {
    name: "Cascade Drop",
    description: "Cards enter from different directions and land in sequence.",
    heName: "נחיתה מדורגת",
    heDescription: "הכרטיסים נכנסים מכיוונים שונים ונוחתים בזה אחר זה.",
    durationMs: 1000,
    staggerMs: 620,
  },
  "magnetic-flip": {
    name: "Magnetic Flip",
    description: "Cards turn into view and settle with a slight bounce.",
    heName: "היפוך מגנטי",
    heDescription: "הכרטיסים נפתחים בסיבוב ומתייצבים.",
    durationMs: 840,
    staggerMs: 380,
  },
  "snap-build": {
    name: "Snap Build",
    description: "Each card opens from its number, then reveals its content.",
    heName: "פתיחה מהמספר",
    heDescription: "כל כרטיס נפתח מהמספר שלו וחושף את התוכן.",
    durationMs: 1100,
    staggerMs: 460,
  },
} as const satisfies Record<
  SharedAnswerEntrancePreset,
  {
    name: string
    description: string
    heName: string
    heDescription: string
    durationMs: number
    staggerMs: number
  }
>

/** Engine defaults are additive to published theme manifests, preserving old
 * exact version pins. An authored manifest or explicit selection may override. */
export function defaultAnswerEntrance(
  themeId: string,
  declared?: AnswerEntrancePreset,
): AnswerEntrancePreset {
  return declared ?? (themeId === "family-mixup" ? "cascade-drop" : "native")
}

export function isSharedAnswerEntrance(
  preset: AnswerEntrancePreset | undefined,
): preset is SharedAnswerEntrancePreset {
  return preset !== undefined && preset !== "native"
}
