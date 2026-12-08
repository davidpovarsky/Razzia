import { z } from "zod"
import { presentationCopySchema } from "../presentation-copy"
import { backgroundPresentationSchema } from "../background-settings"
import { packageDigestSchema } from "./manifest"
import { answerEntrancePresetSchema } from "../answer-entrances"
import { answerImageTreatmentSchema } from "../media"
import {
  cardStageAnimationsSchema,
  questionDecorationPresetSchema,
} from "../card-appearance"
import {
  SHOW_THEME_SLOTS,
  themeEditableElementsSchema,
  themeOverridesSchema,
} from "../show-themes/selection"

export const RUNTIME_PHASES = [
  "opening",
  "lobby",
  "question",
  "answerCards",
  "voting",
  "voteLocked",
  "results",
  "leaderboard",
  "interlude",
  "closing",
  "personalResult",
] as const

const text = z.string().max(1000)

const imageData = z
  .string()
  .max(7_000_000)
  .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/u)
const color = z
  .string()
  .regex(/^#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{4}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$/u)

/** Public rendering choices. Code, account state and arbitrary CSS never cross this bridge. */
export const runtimePresentationSchema = z.strictObject({
  editing: z.boolean().optional(),
  background: backgroundPresentationSchema.omit({ fill: true }).optional(),
  answerEntrance: answerEntrancePresetSchema.optional(),
  answerEntranceKey: text.optional(),
  answerEntranceElapsedMs: z.number().min(0).max(86_400_000).optional(),
  elements: themeOverridesSchema.shape.elements,
  editableElements: themeEditableElementsSchema.optional(),
  images: z
    .record(z.string().max(2048), imageData)
    .refine((items) => Object.keys(items).length <= 512)
    .optional(),
  slot: z.enum(SHOW_THEME_SLOTS).optional(),
  animationId: z.string().max(160).optional(),
  stageAnimations: cardStageAnimationsSchema.optional(),
  questionDecoration: z
    .strictObject({
      enabled: z.boolean(),
      preset: questionDecorationPresetSchema,
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/u)
        .optional(),
      lottieKey: text.optional(),
    })
    .optional(),
  slotVariant: z
    .strictObject({
      id: z.string().max(160),
      inheritance: z.enum(["inherited", "extended", "independent"]),
      surfaceTone: z.enum(["light", "dark"]).optional(),
      logoAssetId: z.string().max(160).optional(),
      mediaAssetId: z.string().max(160).optional(),
      overlayAssetId: z.string().max(160).optional(),
    })
    .optional(),
  tokens: z
    .strictObject({
      background: color,
      foreground: color,
      accent: color,
      fontId: z.enum(["rubik", "goldy-canonical"]),
      stageAspect: z.literal("16:9"),
      imageSizing: z.enum(["square-contain", "square-cover"]),
      palette: z.strictObject({
        night: color,
        purple: color,
        violet: color,
        pink: color,
        blue: color,
        royal: color,
        lime: color,
        gold: color,
        cream: color,
        ink: color,
      }),
      effects: z.enum(["goldy-canonical-v4", "original-theme-v1"]),
      contrast: z.enum([
        "light-on-dark-with-selected-outline",
        "dark-on-light-with-selected-outline",
      ]),
    })
    .optional(),
})

export const runtimeEstimationSchema = z
  .strictObject({
    min: z.number(),
    max: z.number(),
    step: z.number().positive(),
    inputMode: z.enum(["slider", "input"]),
  })
  .refine((value) => value.max > value.min)

export const runtimeMediaRectSchema = z
  .strictObject({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0).max(1),
    height: z.number().min(0).max(1),
  })
  .refine(
    (rect) =>
      rect.x + rect.width <= 1.000001 && rect.y + rect.height <= 1.000001,
  )

export type RuntimeElementSelectionAction =
  "select" | "edit" | "menu" | "hover" | "leave" | "measure"

