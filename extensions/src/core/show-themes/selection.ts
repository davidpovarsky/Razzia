import { themeVersionSchema } from "./version"
import { applicationCompositionPinSchema } from "../show-library/application-composition-pin-schema"
import { backgroundFillSchema } from "../background-fill"
import { backgroundTreatmentSchema } from "../background-treatment"
import { z } from "zod"
import { answerEntrancePresetSchema } from "../answer-entrances"
import { STAGE_ANIMATION_PRESETS } from "../stage-animation-presets"
import { readPublicPackageMediaPath } from "../packages/publication-paths"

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

export { themeVersionSchema } from "./version"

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

  if (readPublicPackageMediaPath(value)) {
    return true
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

/** Existing native entrance catalogue plus the two historical element effects. */
export const THEME_ELEMENT_EFFECTS = [
  ...STAGE_ANIMATION_PRESETS,
  "scale",
  "float",
] as const

const customElementEffectIdSchema = z
  .string()
  .regex(/^custom-[a-zA-Z0-9_-]{1,60}$/u)

export const themeElementEffectSchema = z.union([
  z.enum(THEME_ELEMENT_EFFECTS),
  customElementEffectIdSchema,
])

export type ThemeElementEffect = z.infer<typeof themeElementEffectSchema>

export const themeElementEffectLabelKeys: Record<
  (typeof THEME_ELEMENT_EFFECTS)[number],
  string
> = {
  none: "None",
  fade: "Fade",
  "slide-up": "Slide up",
  "slide-side": "Slide sideways",
  "zoom-soft": "Soft zoom",
  spotlight: "Spotlight",
  curtain: "Curtain",
  "pop-bounce": "Pop bounce",
  "wobble-settle": "Wobble",
  cascade: "Cascade",
  "fan-flip": "Fan flip",
  "wipe-ripple": "Ripple wipe",
  scale: "Scale",
  float: "Float",
}

const hebrewEffectLabels: Record<
  (typeof THEME_ELEMENT_EFFECTS)[number],
  string
> = {
  none: "ללא אפקט",
  fade: "הופעה",
  scale: "גדילה",
  float: "ריחוף",
  "slide-up": "החלקה מעלה",
  "slide-side": "החלקה הצידה",
  "zoom-soft": "זום עדין",
  spotlight: "זרקור",
  curtain: "וילון",
  "pop-bounce": "קפיצה",
  "wobble-settle": "נדנוד",
  cascade: "מפל",
  "fan-flip": "היפוך",
  "wipe-ripple": "גל חשיפה",
}

export function themeElementEffectLabel(
  id: string,
  he: boolean,
  element?: ThemeEditableElement,
): string {
  const custom = element?.customEffects?.find((effect) => effect.id === id)

  if (custom) {
    return (he && custom.label.he) || custom.label.en
  }

  const labels: Readonly<Partial<Record<string, string>>> = he
    ? hebrewEffectLabels
    : themeElementEffectLabelKeys

  return labels[id] ?? id
}

const frame = z.strictObject({
  opacity: z.number().min(0).max(1).default(1),
  scale: z.number().min(0.2).max(2).default(1),
  rotation: z.number().min(-180).max(180).default(0),
  x: z.number().min(-100).max(100).default(0),
  y: z.number().min(-100).max(100).default(0),
})

export const customThemeEffectSchema = z.strictObject({
  id: customElementEffectIdSchema,
  label: z.strictObject({
    en: z.string().trim().min(1).max(100),
    he: z.string().trim().min(1).max(100).optional(),
  }),
  durationMs: z.number().int().min(250).max(10000),
  easing: z.enum(["linear", "ease-in", "ease-out", "ease-in-out"]),
  loop: z.boolean(),
  from: frame,
  to: frame,
})

export type CustomThemeEffect = z.infer<typeof customThemeEffectSchema>

export const themeEditablePropertySchema = z.enum([
  "imageUrl",
  "effect",
  "effectDurationMs",
  "hidden",
  "rotation",
  "width",
  "opacity",
  "offsetX",
  "offsetY",
  "color",
  "backgroundColor",
  "fontSize",
  "fontWeight",
  "textAlign",
  "borderRadius",
])

export const dynamicThemeElementIdSchema = z
  .string()
  .regex(/^theme:[a-zA-Z0-9_-]{1,80}$/u)

export const themeEditableElementSchema = z
  .strictObject({
    id: dynamicThemeElementIdSchema,
    label: z.strictObject({
      en: z.string().min(1).max(120),
      he: z.string().min(1).max(120).optional(),
    }),
    properties: z
      .array(themeEditablePropertySchema)
      .min(1)
      .max(themeEditablePropertySchema.options.length)
      .refine((v) => new Set(v).size === v.length),
    locked: z.boolean().optional(),
    effects: z
      .array(themeElementEffectSchema)
      .min(1)
      .max(32)
      .refine((items) => new Set(items).size === items.length)
      .optional(),
    customEffects: z
      .array(customThemeEffectSchema)
      .max(16)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
      )
      .optional(),
    defaultEffect: themeElementEffectSchema.optional(),
    defaultEffectDurationMs: z.number().int().min(250).max(10000).optional(),
    // Optional data-only decoration, rendered by the shared cinematic stage.
    placement: z
      .strictObject({
        assetId: z
          .string()
          .regex(/^[a-zA-Z0-9._-]{1,160}$/u)
          .optional(),
        imageUrl: z
          .string()
          .regex(/^\/media\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|gif|avif)$/iu)
          .optional(),
        slots: z
          .array(z.enum(SHOW_THEME_SLOTS))
          .min(1)
          .max(SHOW_THEME_SLOTS.length),
        roles: z.array(z.enum(SHOW_THEME_ROLES)).min(1).max(3).optional(),
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
        width: z.number().min(1).max(100),
        height: z.number().min(1).max(100),
      })
      .refine(
        (p) =>
          p.x + p.width <= 100 &&
          p.y + p.height <= 100 &&
          Boolean(p.assetId) !== Boolean(p.imageUrl),
      )
      .optional(),
  })
  .refine(
    (item) => item.properties.includes("effect") === Boolean(item.effects),
    {
      message: "Editable effects require an explicit allowed effect list",
    },
  )
  .refine((item) => {
    const effects = new Set<string>([
      ...THEME_ELEMENT_EFFECTS,
      ...(item.customEffects ?? []).map((effect) => effect.id),
    ])

    return (
      (item.effects ?? []).every((effect) => effects.has(effect)) &&
      (!item.defaultEffect || effects.has(item.defaultEffect)) &&
      (!item.properties.includes("effectDurationMs") ||
        item.properties.includes("effect"))
    )
  }, "Unknown element effect or incompatible duration control")

