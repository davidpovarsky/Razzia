import { backgroundFillSchema } from "../background-fill"
import { backgroundTreatmentSchema } from "../background-treatment"
import { z } from "zod"

export const SHOW_THEME_SLOTS = [
  "firstPaint",
  "opening",
  "lobby",
  "question",
  "answerCards",
  "voting",
  "timer",
  "voteLock",
  "resultsReveal",
  "leaderboard",
  "rankUpdate",
  "zzTransition",
  "interlude",
  "closing",
  "personalResult",
] as const

export const SHOW_THEME_AUDIO_EVENTS = [
  "opening",
  "lobby",
  "showQuestion",
  "answersMusic",
  "answerSelected",
  "answerSubmitted",
  "timerWarning",
  "timerExpired",
  "voteLocked",
  "revealResults",
  "leaderboard",
  "zzTransition",
  "podium1",
  "podium2",
  "podium3",
  "closing",
] as const

export const SHOW_THEME_ROLES = ["manager", "player", "spectator"] as const

export type ShowThemeSlotId = (typeof SHOW_THEME_SLOTS)[number]

export type ShowThemeAudioEvent = (typeof SHOW_THEME_AUDIO_EVENTS)[number]

export type ShowThemeRole = (typeof SHOW_THEME_ROLES)[number]

export const themeIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,79}$/u)

export const themeVersionSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u)

const identifier = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._-]+$/u)

/** A bundled path is trusted only inside explicit asset roots, with no encoded traversal. */
export function isSafeThemeAssetUrl(value: string): boolean {
  // oxlint-disable-next-line no-control-regex -- Control characters are explicitly rejected in persisted URLs.
  if (value.length > 2048 || /[\\\s\u0000-\u001f]/u.test(value)) {
    return false
  }

  if (/^\/(media|sounds|tadazz-show)\/[A-Za-z0-9_@./-]+$/u.test(value)) {
    return value
      .split("/")
      .slice(1)
      .every((part) => part !== "" && part !== "." && part !== "..")
  }

  try {
    const parsed = new URL(value)

    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.hash
    )
  } catch {
    return false
  }
}

export const themeAssetUrlSchema = z
  .string()
  .refine(isSafeThemeAssetUrl, "Invalid theme asset URL")

/** Visual composition only. The game clock, score, audio and transport are unchanged. */
export const themeInheritanceSchema = z.enum([
  "inherited",
  "extended",
  "independent",
])

export type ThemeInheritance = z.infer<typeof themeInheritanceSchema>

const visualSelection = z
  .strictObject({
    inheritance: themeInheritanceSchema.optional(),
    variantId: identifier.optional(),
    mediaUrl: themeAssetUrlSchema.optional(),
    fit: z.enum(["cover", "contain"]).optional(),
    treatment: backgroundTreatmentSchema.optional(),
    fill: backgroundFillSchema.optional(),
  })
  .refine((value) => !(value.mediaUrl && value.fill), {
    message: "A visual selection cannot contain both an image and a color fill",
  })
const audioSelection = z.strictObject({
  variantId: identifier.optional(),
  mediaUrl: themeAssetUrlSchema.optional(),
  muted: z.boolean().optional(),
  volume: z.number().min(0).max(1).optional(),
})
const slotSelections = z.partialRecord(
  z.enum(SHOW_THEME_SLOTS),
  visualSelection,
)
const audioSelections = z.partialRecord(
  z.enum(SHOW_THEME_AUDIO_EVENTS),
  audioSelection,
)

/** Typed authoring values shared by Studio, preview and the live stage. No raw CSS. */
export const themeElementStyleSchema = z.strictObject({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/u)
    .optional(),
  backgroundColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/u)
    .optional(),
  fontSize: z.number().min(10).max(180).optional(),
  fontWeight: z.enum(["400", "500", "600", "700", "800", "900"]).optional(),
  textAlign: z.enum(["start", "center", "end"]).optional(),
  borderRadius: z.number().min(0).max(80).optional(),
  opacity: z.number().min(0.1).max(1).optional(),
  width: z.number().min(10).max(100).optional(),
  offsetX: z.number().min(-40).max(40).optional(),
  offsetY: z.number().min(-40).max(40).optional(),
})

export type ThemeElementStyle = z.infer<typeof themeElementStyleSchema>

const elementStyles = z
  .record(
    z
      .string()
      .regex(
        /^(title|subtitle|timer|answers|media|background|results|leaderboard|animation|answer:[0-9]{1,2}|answer-badge:[0-9]{1,2}|overlay:[a-zA-Z0-9_-]{1,80})$/u,
      ),
    themeElementStyleSchema,
  )
  .refine(
    (value) => Object.keys(value).length <= 128,
    "Too many element overrides",
  )