export type RuntimeMediaRect = z.infer<typeof runtimeMediaRectSchema>

export type RuntimePresentation = z.infer<typeof runtimePresentationSchema>

export type RuntimeSnapshotMetadataVersion = 1 | 2 | 3 | 4

export const runtimeMediaDescriptorSchema = z.strictObject({
  key: text,
  type: z.enum(["image", "video", "audio", "lottie"]),
  fit: z.enum(["contain", "cover"]),
  assetId: z.string().max(160).optional(),
})

const publicOption = z.strictObject({
  answerIndex: z.number().int().nonnegative().optional(),
  label: text,
  count: z.number().int().nonnegative(),
  percentage: z.number().min(0).max(100),
  imageUrl: imageData.optional(),
  alt: text.optional(),
  isCorrect: z.boolean().optional(),
  imageTreatment: answerImageTreatmentSchema.optional(),
})
const recapBadge = z.enum([
  "mostSelected",
  "correctAnswer",
  "tiedMostSelected",
  "noResponses",
])
const publicArtwork = z.strictObject({
  title: text,
  imageUrl: imageData.nullable().optional(),
  alt: text.optional(),
})

export const sandboxDefinitionSchema = z.strictObject({
  runtimeApi: z.literal(1),
  entry: z.string().max(240),
  slots: z.record(z.enum(RUNTIME_PHASES), z.enum(["implemented", "classic"])),
  roles: z
    .array(z.enum(["manager", "player", "spectator"]))
    .min(1)
    .max(3),
  assetPaths: z.array(z.string().max(240)).max(256).optional(),
})

export const runtimePinSchema = z.strictObject({
  packageId: z.string().max(64),
  version: z.string().max(32),
  sourceDigest: packageDigestSchema,
  buildDigest: packageDigestSchema,
})