export const themeEditableElementsSchema = z
  .array(themeEditableElementSchema)
  .max(64)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
  )

export type ThemeEditableElement = z.infer<typeof themeEditableElementSchema>

/** Typed authoring values shared by Studio, preview and the live stage. No raw CSS. */
export const themeElementStyleSchema = z.strictObject({
  imageUrl: themeAssetUrlSchema.optional(),
  effect: themeElementEffectSchema.optional(),
  effectDurationMs: z.number().int().min(250).max(10000).optional(),
  hidden: z.boolean().optional(),
  rotation: z.number().min(-180).max(180).optional(),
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

export function allowedThemeElementStyle(
  id: string,
  style: ThemeElementStyle,
  declaration?: ThemeEditableElement,
): ThemeElementStyle {
  const parsed = themeElementStyleSchema.safeParse(style)

  if (!parsed.success) {
    return {}
  }

  const values = parsed.data

  if (!id.startsWith("theme:")) {
    const {
      imageUrl: _image,
      effect: _effect,
      effectDurationMs: _duration,
      hidden: _hidden,
      rotation: _rotation,
      ...legacy
    } = values

    return legacy
  }

  if (!declaration || declaration.id !== id || declaration.locked) {
    return {}
  }

  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) =>
        declaration.properties.includes(
          key as z.infer<typeof themeEditablePropertySchema>,
        ) &&
        (key !== "effect" ||
          declaration.effects?.includes(
            value as z.infer<typeof themeElementEffectSchema>,
          )),
    ),
  )
}

const elementStyles = z
  .record(
    z
      .string()
      .regex(
        /^(title|subtitle|timer|answers|media|background|results|leaderboard|animation|answer:[0-9]{1,2}|answer-badge:[0-9]{1,2}|overlay:[a-zA-Z0-9_-]{1,80}|theme:[a-zA-Z0-9_-]{1,80})$/u,
      ),
    themeElementStyleSchema,
  )
  .refine(
    (value) => Object.keys(value).length <= 128,
    "Too many element overrides",
  )

const roleSelection = z.strictObject({
  answerEntrance: answerEntrancePresetSchema.optional(),
  elements: elementStyles.optional(),
  slots: slotSelections.optional(),
  audio: audioSelections.optional(),
})

export const themeOverridesSchema = z.strictObject({
  answerEntrance: answerEntrancePresetSchema.optional(),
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
    if (section === "motion" && slots.includes("answerCards")) {
      delete group.answerEntrance
    }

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

/** Version-pinned identities only: media and overrides remain on the existing scoped contract. */
export const sequenceThemeChoiceSchema = z.union([
  z.literal("default"),
  showThemeSelectionSchema
    .pick({ id: true, version: true })
    .extend({ composition: applicationCompositionPinSchema.optional() }),
])

export const sequenceThemeAssignmentSchema = z.strictObject({
  round: sequenceThemeChoiceSchema.optional(),
  card: sequenceThemeChoiceSchema.optional(),
})

export type SequenceThemeChoice = z.infer<typeof sequenceThemeChoiceSchema>

export type SequenceThemeAssignment = z.infer<
  typeof sequenceThemeAssignmentSchema
>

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
