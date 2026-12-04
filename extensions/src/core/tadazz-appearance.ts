import type { BackgroundFill } from "./background-fill"
import type { BackgroundTreatment } from "./background-treatment"
import { z } from "zod"
import { isSafeMediaUrl, safeMediaUrlSchema } from "./media"
import {
  resolveEffectiveCardBackground,
  type BackgroundPosition,
  type CardBackgroundOverride,
} from "./card-appearance"

/** Entirely opt-in. Absence of settings preserves the original Razzia background. */
export const tadazzShowBackgroundSchema = z
  .strictObject({
    mode: z.enum(["original", "animated", "static"]).default("original"),
    staticUrl: safeMediaUrlSchema.optional(),
    intensity: z.number().min(0).max(1.5).default(1),
    paused: z.boolean().default(false),
    fit: z.enum(["cover", "contain"]).default("cover"),
  })
  .superRefine((settings, ctx) => {
    if (settings.mode === "static" && !settings.staticUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["staticUrl"],
        message: "A static background requires a safe media URL",
      })
    }
  })

export type TadazzShowBackground = z.infer<typeof tadazzShowBackgroundSchema>

export interface TadazzBackdropState {
  source: "original" | "card" | "cinema" | "tadazz" | "static"
  url?: string
  animate: boolean
  intensity: number
  fit: "cover" | "contain"
  position: BackgroundPosition
  overlayOpacity: number
  treatment?: BackgroundTreatment
  fill?: BackgroundFill
}

/** Order is critical: cinematic full-screen > per-card background > show opt-in > legacy. */
export function resolveTadazzStageBackground(input: {
  settings?: TadazzShowBackground | null
  cardBackground?: CardBackgroundOverride | null
  fullScreenVideo?: boolean
  reducedMotion?: boolean
  imageReady?: boolean
  originalUrl?: string
  tadazzImageUrl?: string
}): TadazzBackdropState {
  const { settings, cardBackground, originalUrl, tadazzImageUrl } = input
  const original: TadazzBackdropState = {
    source: "original",
    url: originalUrl,
    fit: "cover",
    position: "center",
    overlayOpacity: 0,
    intensity: 0,
    animate: false,
  }

  if (input.fullScreenVideo) {
    return { ...original, source: "cinema", url: undefined }
  }

  const effectiveCard = resolveEffectiveCardBackground(cardBackground)

  if (
    effectiveCard.mode === "card" &&
    (effectiveCard.url || effectiveCard.fill)
  ) {
    return {
      source: "card",
      url: effectiveCard.url,
      ...(effectiveCard.fill ? { fill: effectiveCard.fill } : {}),
      fit: effectiveCard.fit,
      position: effectiveCard.position,
      overlayOpacity: effectiveCard.overlayOpacity,
      ...(effectiveCard.treatment
        ? { treatment: effectiveCard.treatment }
        : {}),
      intensity: 0,
      animate: false,
    }
  }

  if (!settings || settings.mode === "original") {
    return original
  }

  if (settings.mode === "static") {
    return settings.staticUrl && isSafeMediaUrl(settings.staticUrl)
      ? {
          source: "static",
          url: settings.staticUrl,
          fit: settings.fit,
          position: "center",
          overlayOpacity: 0,
          intensity: 0,
          animate: false,
        }
      : original
  }

  if (input.imageReady === false || !tadazzImageUrl) {
    return original
  }

  return {
    source: "tadazz",
    url: tadazzImageUrl,
    fit: settings.fit,
    position: "center",
    overlayOpacity: 0,
    intensity: settings.intensity,
    animate: !input.reducedMotion && !settings.paused && settings.intensity > 0,
  }
}