// Public projection, deliberately not z.passthrough()/a copy of server extras.
export const runtimeSnapshotSchema = z.strictObject({
  roomId: text,
  questionId: text,
  epoch: z.number().int().nonnegative(),
  sequence: z.number().int().nonnegative(),
  role: z.enum(["manager", "player", "spectator"]),
  phase: z.enum(RUNTIME_PHASES),
  locale: z.string().max(16),
  // V4 negotiated public copy only. Older SDKs must never receive this field.
  presentationCopy: presentationCopySchema.optional(),
  reducedMotion: z.boolean(),
  title: text,
  question: text,
  // V3: the same public content and presentation contract for every renderer.
  questionType: z.enum(["single", "multi", "estimation"]).optional(),
  questionNote: text.optional(),
  questionImageAlt: text.optional(),
  estimation: runtimeEstimationSchema.optional(),
  estimationResult: z
    .strictObject({
      min: z.number(),
      max: z.number(),
      guessesCount: z.number().int().nonnegative(),
      target: z.number().optional(),
      closestGuess: z.number().optional(),
      median: z.number().optional(),
      guesses: z.array(z.number()).max(2000).optional(),
    })
    .optional(),
  presentation: runtimePresentationSchema.optional(),
  media: runtimeMediaDescriptorSchema.optional(),
  mediaSlots: z
    .array(runtimeMediaDescriptorSchema)
    .max(258)
    .refine(
      (slots) => new Set(slots.map((slot) => slot.key)).size === slots.length,
    )
    .optional(),
  scene: z
    .strictObject({
      durationMs: z.number().nonnegative().max(86_400_000).optional(),
      durationSeconds: z.number().nonnegative().max(86400).optional(),
      maxItemsPerPage: z.number().int().min(1).max(100).optional(),
      advance: z.string().max(64).optional(),
      stageLayout: z.enum(["card", "cinema"]).optional(),
      textOverlay: z.boolean().optional(),
      subtitle: text.optional(),
      description: text.optional(),
      preset: z.string().max(160).optional(),
      round: z.number().int().nonnegative().optional(),
      roundNumber: z.number().int().nonnegative().optional(),
      recapItems: z
        .array(z.strictObject({ label: text, image: imageData.optional() }))
        .max(100)
        .optional(),
    })
    .optional(),
  interimResults: z
    .strictObject({
      sourceQuestionId: text.nullable(),
      questionText: text,
      totalResponders: z.number().int().nonnegative(),
      options: z.array(publicOption.omit({ isCorrect: true })).max(64),
      winners: z.array(z.number().int().min(0).max(63)).max(64).optional(),
      isTie: z.boolean().optional(),
    })
    .optional(),
  leaderboardRevealFromRank: z.union([z.literal(3), z.literal(5)]).optional(),
  canResolveStoryTie: z.boolean().optional(),
  answerRecap: z
    .strictObject({
      title: text.optional(),
      subtitle: text.optional(),
      fromQuestionNumber: z.number().int().nonnegative().optional(),
      toQuestionNumber: z.number().int().nonnegative().optional(),
      totalQuestionsInRange: z.number().int().nonnegative(),
      completedQuestionsCount: z.number().int().nonnegative(),
      mode: z.enum(["mostSelected", "correctAnswer"]),
      maxItemsPerPage: z.number().int().min(1).max(100),
      showCounts: z.boolean(),
      showPercentages: z.boolean(),
      items: z
        .array(
          z.strictObject({
            questionId: text,
            questionNumber: z.number().int().positive(),
            questionText: text,
            questionImageUrl: imageData.optional(),
            questionType: z.enum(["single", "multi", "estimation"]).optional(),
            playMode: z.enum(["quiz", "survey"]),
            totalResponders: z.number().int().nonnegative(),
            badge: recapBadge.optional(),
            badgeType: recapBadge.optional(),
            isTie: z.boolean().optional(),
            winningOptions: z.array(publicOption).max(64),
            correctOptions: z.array(publicOption).max(64).optional(),
          }),
        )
        .max(1024),
    })
    .optional(),
  lobby: z
    .strictObject({
      joinMode: z
        .enum(["standard", "web-only", "phone-only", "both"])
        .optional(),
      joinPrimary: z.enum(["phone", "web"]).optional(),
      showPin: z.boolean().optional(),
      pinRequired: z.boolean().optional(),
      showQr: z.boolean().optional(),
      playerDisplay: z.enum(["hidden", "connected", "registered"]).optional(),
      animateConnections: z.boolean().optional(),
      dialNumbers: z
        .strictObject({
          il: z.string().max(100).optional(),
          uk: z.string().max(100).optional(),
        })
        .optional(),
    })
    .optional(),
  fullShow: z
    .strictObject({
      winners: z.array(publicArtwork).max(256).optional(),
      contestants: z.array(publicArtwork).max(256).optional(),
      voteCount: z.number().int().nonnegative().optional(),
      resolvedIndex: z.number().int().nonnegative().nullable().optional(),
      eventArtworkUrl: imageData.optional(),
      curtainLeftUrl: imageData.optional(),
      curtainRightUrl: imageData.optional(),
      storyRoles: z.array(text).max(256).optional(),
      connectedTables: z
        .array(z.number().int().nonnegative())
        .max(2000)
        .optional(),
      representatives: z
        .array(
          z.strictObject({ table: z.number().int().nonnegative(), name: text }),
        )
        .max(2000)
        .optional(),
      seatingPlan: z.boolean().optional(),
      isLive: z.boolean().optional(),
      tieCandidates: z.array(publicOption).max(64).optional(),
      tieResolvedIndex: z.number().int().nonnegative().nullable().optional(),
      round: z.number().int().nonnegative().optional(),
      completed: z.number().int().nonnegative().optional(),
      groupPage: z.number().int().nonnegative().optional(),
    })
    .optional(),
  teams: z
    .array(
      z.strictObject({
        id: z.string().max(100),
        label: z.string().max(160),
        score: z.number(),
      }),
    )
    .max(100)
    .optional(),
  personalSummary: z
    .strictObject({
      message: text,
      totalPoints: z.number(),
      aheadOfMe: text.nullable(),
    })
    .optional(),
  summary: z
    .strictObject({
      totalPlayers: z.number().int().nonnegative(),
      totalQuestions: z.number().int().nonnegative(),
    })
    .optional(),
  // Additive public presentation metadata. Older packages/snapshots may omit it.
  questionNumber: z.number().int().positive().optional(),
  questionCount: z.number().int().nonnegative().nullable().optional(),
  cardKind: z.string().max(80).optional(),
  cardTitle: text.optional(),
  finalLeaderboard: z.boolean().optional(),
  phaseElapsedMs: z.number().min(0).max(86_400_000).optional(),
  revealStage: z.enum(["pending", "audience", "correct"]).optional(),
  questionImage: z
    .string()
    .max(7_000_000)
    .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/u)
    .optional(),
  backgroundImage: z
    .string()
    .max(7_000_000)
    .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/u)
    .optional(),
  joinCode: z
    .string()
    .regex(/^(?:[0-9]{6})?$/u)
    .optional(),
  joinUrl: z
    .string()
    .max(2048)
    .regex(/^https?:\/\/[^\s?#]+\/game$/u)
    .optional(),
  joinPhoneNumber: z.string().max(100).optional(),
  lobbyInstructions: z.array(z.string().max(500)).max(8).optional(),
  roster: z
    .array(
      z.strictObject({
        id: z.string().max(100),
        label: z.string().max(160),
        connected: z.boolean(),
      }),
    )
    .max(2000)
    .optional(),
  answers: z
    .array(
      z.strictObject({
        id: z.string().max(64),
        label: text,
        alt: text.optional(),
        display: z.enum(["text", "image", "both"]).optional(),
        imageTreatment: answerImageTreatmentSchema.optional(),
        image: z
          .string()
          .max(7_000_000)
          .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/u)
          .optional(),
        percent: z.number().min(0).max(100).optional(),
        correct: z.boolean().optional(),
        votes: z.number().int().nonnegative().optional(),
      }),
    )
    .max(64),
  leaders: z
    .array(
      z.strictObject({
        label: text,
        score: z.number(),
        rank: z.number().int().positive(),
      }),
    )
    .max(100),
  personalResult: z
    .strictObject({
      correct: z.boolean(),
      points: z.number(),
      rank: z.number().int().nonnegative(),
    })
    .nullable(),
  serverTime: z.number(),
  deadline: z.number().nullable(),
  remainingMs: z.number().min(0).max(86_400_000),
  paused: z.boolean(),
  canAnswer: z.boolean(),
  labels: z.strictObject({ submit: text, waiting: text, results: text }),
})

