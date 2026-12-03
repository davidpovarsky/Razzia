import { createPlatformAudioExtras } from "./platform-audio-defaults"
import { z } from "zod"
import { SOUND_EFFECT_IDS } from "./sound-events"
import { scopedThemeOverridesSchema } from "./show-themes/selection"
import {
  cardAudioOverridesSchema,
  cardAudioCueOverrideSchema,
  cardBackgroundOverrideSchema,
  cardStageAnimationsSchema,
  questionDecorationSchema,
  showMediaCatalogItemSchema,
} from "./card-appearance"
import {
  CUE_IDS,
  type CueId,
  DEFAULT_REVISION,
  LEADERBOARD_MODES,
  QUESTION_ENTRANCE_PRESETS,
  SCHEMA_VERSION,
  SOUNDTRACK_SLOT_IDS,
  type SoundtrackSlotId,
} from "./constants"
import {
  answerVisualSchema,
  interludeSchema,
  isSafeMediaUrl,
  questionRevealSchema,
} from "./media"
import {
  createDefaultRosterExtras,
  type RosterExtras,
  rosterExtrasSchema,
} from "./phone-roster"

export const leaderboardExtrasSchema = z
  .strictObject({
    mode: z.enum(LEADERBOARD_MODES),
    everyN: z.number().int().min(1).max(100).optional(),
    afterQuestionIds: z.array(z.uuid()).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "everyN") {
      if (data.everyN === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["everyN"],
          message: "errors:extensions.everyNRequired",
        })
      }
    }
  })

export type LeaderboardExtras = z.infer<typeof leaderboardExtrasSchema>

export const teamDefinitionSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1).max(32),
  color: z.string().min(1),
})

export type TeamDefinition = z.infer<typeof teamDefinitionSchema>

export const teamsExtrasSchema = z
  .strictObject({
    enabled: z.boolean(),
    teams: z.array(teamDefinitionSchema),
    autoAssign: z.literal("roundRobin"),
  })
  .superRefine((data, ctx) => {
    const ids = data.teams.map((t) => t.id)

    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: "custom",
        path: ["teams"],
        message: "errors:extensions.duplicateTeamIds",
      })
    }

    if (data.enabled && (data.teams.length < 2 || data.teams.length > 12)) {
      ctx.addIssue({
        code: "custom",
        path: ["teams"],
        message: "errors:extensions.invalidTeamCount",
      })
    }
  })

export type TeamsExtras = z.infer<typeof teamsExtrasSchema>

export const audioCueSettingSchema = z
  .strictObject({
    source: z.enum(["default", "media"]),
    url: z.string().optional(),
    volume: z.number().min(0).max(1),
    enabled: z.boolean(),
    loop: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.source === "media") {
      if (!data.url || !isSafeMediaUrl(data.url)) {
        ctx.addIssue({
          code: "custom",
          path: ["url"],
          message: "errors:extensions.invalidMediaUrl",
        })
      }
    } else if (data.url && !isSafeMediaUrl(data.url)) {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }
  })

export type AudioCueSetting = z.infer<typeof audioCueSettingSchema>

export const soundtrackSettingSchema = z
  .strictObject({
    mode: z.enum(["inherit", "mute", "media"]),
    url: z.string().optional(),
    volume: z.number().min(0).max(1).default(0.35),
    loop: z.boolean().default(false),
    fadeMs: z.number().int().min(0).max(5000).default(700),
    startOffsetSeconds: z.number().min(0).max(3600).default(0),
    maxDurationMs: z.number().int().min(250).max(600000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "media" && (!data.url || !isSafeMediaUrl(data.url))) {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }

    if (data.url && !isSafeMediaUrl(data.url)) {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }
  })

export type SoundtrackSetting = z.infer<typeof soundtrackSettingSchema>

const soundtrackSchemaMap = SOUNDTRACK_SLOT_IDS.reduce(
  (acc, slot) => {
    acc[slot] = soundtrackSettingSchema.optional()

    return acc
  },
  {} as Record<
    SoundtrackSlotId,
    ReturnType<typeof soundtrackSettingSchema.optional>
  >,
)

const cuesSchemaMap = CUE_IDS.reduce(
  (acc, cueId) => {
    acc[cueId] = audioCueSettingSchema

    return acc
  },
  {} as Record<CueId, typeof audioCueSettingSchema>,
)

/** Stable account-local IDs, also safe as storage keys. */
export const soundPackIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,79}$/u)

export const soundEffectsSchema = z.partialRecord(
  z.enum(SOUND_EFFECT_IDS),
  cardAudioCueOverrideSchema,
)

/** A complete portable snapshot; omitted roles inherit Tadazz Classic. */
export const soundPackSchema = z.strictObject({
  id: soundPackIdSchema,
  name: z.string().trim().min(1).max(80),
  version: z.literal(1),
  cues: z.partialRecord(z.enum(CUE_IDS), audioCueSettingSchema).optional(),
  soundtrack: z.strictObject(soundtrackSchemaMap).optional(),
  effects: soundEffectsSchema.optional(),
})

