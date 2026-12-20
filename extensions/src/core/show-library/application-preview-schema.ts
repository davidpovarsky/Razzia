import { z } from "zod"
import { AUDIO_PLAYBACK_CONTEXTS } from "../audio-playback-context"
import { tadaShowV1Schema } from "../show-authoring-schema"
import { demoClockSnapshotSchema } from "./preview-schemas"
import { compositionDocumentSchema } from "./composition-document"
import { libraryRegistrySchema } from "./schemas"
import { SHOW_THEME_AUDIO_EVENTS } from "../show-themes/selection"
import { applicationThemePreviewContextSchema } from "./application-package-preview"

export const applicationAppearanceSchema = z.strictObject({
  registry: libraryRegistrySchema,
  document: compositionDocumentSchema,
})

export const applicationPreviewFrameSchema = z.strictObject({
  show: tadaShowV1Schema,
  chapterIndex: z.number().int().min(0).max(1023),
  clock: demoClockSnapshotSchema,
  role: z.enum(["manager", "player", "spectator"]),
  locale: z.enum(["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"]),
  reducedMotion: z.boolean(),
  soundEnabled: z.boolean().default(false),
  audioContext: z.enum(AUDIO_PLAYBACK_CONTEXTS).optional(),
  mediaRevealed: z.boolean().default(false),
  stagePhase: z.literal("lobby").optional(),
  lobbyPreview: z
    .strictObject({
      count: z.number().int().min(0).max(100),
      showStrip: z.boolean().optional(),
    })
    .optional(),
  platformOpening: z.literal("active").optional(),
  platformClosing: z.enum(["upcoming", "active"]).optional(),
  audioAudition: z
    .strictObject({
      event: z.enum(SHOW_THEME_AUDIO_EVENTS),
      sequence: z.number().int().positive(),
      startedAt: z.number().positive(),
    })
    .optional(),
  appearance: applicationAppearanceSchema.optional(),
  appearanceRevision: z.number().int().nonnegative().default(0),
  scopeIds: z.record(z.string().max(160), z.uuid()).optional(),
  packageContext: applicationThemePreviewContextSchema.optional(),
})

export type ApplicationPreviewFrame = z.infer<
  typeof applicationPreviewFrameSchema
>