export type RuntimeSnapshot = z.infer<typeof runtimeSnapshotSchema>

/** Old SDK bundles validate snapshots strictly; only send additions after negotiation. */
export function runtimeSnapshotForCapabilities(
  snapshot: RuntimeSnapshot,
  snapshotMetadataVersion?: RuntimeSnapshotMetadataVersion,
): RuntimeSnapshot {
  if (snapshotMetadataVersion === 4) {
    return snapshot
  }

  if (
    snapshotMetadataVersion === 3 &&
    !Object.hasOwn(snapshot, "presentationCopy")
  ) {
    return snapshot
  }

  const legacy = { ...snapshot }
  delete legacy.presentationCopy

  if (snapshotMetadataVersion === 3) {
    return legacy
  }

  delete legacy.questionType
  delete legacy.questionNote
  delete legacy.questionImageAlt
  legacy.answers = legacy.answers.map(
    ({ alt: _alt, display: _display, imageTreatment: _treatment, ...answer }) =>
      answer,
  )
  delete legacy.estimation
  delete legacy.estimationResult
  delete legacy.presentation
  delete legacy.media
  delete legacy.mediaSlots
  delete legacy.scene
  delete legacy.interimResults
  delete legacy.leaderboardRevealFromRank
  delete legacy.canResolveStoryTie
  delete legacy.answerRecap
  delete legacy.fullShow
  delete legacy.lobby
  delete legacy.teams
  delete legacy.personalSummary
  delete legacy.summary

  if (snapshotMetadataVersion === 2) {
    return legacy
  }

  delete legacy.joinPhoneNumber
  delete legacy.lobbyInstructions
  delete legacy.roster
  delete legacy.revealStage

  if (snapshotMetadataVersion === 1) {
    return legacy
  }

  delete legacy.questionNumber
  delete legacy.questionCount
  delete legacy.cardKind
  delete legacy.cardTitle
  delete legacy.finalLeaderboard
  delete legacy.phaseElapsedMs

  return legacy
}