export type SoundPack = z.infer<typeof soundPackSchema>

export const audioExtrasSchema = z.strictObject({
  cues: z.strictObject(cuesSchemaMap),
  soundtrack: z.strictObject(soundtrackSchemaMap).optional(),
  packId: soundPackIdSchema.optional(),
  pack: soundPackSchema.optional(),
  effects: soundEffectsSchema.optional(),
})

export type AudioExtras = z.infer<typeof audioExtrasSchema>

export const questionEntranceSchema = z.strictObject({
  preset: z.enum(QUESTION_ENTRANCE_PRESETS),
  durationMs: z.number().int().min(250).max(2500).default(800),
})

export type QuestionEntrance = z.infer<typeof questionEntranceSchema>

export const perQuestionItemSchema = z
  .strictObject({
    themeOverrides: scopedThemeOverridesSchema.optional(),
    answerVisuals: z.array(answerVisualSchema).optional(),
    reveal: questionRevealSchema.optional(),
    interlude: interludeSchema.optional(),
    questionEntrance: questionEntranceSchema.optional(),
    background: cardBackgroundOverrideSchema.optional(),
    audioCues: cardAudioOverridesSchema.optional(),
    stageAnimations: cardStageAnimationsSchema.optional(),
    questionDecoration: questionDecorationSchema.optional(),
  })
  .superRefine((item, ctx) => {
    if (item.answerVisuals) {
      const indices = item.answerVisuals.map((v) => v.answerIndex)

      if (new Set(indices).size !== indices.length) {
        ctx.addIssue({
          code: "custom",
          path: ["answerVisuals"],
          message: "errors:extensions.duplicateAnswerIndex",
        })
      }
    }
  })

export type PerQuestionItem = z.infer<typeof perQuestionItemSchema>

export const perQuestionExtrasSchema = z.record(z.uuid(), perQuestionItemSchema)

export type PerQuestionExtras = z.infer<typeof perQuestionExtrasSchema>

export const quizExtrasV1Schema = z
  .strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    revision: z.number().int().positive(),
    quizId: z.string().min(1),
    baseDigest: z.string().length(64),
    questionIds: z.array(z.uuid()),
    leaderboard: leaderboardExtrasSchema,
    teams: teamsExtrasSchema,
    audio: audioExtrasSchema,
    perQuestion: perQuestionExtrasSchema,
    roster: rosterExtrasSchema.optional(),
    mediaCatalog: z.array(showMediaCatalogItemSchema).max(500).optional(),
  })
  .superRefine((extras, ctx) => {
    // 1. questionIds must be unique
    const qIdSet = new Set(extras.questionIds)

    if (qIdSet.size !== extras.questionIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["questionIds"],
        message: "errors:extensions.duplicateQuestionIds",
      })
    }

    // 2. perQuestion keys must all be in questionIds
    for (const qId of Object.keys(extras.perQuestion)) {
      if (!qIdSet.has(qId)) {
        ctx.addIssue({
          code: "custom",
          path: ["perQuestion", qId],
          message: `errors:extensions.orphanQuestionExtra:${qId}`,
        })
      }
    }

    // 3. leaderboard.afterQuestionIds (if present) must be in questionIds
    if (extras.leaderboard.afterQuestionIds) {
      for (let i = 0; i < extras.leaderboard.afterQuestionIds.length; i += 1) {
        const qId = extras.leaderboard.afterQuestionIds[i]

        if (!qIdSet.has(qId)) {
          ctx.addIssue({
            code: "custom",
            path: ["leaderboard", "afterQuestionIds", i],
            message: `errors:extensions.orphanLeaderboardQuestionId:${qId}`,
          })
        }
      }
    }
  })

export type QuizExtrasV1 = z.infer<typeof quizExtrasV1Schema>

/**
 * Creates default AudioExtras with all 9 cues configured.
 */
export const createDefaultAudioExtras = (): AudioExtras =>
  createPlatformAudioExtras()

/**
 * Creates default QuizExtrasV1 for a given quiz ID, question UUIDs and base digest.
 */
export const createDefaultQuizExtras = (
  quizId: string,
  questionIds: string[],
  baseDigest: string,
): QuizExtrasV1 => ({
  schemaVersion: SCHEMA_VERSION,
  revision: DEFAULT_REVISION,
  quizId,
  baseDigest,
  questionIds,
  leaderboard: {
    mode: "upstream",
  },
  teams: {
    enabled: false,
    teams: [],
    autoAssign: "roundRobin",
  },
  audio: createDefaultAudioExtras(),
  perQuestion: {},
  roster: createDefaultRosterExtras(),
})

export { createDefaultRosterExtras, rosterExtrasSchema, type RosterExtras }