const roleSelection = z.strictObject({
  elements: elementStyles.optional(),
  slots: slotSelections.optional(),
  audio: audioSelections.optional(),
})

export const themeOverridesSchema = z.strictObject({
  elements: elementStyles.optional(),
  slots: slotSelections.optional(),
  audio: audioSelections.optional(),
  roles: z.partialRecord(z.enum(SHOW_THEME_ROLES), roleSelection).optional(),
})

export type ThemeOverrides = z.infer<typeof themeOverridesSchema>

export function resetThemeSection(
  overrides: ThemeOverrides,
  {
    section,
    slots,
    events,
  }: {
    section: "audio" | "background" | "motion"
    slots: readonly ShowThemeSlotId[]
    events: readonly ShowThemeAudioEvent[]
  },
): ThemeOverrides {
  const next = structuredClone(overrides)
  for (const group of [next, ...Object.values(next.roles ?? {})]) {
    if (section === "audio") {
      group.audio = Object.fromEntries(
        Object.entries(group.audio ?? {}).filter(
          ([event]) => !events.includes(event as ShowThemeAudioEvent),
        ),
      )
    } else {
      for (const slot of slots) {
        const value = group.slots?.[slot]

        if (!value) {
          continue
        }

        if (section === "motion") {
          delete value.variantId
        } else {
          delete value.mediaUrl
          delete value.fill
          delete value.fit
          delete value.treatment
          delete value.inheritance
        }
      }
    }
  }

  return next
}

const scopeSnapshot = z.strictObject({
  themeId: themeIdSchema,
  themeVersion: themeVersionSchema,
  overrides: themeOverridesSchema,
})

export const scopedThemeOverridesSchema = scopeSnapshot.extend({
  history: z.array(scopeSnapshot).max(32).optional(),
})

export type ScopedThemeOverrides = z.infer<typeof scopedThemeOverridesSchema>

/** Archive incompatible local edits; never reinterpret a foreign variant or evict edits silently. */
export function updateScopedTheme(
  previous: ScopedThemeOverrides | undefined,
  selection: { id: string; version: string },
  overrides: ThemeOverrides,
): ScopedThemeOverrides {
  const matches = (item: { themeId: string; themeVersion: string }) =>
    item.themeId === selection.id && item.themeVersion === selection.version
  const history = (previous?.history ?? []).filter((item) => !matches(item))

  if (previous && !matches(previous)) {
    const { history: _history, ...snapshot } = previous
    const index = history.findIndex(
      (item) =>
        item.themeId === snapshot.themeId &&
        item.themeVersion === snapshot.themeVersion,
    )

    if (index >= 0) {
      history[index] = snapshot
    } else {
      if (history.length >= 32) {
        throw new Error("Theme scope archive is full")
      }

      history.push(snapshot)
    }
  }

  return {
    themeId: selection.id,
    themeVersion: selection.version,
    overrides,
    ...(history.length ? { history } : {}),
  }
}

export function savedThemeScope(
  previous: ScopedThemeOverrides | undefined,
  selection: { id: string; version: string },
): ThemeOverrides {
  if (
    previous?.themeId === selection.id &&
    previous.themeVersion === selection.version
  ) {
    return previous.overrides
  }

  return (
    previous?.history?.find(
      (item) =>
        item.themeId === selection.id &&
        item.themeVersion === selection.version,
    )?.overrides ?? {}
  )
}

export const showThemeSelectionSchema = z.strictObject({
  id: themeIdSchema,
  version: themeVersionSchema,
  overrides: themeOverridesSchema.default({}),
  legacyPolicy: z.enum(["preserve-saved", "theme-defaults"]).optional(),
})

export type ShowThemeSelection = z.infer<typeof showThemeSelectionSchema>

export const CLASSIC_THEME_ID = "tadazz-classic"

export const CLASSIC_THEME_VERSION = "1.0.0"

export const createDefaultShowTheme = (): ShowThemeSelection => ({
  id: CLASSIC_THEME_ID,
  version: CLASSIC_THEME_VERSION,
  overrides: {},
})

/** Explicit archived rollback is honored only if no modern theme was selected. */
export function isLegacyShowRollback(defaults: unknown): boolean {
  if (!defaults || typeof defaults !== "object") {
    return false
  }

  const value = defaults as { motionKit?: unknown; showTheme?: unknown }

  return value.motionKit === "legacy" && value.showTheme === undefined
}