const envelope = {
  v: z.literal(1),
  channel: z.string().regex(/^[a-f0-9]{64}$/u),
  roomId: text,
  questionId: text,
  role: z.enum(["manager", "player", "spectator"]),
  sequence: z.number().int().positive(),
  epoch: z.number().int().nonnegative(),
}

export const rendererMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...envelope,
    type: z.literal("READY"),
    runtimeApi: z.literal(1),
  }),
  z.strictObject({ ...envelope, type: z.literal("RENDER_HEALTH") }),
  z.strictObject({ ...envelope, type: z.literal("JOIN_INTENT") }),
  z.strictObject({
    ...envelope,
    type: z.literal("STORY_TIE_INTENT"),
    candidateIndex: z.number().int().min(0).max(63),
  }),
  // Separate from READY so a new SDK still handshakes with an older host.
  z.strictObject({
    ...envelope,
    type: z.literal("RUNTIME_CAPABILITIES"),
    snapshotMetadataVersion: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
    ]),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("ANSWER_INTENT"),
    questionId: text,
    optionIds: z.array(z.string().max(64)).min(1).max(64),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("ESTIMATION_ANSWER_INTENT"),
    value: z.number(),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("ELEMENT_SELECT"),
    rect: runtimeMediaRectSchema.nullable().optional(),
    action: z
      .enum(["select", "edit", "menu", "hover", "leave", "measure"])
      .optional(),
    elementId: z
      .string()
      .max(100)
      .regex(
        /^(title|subtitle|timer|answers|media|background|results|leaderboard|animation|answer:[0-9]{1,2}|answer-badge:[0-9]{1,2}|overlay:[a-zA-Z0-9_-]{1,80}|theme:[a-zA-Z0-9_-]{1,80})$/u,
      ),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("MEDIA_LAYOUT_BATCH"),
    layouts: z
      .array(
        z.strictObject({
          mediaKey: text,
          rect: runtimeMediaRectSchema.nullable(),
        }),
      )
      .max(258),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("MEDIA_LAYOUT"),
    mediaKey: text,
    rect: runtimeMediaRectSchema.nullable(),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("AUDIO_CUE_REQUEST"),
    cueId: z.string().max(64),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("RUNTIME_ERROR"),
    code: z.enum(["RENDER_FAILED", "UNSUPPORTED_SLOT"]),
  }),
])

export const parentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...envelope,
    type: z.literal("BOOTSTRAP"),
    snapshot: runtimeSnapshotSchema,
    assetMap: z.record(z.string().max(240), z.string().max(2048)),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("STATE_SNAPSHOT"),
    snapshot: runtimeSnapshotSchema,
  }),
  z.strictObject({ ...envelope, type: z.literal("DISPOSE") }),
])

