import { z } from "zod"
import {
  authoredCardSchema,
  type AuthoredCard,
} from "../../core/show-authoring-schema.ts"
import { baseInput, revision, opaqueId, digest } from "./schemas.ts"

export const STUDIO_AUTHORING_VERSION = 5 as const

export const studioCardKey = z.string().min(1).max(160)

export const studioScreenKind = z.enum(
  authoredCardSchema.options.map((schema) => schema.shape.kind.value) as [
    AuthoredCard["kind"],
    ...Array<AuthoredCard["kind"]>,
  ],
)

const boundedJson = z.string().min(2).max(32_768)

export const studioPatchSchemas = [
  z.strictObject({
    kind: z.literal("add-card"),
    cardJson: boundedJson,
    afterCardKey: studioCardKey.optional(),
  }),
  z.strictObject({
    kind: z.literal("update-card"),
    cardKey: studioCardKey,
    changesJson: boundedJson,
  }),
  z.strictObject({ kind: z.literal("delete-card"), cardKey: studioCardKey }),
  z.strictObject({
    kind: z.literal("duplicate-card"),
    cardKey: studioCardKey,
    newCardKey: studioCardKey,
    afterCardKey: studioCardKey.optional(),
  }),
  z.strictObject({
    kind: z.literal("reorder-cards"),
    cardKeys: z.array(studioCardKey).min(1).max(128),
  }),
  z.strictObject({
    kind: z.literal("set-theme-overrides"),
    overridesJson: boundedJson,
    cardKey: studioCardKey.optional(),
  }),
  z.strictObject({
    kind: z.literal("reset-card-style"),
    cardKey: studioCardKey,
  }),
] as const

export const studioPatchSchema = z.discriminatedUnion(
  "kind",
  studioPatchSchemas,
)

export type StudioPatch = z.infer<typeof studioPatchSchema>

export const studioCardRefSchema = z.strictObject({
  cardNumber: z.number().int().min(1).max(128),
  cardKey: studioCardKey,
  kind: studioScreenKind,
  publicCardId: z.string().regex(/^preview-card-[a-f0-9]{64}$/u),
  publicQuestionId: z
    .string()
    .regex(/^preview-question-[a-f0-9]{64}$/u)
    .optional(),
})

export const studioCapabilitiesSchema = z.strictObject({
  studioVersion: z.literal(STUDIO_AUTHORING_VERSION),
  documentFormat: z.literal("tada-show"),
  documentVersion: z.literal(1),
  modes: z.tuple([z.literal("simple"), z.literal("advanced")]),
  modeStorage: z.literal("ui-preference-only"),
  screenKinds: z
    .array(
      z.strictObject({
        kind: studioScreenKind,
        fields: z.array(z.string()).max(64),
        previewPhases: z
          .array(z.enum(["question", "answers", "results", "scene"]))
          .max(3),
      }),
    )
    .length(11),
  semanticEdits: z.array(z.string()).max(32),
  nativeLibrary: z.boolean(),
  assetReferenceEdits: z.boolean(),
  theme: z.strictObject({
    elementProperties: z.array(z.string()).max(32),
    slots: z.array(z.string()).max(32),
    audioEvents: z.array(z.string()).max(32),
    roles: z.array(z.string()).max(8),
    globalOverrides: z.literal(true),
    cardOverrides: z.literal(true),
  }),
  assets: z.literal("authorized-native-and-reviewed-assets"),
  limits: z.strictObject({
    draftCards: z.number().int().positive(),
    draftQuestions: z.number().int().positive(),
    nativeCards: z.number().int().positive(),
  }),
})

export const studioGameId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u)

export const studioGameSelection = z.strictObject({
  ...baseInput,
  quizId: studioGameId,
  expectedRevision: revision.optional(),
})

export const studioGameData = z.strictObject({
  quizId: studioGameId,
  revision,
  authoredShowJson: z.string().min(2).max(262_144),
  cardRefs: z.array(studioCardRefSchema).min(1).max(128),
  baseDigest: digest,
})

export const studioGameMutationData = studioGameData.omit({
  authoredShowJson: true,
})

export const studioGameMutationBase = {
  ...baseInput,
  quizId: studioGameId,
  expectedRevision: revision,
  idempotencyKey: opaqueId,
}
