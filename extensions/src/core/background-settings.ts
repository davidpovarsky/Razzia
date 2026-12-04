import { z } from "zod"
import { backgroundFillSchema } from "./background-fill"
import { backgroundTreatmentSchema } from "./background-treatment"

export const BACKGROUND_FITS = ["cover", "contain"] as const

export type BackgroundFit = (typeof BACKGROUND_FITS)[number]

export const backgroundFitSchema = z.enum(BACKGROUND_FITS)

export const BACKGROUND_POSITIONS = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
] as const

export type BackgroundPosition = (typeof BACKGROUND_POSITIONS)[number]

export const backgroundPositionSchema = z.enum(BACKGROUND_POSITIONS)

export const backgroundPresentationSchema = z.strictObject({
  fit: backgroundFitSchema.default("cover"),
  position: backgroundPositionSchema.default("center"),
  overlayOpacity: z.number().min(0).max(0.85).default(0.35),
  treatment: backgroundTreatmentSchema.optional(),
  fill: backgroundFillSchema.optional(),
})