/** Per-frame replay and flood protection; invalid messages do not advance state. */
export class RendererMessageGuard {
  private sequence = 0
  private windowStart = 0
  private count = 0
  readonly channel: string
  constructor(channel: string) {
    this.channel = channel
  }
  accept(
    input: unknown,
    context: Pick<RuntimeSnapshot, "epoch" | "roomId" | "questionId" | "role">,
    now: number,
  ) {
    if (now - this.windowStart >= 1000) {
      this.windowStart = now
      this.count = 0
    }

    this.count += 1

    if (
      this.count > 30 ||
      !input ||
      typeof input !== "object" ||
      Object.keys(input).length > 12 ||
      ("layouts" in input &&
        (!Array.isArray(input.layouts) || input.layouts.length > 258)) ||
      ("optionIds" in input &&
        (!Array.isArray(input.optionIds) || input.optionIds.length > 64))
    ) {
      return null
    }

    const parsed = rendererMessageSchema.safeParse(input)

    if (
      !parsed.success ||
      parsed.data.channel !== this.channel ||
      parsed.data.sequence <= this.sequence ||
      parsed.data.epoch !== context.epoch ||
      parsed.data.roomId !== context.roomId ||
      parsed.data.questionId !== context.questionId ||
      parsed.data.role !== context.role
    ) {
      return null
    }

    this.sequence = parsed.data.sequence

    return parsed.data
  }
}

/** Apply the same native input authority before forwarding a package intent. */
export function packageChoiceAnswerAllowed(
  snapshot: RuntimeSnapshot,
  optionIds: string[],
): boolean {
  return (
    snapshot.role === "player" &&
    snapshot.canAnswer &&
    !snapshot.paused &&
    snapshot.phase === "voting" &&
    snapshot.questionType !== "estimation" &&
    (snapshot.questionType !== "single" || optionIds.length === 1) &&
    optionIds.length > 0 &&
    new Set(optionIds).size === optionIds.length &&
    optionIds.every((id) => snapshot.answers.some((answer) => answer.id === id))
  )
}

export function packageEstimationAnswerAllowed(
  snapshot: RuntimeSnapshot,
  value: number,
): boolean {
  return (
    snapshot.role === "player" &&
    snapshot.canAnswer &&
    !snapshot.paused &&
    snapshot.phase === "voting" &&
    snapshot.questionType === "estimation" &&
    Boolean(
      snapshot.estimation &&
      Number.isFinite(value) &&
      value >= snapshot.estimation.min &&
      value <= snapshot.estimation.max,
    )
  )
}

export function packageEditableElementAllowed(
  snapshot: RuntimeSnapshot,
  elementId: string,
): boolean {
  if (!snapshot.presentation?.editing) {
    return false
  }

  if (elementId.startsWith("theme:")) {
    return Boolean(
      snapshot.presentation.editableElements?.some(
        (element) => element.id === elementId,
      ),
    )
  }

  const match = /^(?:answer|answer-badge):([0-9]{1,2})$/u.exec(elementId)

  if (match) {
    return Number(match[1]) < snapshot.answers.length
  }

  return /^(title|subtitle|timer|answers|media|background|results|leaderboard|animation|overlay:[a-zA-Z0-9_-]{1,80})$/u.test(
    elementId,
  )
}

/** Native story-tie choice uses the candidate list offset; the host maps it to an answer index. */
export function packageStoryTieAllowed(
  snapshot: RuntimeSnapshot,
  candidateIndex: number,
): boolean {
  const candidate = snapshot.fullShow?.tieCandidates?.[candidateIndex]

  return (
    snapshot.canResolveStoryTie === true &&
    snapshot.role === "manager" &&
    !snapshot.paused &&
    snapshot.phase === "interlude" &&
    Number.isSafeInteger(candidateIndex) &&
    candidateIndex >= 0 &&
    candidateIndex < 64 &&
    (snapshot.fullShow?.tieResolvedIndex ?? null) === null &&
    Boolean(
      candidate &&
      Number.isSafeInteger(candidate.answerIndex) &&
      (candidate.answerIndex ?? -1) >= 0,
    )
  )
}
