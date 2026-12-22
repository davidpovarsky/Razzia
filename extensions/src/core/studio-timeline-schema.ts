import {
  birthdayPersonSchema,
  birthdayTransitionSchema,
} from "./birthday-scene"
import { perfectPairTransitionSchema } from "./perfect-pair-scene"
import { aroundTheWorldTransitionRoleSchema } from "./show-themes/around-the-world"
import { throughTheYearsTransitionRoleSchema } from "./show-themes/through-the-years"
import { z } from "zod"
import { gamePosterUrlSchema } from "./game-poster"
import { applicationCompositionPinSchema } from "./show-library/application-composition-pin"
import {
  createDefaultShowTheme,
  isLegacyShowRollback,
  scopedThemeOverridesSchema,
  sequenceThemeAssignmentSchema,
  showThemeSelectionSchema,
} from "./show-themes/selection"
import {
  cardAudioModeSchema,
  cardSoundEffectsSchema,
  cardBackgroundOverrideSchema,
  cardStageAnimationsSchema,
  questionDecorationSchema,
  showMediaCatalogItemSchema,
} from "./card-appearance"
import { cinematicOverlayAnimationsArraySchema } from "./cinematic-overlays"
import { tadazzShowBackgroundSchema } from "./tadazz-appearance"
import {
  audioExtrasSchema,
  createDefaultAudioExtras,
  leaderboardExtrasSchema,
  perQuestionExtrasSchema,
  teamsExtrasSchema,
} from "./quiz-extras"
import { createDefaultRosterExtras, rosterExtrasSchema } from "./phone-roster"
import {
  isSafeMediaUrl,
  safeMediaUrlSchema,
  answerImageTreatmentSchema,
  type AnswerImageTreatment,
} from "./media"

export const TIMELINE_ITEM_KINDS = [
  "quiz",
  "survey",
  "transition",
  "animation",
  "media",
  "leaderboard",
  "interimResults",
  "answerRecap",
  "countdown",
  "opening",
  "closing",
] as const

export type TimelineItemKind = (typeof TIMELINE_ITEM_KINDS)[number]

export const SCENE_ADVANCE_MODES = ["auto", "manual", "onMediaEnd"] as const

export type SceneAdvanceMode = (typeof SCENE_ADVANCE_MODES)[number]

export const ANSWER_RECAP_MODES = ["mostSelected", "correctAnswer"] as const

export type AnswerRecapMode = (typeof ANSWER_RECAP_MODES)[number]

export const timelineQuestionItemSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("question"),
  questionId: z.uuid(),
  themeAssignment: sequenceThemeAssignmentSchema.optional(),
})

export type TimelineQuestionItem = z.infer<typeof timelineQuestionItemSchema>

export const timelineItemKindNonQuestionSchema = z.enum([
  "transition",
  "animation",
  "media",
  "leaderboard",
  "interimResults",
  "answerRecap",
  "countdown",
  "opening",
  "closing",
])

export type TimelineItemKindNonQuestion = z.infer<
  typeof timelineItemKindNonQuestionSchema
>

export const timelineItemSchema = z.discriminatedUnion("kind", [
  timelineQuestionItemSchema,
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("transition"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("animation"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("media"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("leaderboard"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("interimResults"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("answerRecap"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("countdown"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("opening"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("closing"),
    sceneId: z.uuid(),
    themeAssignment: sequenceThemeAssignmentSchema.optional(),
  }),
])

export type TimelineItem = z.infer<typeof timelineItemSchema>

// ── Scene Config Schemas ──────────────────────────────────────────────────

export const sceneAudioSchema = z.strictObject({
  effects: cardSoundEffectsSchema.optional(),
  mode: cardAudioModeSchema.default("inherit"),
  url: safeMediaUrlSchema.optional(),
  volume: z.number().min(0).max(1).default(0.8),
  loop: z.boolean().default(false),
  fadeMs: z.number().int().min(0).max(5000).optional(),
  startOffsetSeconds: z.number().min(0).max(3600).optional(),
})

export type SceneAudio = z.infer<typeof sceneAudioSchema>

const sceneAppearanceFields = {
  mediaEndFallbackMs: z.number().int().min(500).max(600000).optional(),
  background: cardBackgroundOverrideSchema.optional(),
  themeOverrides: scopedThemeOverridesSchema.optional(),
  audio: sceneAudioSchema.optional(),
  stageAnimations: cardStageAnimationsSchema.optional(),
}

export const transitionSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("transition"),
  title: z.string().max(120).optional(),
  description: z.string().max(500).optional(),
  birthday: birthdayTransitionSchema.optional(),
  perfectPair: perfectPairTransitionSchema.optional(),
  throughTheYears: throughTheYearsTransitionRoleSchema.optional(),
  aroundTheWorld: aroundTheWorldTransitionRoleSchema.optional(),
  throughTheYearsPhoto: safeMediaUrlSchema.optional(),
  round: z.number().int().min(1).max(10).optional(),
  durationMs: z.number().int().min(500).max(60000).default(5000),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  ...sceneAppearanceFields,
})

export const animationSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("animation"),
  preset: z.string().max(64).default("spotlight"),
  subtitle: z.string().max(200).optional(),
  title: z.string().max(120).optional(),
  durationMs: z.number().int().min(500).max(60000).default(3000),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  lottieUrl: safeMediaUrlSchema.optional(),
  lottieFit: z.enum(["contain", "cover"]).default("contain").optional(),
  lottieLoop: z.boolean().default(true).optional(),
  lottieSpeed: z.number().min(0.25).max(3).default(1).optional(),
  round: z.number().int().min(1).max(10).optional(),
  completed: z.number().int().min(0).max(10).optional(),
  dialNumber: z.string().max(32).optional(),
  seatingPlan: z.boolean().optional(),
  connectedTables: z.array(z.number().int().min(1).max(100)).optional(),
  representatives: z
    .array(z.object({ table: z.number().int(), name: z.string() }))
    .optional(),
  winners: z
    .array(
      z.object({
        title: z.string(),
        imageUrl: safeMediaUrlSchema.optional(),
        alt: z.string().optional(),
        imageTreatment: answerImageTreatmentSchema.optional(),
      }),
    )
    .optional(),
  contestants: z
    .array(
      z.object({
        title: z.string(),
        imageUrl: safeMediaUrlSchema.optional(),
        alt: z.string().optional(),
        imageTreatment: answerImageTreatmentSchema.optional(),
      }),
    )
    .optional(),
  voteCount: z.number().int().min(0).optional(),
  resolvedIndex: z.number().int().min(0).max(10).nullable().optional(),
  eventArtworkUrl: safeMediaUrlSchema.optional(),
  curtainLeftUrl: safeMediaUrlSchema.optional(),
  curtainRightUrl: safeMediaUrlSchema.optional(),
  groupPage: z.number().int().min(0).max(4).optional(),
  storyRoles: z.array(z.string()).optional(),
  ...sceneAppearanceFields,
})

export const mediaSceneSchema = z
  .strictObject({
    id: z.uuid(),
    kind: z.literal("media"),
    mediaUrl: z.string().default(""),
    mediaType: z.enum(["image", "video", "audio"]).default("image"),
    title: z.string().max(120).optional(),
    durationMs: z.number().int().min(500).max(300000).default(5000),
    advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
    volume: z.number().min(0).max(1).default(0.8).optional(),
    loop: z.boolean().default(false).optional(),
    muted: z.boolean().default(false).optional(),
    showControls: z.boolean().default(false).optional(),
    mediaFit: z.enum(["contain", "cover"]).default("contain").optional(),
    stageLayout: z.enum(["card", "cinema"]).default("card").optional(),
    subtitle: z.string().max(200).optional(),
    textOverlay: z.boolean().default(true).optional(),
    endBehavior: z
      .enum(["holdFrame", "advanceNext", "fadeToTitle"])
      .default("holdFrame")
      .optional(),
    overlayAnimations: cinematicOverlayAnimationsArraySchema.optional(),
    ...sceneAppearanceFields,
  })
  .superRefine((data, ctx) => {
    if (data.mediaUrl && !isSafeMediaUrl(data.mediaUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["mediaUrl"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }
  })

export const leaderboardSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("leaderboard"),
  title: z.string().max(120).optional(),
  durationMs: z.number().int().min(500).max(60000).default(5000),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  ...sceneAppearanceFields,
})

export const interimResultsSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("interimResults"),
  title: z.string().max(120).optional(),
  durationMs: z.number().int().min(500).max(60000).default(5000),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  ...sceneAppearanceFields,
})

export const answerRecapSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("answerRecap"),
  title: z.string().max(120).optional(),
  subtitle: z.string().max(300).optional(),
  startQuestionId: z.uuid().optional(),
  mode: z.enum(ANSWER_RECAP_MODES).default("mostSelected"),
  maxItemsPerPage: z.number().int().min(1).max(8).default(4).optional(),
  showCounts: z.boolean().default(true).optional(),
  showPercentages: z.boolean().default(true).optional(),
  durationMs: z.number().int().min(500).max(120000).default(8000),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  ...sceneAppearanceFields,
})

export const countdownSceneSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal("countdown"),
  durationSeconds: z.number().int().min(3).max(120).default(10),
  title: z.string().max(120).optional(),
  advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
  ...sceneAppearanceFields,
})

const cinematicBookendFields = {
  mediaType: z.enum(["image", "video", "audio"]).optional(),
  stageLayout: z.enum(["card", "cinema"]).default("cinema").optional(),
  mediaFit: z.enum(["contain", "cover"]).default("cover").optional(),
  logoPosition: z
    .enum(["top", "center", "bottom", "hidden"])
    .default("center")
    .optional(),
  textOverlay: z.boolean().default(true).optional(),
  endBehavior: z
    .enum(["holdFrame", "advanceNext", "fadeToTitle"])
    .default("holdFrame")
    .optional(),
  volume: z.number().min(0).max(1).default(0.8).optional(),
  loop: z.boolean().default(false).optional(),
  muted: z.boolean().default(false).optional(),
  showControls: z.boolean().default(false).optional(),
  lottieUrl: safeMediaUrlSchema.optional(),
  lottieFit: z.enum(["contain", "cover"]).default("contain").optional(),
  lottieLoop: z.boolean().default(true).optional(),
  lottieSpeed: z.number().min(0.25).max(3).default(1).optional(),
  overlayAnimations: cinematicOverlayAnimationsArraySchema.optional(),
}

export const openingSceneSchema = z
  .strictObject({
    id: z.uuid(),
    kind: z.literal("opening"),
    title: z.string().min(1).max(120),
    subtitle: z.string().max(200).optional(),
    birthday: birthdayPersonSchema.optional(),
    mediaUrl: z.string().optional(),
    durationMs: z.number().int().min(500).max(300000).default(5000),
    advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
    ...cinematicBookendFields,
    ...sceneAppearanceFields,
  })
  .superRefine((data, ctx) => {
    if (data.mediaUrl && !isSafeMediaUrl(data.mediaUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["mediaUrl"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }
  })

export const closingSceneSchema = z
  .strictObject({
    id: z.uuid(),
    kind: z.literal("closing"),
    title: z.string().min(1).max(120),
    subtitle: z.string().max(200).optional(),
    mediaUrl: z.string().optional(),
    durationMs: z.number().int().min(500).max(300000).default(5000),
    advance: z.enum(SCENE_ADVANCE_MODES).default("auto"),
    ...cinematicBookendFields,
    ...sceneAppearanceFields,
  })
  .superRefine((data, ctx) => {
    if (data.mediaUrl && !isSafeMediaUrl(data.mediaUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["mediaUrl"],
        message: "errors:extensions.invalidMediaUrl",
      })
    }
  })

export const sceneConfigSchema = z.discriminatedUnion("kind", [
  transitionSceneSchema,
  animationSceneSchema,
  mediaSceneSchema,
  leaderboardSceneSchema,
  interimResultsSceneSchema,
  answerRecapSceneSchema,
  countdownSceneSchema,
  openingSceneSchema,
  closingSceneSchema,
])

export type SceneConfig = z.infer<typeof sceneConfigSchema>

// ── Authoritative Active Scene Data (Role-Safe Public Projections) ──────────

export interface PublicRankEntry {
  rank: number
  displayName: string
  points: number
}

export interface PublicInterimOption {
  answerIndex?: number
  label: string
  count: number
  percentage: number
  imageUrl?: string
  alt?: string
  imageTreatment?: AnswerImageTreatment
}

export interface PublicInterimResults {
  sourceQuestionId: string | null
  questionText: string
  totalResponders: number
  options: PublicInterimOption[]
  winners?: number[]
  isTie?: boolean
}

export type PublicAnswerRecapBadge =
  "mostSelected" | "correctAnswer" | "tiedMostSelected" | "noResponses"

export interface PublicAnswerRecapWinnerOption {
  answerIndex: number
  label: string
  count: number
  percentage: number
  imageUrl?: string
  alt?: string
  imageTreatment?: AnswerImageTreatment
  isCorrect?: boolean
}

export interface PublicAnswerRecapQuestionItem {
  questionId: string
  questionNumber: number
  questionText: string
  questionImageUrl?: string
  questionType?: "single" | "multi" | "estimation"
  playMode: "quiz" | "survey"
  totalResponders: number
  badge?: PublicAnswerRecapBadge
  badgeType?: PublicAnswerRecapBadge
  isTie?: boolean
  winningOptions: PublicAnswerRecapWinnerOption[]
  correctOptions?: PublicAnswerRecapWinnerOption[]
}

export interface PublicAnswerRecap {
  title?: string
  subtitle?: string
  startQuestionId?: string | null
  endQuestionId?: string | null
  fromQuestionNumber?: number
  toQuestionNumber?: number
  totalQuestionsInRange: number
  completedQuestionsCount: number
  mode: AnswerRecapMode
  maxItemsPerPage: number
  showCounts: boolean
  showPercentages: boolean
  items: PublicAnswerRecapQuestionItem[]
}

export const lobbyJoinModeSchema = z.enum([
  "standard",
  "web-only",
  "phone-only",
  "both",
])

export const lobbyJoinPrimarySchema = z.enum(["phone", "web"])

export const lobbyPhoneRegionSchema = z.enum(["auto", "il", "uk"])

const lobbyDialNumberSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^[+0-9 ()-]+$/u)
const regionalLobbyDialNumberSchema = lobbyDialNumberSchema.refine(
  (number) =>
    /^\+?[0-9 ()-]*\d[0-9 ()-]*$/u.test(number) &&
    number.replace(/\D/gu, "").length >= 5,
)

export const lobbyPresentationSchema = z.strictObject({
  joinMode: lobbyJoinModeSchema.default("phone-only"),
  joinPrimary: lobbyJoinPrimarySchema.optional(),
  phoneRegion: lobbyPhoneRegionSchema.optional(),
  /** Explicitly publish both regional dial-in lines when available. */
  showBothPhoneRegions: z.boolean().optional(),
  dialNumber: lobbyDialNumberSchema.optional(),
  dialNumbers: z
    .strictObject({
      il: regionalLobbyDialNumberSchema.optional(),
      uk: regionalLobbyDialNumberSchema.optional(),
    })
    .optional(),
  showPin: z.boolean().optional(),
  showQr: z.boolean().optional(),
  /** Public stage: names are never exposed unless explicitly enabled. */
  playerDisplay: z.enum(["hidden", "connected", "registered"]).optional(),
  animateConnections: z.boolean().optional(),
  lobbyTitle: z.string().trim().max(120).optional(),
  instructions: z.array(z.string().trim().min(1).max(500)).max(8).optional(),
  showConnectionStrip: z.boolean().optional(),
  showRecentPlayers: z.boolean().optional(),
})

export type LobbyPresentation = z.infer<typeof lobbyPresentationSchema>

export type LobbyPhoneRegion = z.infer<typeof lobbyPhoneRegionSchema>

export const defaultLobbyPresentation = {
  joinMode: "phone-only",
  phoneRegion: "uk",
  showPin: true,
  playerDisplay: "registered",
} as const satisfies LobbyPresentation

type SavedLobbyPresentation = LobbyPresentation & { showRoster?: boolean }

/** Read a saved policy without exposing editor-only fields to live clients. */
export function resolveSavedLobbyPresentation(
  lobby?: SavedLobbyPresentation,
  fallback: LobbyPresentation = defaultLobbyPresentation,
): LobbyPresentation {
  if (!lobby) {
    return fallback
  }

  return lobbyPresentationSchema.strip().parse({
    ...lobby,
    playerDisplay:
      lobby.playerDisplay ?? (lobby.showRoster ? "registered" : undefined),
  })
}

export function getLobbyPhoneRegion(number: string): "il" | "uk" | undefined {
  const digits = number.replace(/[^0-9]/gu, "").replace(/^00/u, "")

  if (
    /^972[2-9][0-9]{7,8}$/u.test(digits) ||
    /^0(?:[23489][0-9]{7}|[57][0-9]{8})$/u.test(digits)
  ) {
    return "il"
  }

  return /^44[0-9]{10}$/u.test(digits) ? "uk" : undefined
}

/** A server-derived shared-line requirement overrides saved presentation preferences. */
export function shouldShowLobbyPin(presentation?: {
  showPin?: unknown
  pinRequired?: unknown
}): boolean {
  return presentation?.pinRequired === true || presentation?.showPin !== false
}

export const ukSharedLine = "+443331124923"

// Resolve old saved public dial-ins without rewriting packages or inbound call routes.
export function publicLobbyLine(value: string | undefined) {
  if (!value) return value
  const digits = value.replace(/[+ ().-]/gu, "").replace(/^00/u, "")
  return /^(?:440?|0)3306131984$/u.test(digits) ? ukSharedLine : value
}

export function getAuthoredLobbyDialNumber(
  policy?: LobbyPresentation,
  legacy?: string,
): string | undefined {
  const region = policy?.phoneRegion ?? "auto"
  const authored = publicLobbyLine(policy?.dialNumber ?? legacy)

  return region === "auto"
    ? (authored ??
        policy?.dialNumbers?.il ??
        publicLobbyLine(policy?.dialNumbers?.uk))
    : (publicLobbyLine(policy?.dialNumbers?.[region]) ??
        (authored && getLobbyPhoneRegion(authored) === region
          ? authored
          : undefined))
}

function isSameLobbyPhoneLine(number: string, shared: string): boolean {
  const digits = (value: string) =>
    value.replace(/[^0-9]/gu, "").replace(/^00/u, "")
  const actual = digits(number)
  const configured = digits(shared)

  if (!actual || !configured) {
    return false
  }

  if (actual === configured) {
    return true
  }

  const country = getLobbyPhoneRegion(shared)
  let prefix: string | undefined = undefined

  if (country === "il") {
    prefix = "972"
  } else if (country === "uk") {
    prefix = "44"
  }

  return Boolean(
    prefix && actual.startsWith("0") && prefix + actual.slice(1) === configured,
  )
}

/** Publish only the chosen public line(s); alternate numbers stay private unless enabled. */
// oxlint-disable-next-line eslint/max-params -- Preserve the existing authored, legacy, assigned and shared dial-in resolver contract.
export function projectLobbyJoin(
  policy?: LobbyPresentation,
  legacy?: string,
  assigned?: (region: LobbyPhoneRegion) => string | undefined,
  shared?: (region: LobbyPhoneRegion) => string | undefined,
): Pick<
  PublicFullShowData,
  | "joinMode"
  | "joinPrimary"
  | "dialNumber"
  | "dialNumbers"
  | "showPin"
  | "pinRequired"
  | "showQr"
> {
  const joinMode = policy?.joinMode ?? "phone-only"
  const region = policy?.phoneRegion ?? "auto"
  const authoredLine = getAuthoredLobbyDialNumber(policy, legacy)
  const sharedLine =
    joinMode === "web-only" ? undefined : publicLobbyLine(shared?.(region))
  const dialNumber =
    authoredLine ?? sharedLine ?? publicLobbyLine(assigned?.(region))
  const regionalLine = (country: "il" | "uk") =>
    getAuthoredLobbyDialNumber(
      { ...policy, joinMode, phoneRegion: country },
      legacy,
    ) ??
    publicLobbyLine(shared?.(country)) ??
    publicLobbyLine(assigned?.(country))
  const dialNumbers =
    joinMode !== "web-only" && policy?.showBothPhoneRegions
      ? { il: regionalLine("il"), uk: regionalLine("uk") }
      : undefined
  const publicLines = dialNumbers
    ? [dialNumbers.il, dialNumbers.uk]
    : [dialNumber]
  const pinRequired =
    joinMode !== "web-only" &&
    publicLines.some(
      (number) =>
        number &&
        [ukSharedLine, sharedLine, shared?.("il"), shared?.("uk")].some(
          (line) => line && isSameLobbyPhoneLine(number, line),
        ),
    )
  const showPin = shouldShowLobbyPin({ showPin: policy?.showPin, pinRequired })

  return {
    joinMode,
    ...(policy?.joinPrimary ? { joinPrimary: policy.joinPrimary } : {}),
    showPin,
    ...(pinRequired ? { pinRequired: true } : {}),
    ...(policy?.showQr !== undefined ? { showQr: policy.showQr } : {}),
    ...(dialNumber && joinMode !== "web-only" ? { dialNumber } : {}),
    ...(dialNumbers && (dialNumbers.il || dialNumbers.uk)
      ? { dialNumbers }
      : {}),
  }
}

export interface PublicFullShowData {
  winners?: Array<{ title: string; imageUrl?: string | null; alt?: string }>
  contestants?: Array<{ title: string; imageUrl?: string | null; alt?: string }>
  voteCount?: number
  resolvedIndex?: number | null
  eventArtworkUrl?: string
  curtainLeftUrl?: string
  curtainRightUrl?: string
  storyRoles?: string[]
  connectedTables?: number[]
  dialNumber?: string
  dialNumbers?: Partial<Record<"il" | "uk", string>>
  seatingPlan?: boolean
  representatives?: Array<{ table: number; name: string }>
  /** Explicitly published attendance rows. Contacts and call identifiers never leave the host. */
  roster?: Array<{ id: string; label: string; connected: boolean }>
  joinMode?: z.infer<typeof lobbyJoinModeSchema>
  joinPrimary?: z.infer<typeof lobbyJoinPrimarySchema>
  showPin?: boolean
  /** Derived from the routed shared line, never from saved authoring preferences. */
  pinRequired?: boolean
  showQr?: boolean
  playerDisplay?: "hidden" | "connected" | "registered"
  animateConnections?: boolean
  /** The game's own name, shown when the host sets no join title. */
  gameTitle?: string
  lobbyTitle?: string
  instructions?: string[]
  showConnectionStrip?: boolean
  recentPlayers?: string[]
  isLive?: boolean
  tieCandidates?: PublicInterimOption[]
  tieResolvedIndex?: number | null
  round?: number
  completed?: number
  groupPage?: number
}

export interface ActiveSceneData {
  leaderboard?: {
    entries: PublicRankEntry[]
    /** Server-derived authored timeline fact; never inferred from a title. */
    isFinal?: boolean
    revealFromRank?: 3 | 5
  }
  interimResults?: PublicInterimResults | null
  answerRecap?: PublicAnswerRecap | null
  fullShow?: PublicFullShowData | null
}

// ── Studio Defaults Schema ────────────────────────────────────────────────

export const studioDefaultsSchema = z.strictObject({
  /** The show's language is independent of the editor/account language. */
  presentationLocale: z
    .enum(["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"])
    .optional(),
  /** Public lobby presentation is an explicit per-show choice. */
  lobby: lobbyPresentationSchema
    .extend({
      showRoster: z.boolean().default(false),
    })
    .optional(),
  showTheme: showThemeSelectionSchema.optional(),
  /** Native stage styling persists with the show when it is copied or exported. */
  stageLook: z.enum(["theme", "guess-off"]).optional(),
  showComposition: applicationCompositionPinSchema.optional(),
  /** Native UUIDs in storage; authored card keys during friendly show export. */
  showCompositionScopeAliases: z
    .record(z.string().min(1).max(160), z.uuid())
    .refine((value) => Object.keys(value).length <= 1024)
    .optional(),
  themeHistory: z.array(showThemeSelectionSchema).max(32).optional(),
  newQuestionMode: z.enum(["quiz", "survey"]).default("quiz"),
  leaderboardPolicy: z
    .enum(["upstream", "everyN", "cardOnly", "disabled"])
    .default("cardOnly"),
  advanceMode: z.enum(["auto", "manual"]).default("auto"),
  endOnAllAnswered: z.boolean().optional(),
  stageAnimations: cardStageAnimationsSchema.optional(),
  questionDecoration: questionDecorationSchema.optional(),
  tadazzBackground: tadazzShowBackgroundSchema.optional(),
  /** Opt-in stage overlay backed by the owner's original Motion Kit assets. */
  motionKit: z.enum(["tadazz-v4", "goldy-20261105", "legacy"]).optional(),
})

export type StudioDefaults = z.infer<typeof studioDefaultsSchema>

export function createStudioDefaults(
  input: Partial<StudioDefaults> = {},
): StudioDefaults {
  return studioDefaultsSchema.parse({
    ...input,
    ...(isLegacyShowRollback(input)
      ? {}
      : { showTheme: input.showTheme ?? createDefaultShowTheme() }),
  })
}

export const authoringMetadataSchema = z.strictObject({
  showNote: z.string().max(2000).optional(),
  posterUrl: gamePosterUrlSchema.optional(),
})

export type AuthoringMetadata = z.infer<typeof authoringMetadataSchema>

// ── QuizExtrasV2 Schema ───────────────────────────────────────────────────

export const quizExtrasV2Schema = z
  .strictObject({
    schemaVersion: z.literal(2),
    revision: z.number().int().positive(),
    quizId: z.string().min(1),
    baseDigest: z.string().length(64),
    questionIds: z.array(z.uuid()),
    timeline: z.array(timelineItemSchema),
    scenes: z.record(z.uuid(), sceneConfigSchema),
    defaults: studioDefaultsSchema,
    leaderboard: leaderboardExtrasSchema.optional(),
    teams: teamsExtrasSchema.default({
      enabled: false,
      teams: [],
      autoAssign: "roundRobin",
    }),
    audio: audioExtrasSchema.default(createDefaultAudioExtras()),
    perQuestion: perQuestionExtrasSchema.default({}),
    roster: rosterExtrasSchema.default(createDefaultRosterExtras()),
    authoring: authoringMetadataSchema.optional(),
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

    // 2. Timeline item IDs must be unique
    const timelineIdSet = new Set<string>()
    for (let i = 0; i < extras.timeline.length; i += 1) {
      const item = extras.timeline[i]

      if (timelineIdSet.has(item.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["timeline", i, "id"],
          message: "errors:extensions.duplicateTimelineItemId",
        })
      }

      timelineIdSet.add(item.id)
    }

    // 3. Question item validation
    const seenQuestionIdsInTimeline = new Set<string>()
    let questionItemCount = 0

    for (let i = 0; i < extras.timeline.length; i += 1) {
      const item = extras.timeline[i]

      if (item.kind === "question") {
        questionItemCount += 1

        if (!qIdSet.has(item.questionId)) {
          ctx.addIssue({
            code: "custom",
            path: ["timeline", i, "questionId"],
            message: `errors:extensions.orphanTimelineQuestionId:${item.questionId}`,
          })
        }

        if (seenQuestionIdsInTimeline.has(item.questionId)) {
          ctx.addIssue({
            code: "custom",
            path: ["timeline", i, "questionId"],
            message: `errors:extensions.duplicateTimelineQuestionRef:${item.questionId}`,
          })
        }

        seenQuestionIdsInTimeline.add(item.questionId)
      } else if (!(item.sceneId in extras.scenes)) {
        ctx.addIssue({
          code: "custom",
          path: ["timeline", i, "sceneId"],
          message: `errors:extensions.orphanTimelineSceneId:${item.sceneId}`,
        })
      } else if (extras.scenes[item.sceneId].kind !== item.kind) {
        ctx.addIssue({
          code: "custom",
          path: ["timeline", i, "kind"],
          message: `errors:extensions.timelineSceneKindMismatch:${item.kind}`,
        })
      } else if (item.kind === "answerRecap") {
        const recapScene = extras.scenes[item.sceneId]

        if (
          recapScene.kind === "answerRecap" &&
          recapScene.startQuestionId !== undefined
        ) {
          if (!qIdSet.has(recapScene.startQuestionId)) {
            ctx.addIssue({
              code: "custom",
              path: ["scenes", item.sceneId, "startQuestionId"],
              message: `errors:extensions.invalidRecapStartQuestion:${recapScene.startQuestionId}`,
            })
          } else if (
            !seenQuestionIdsInTimeline.has(recapScene.startQuestionId)
          ) {
            // StartQuestionId exists in the show, but has not appeared before this answerRecap item!
            ctx.addIssue({
              code: "custom",
              path: ["scenes", item.sceneId, "startQuestionId"],
              message: `errors:extensions.recapStartAfterRecap:${recapScene.startQuestionId}`,
            })
          }
        }
      }
    }

    // 4. Must contain at least one question item
    if (questionItemCount < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["timeline"],
        message: "errors:extensions.noQuestionsInTimeline",
      })
    }

    // 5. Every questionId in questionIds must be present in timeline
    for (const qId of extras.questionIds) {
      if (!seenQuestionIdsInTimeline.has(qId)) {
        ctx.addIssue({
          code: "custom",
          path: ["questionIds"],
          message: `errors:extensions.missingQuestionInTimeline:${qId}`,
        })
      }
    }

    // 6. perQuestion keys must be in questionIds
    for (const qId of Object.keys(extras.perQuestion)) {
      if (!qIdSet.has(qId)) {
        ctx.addIssue({
          code: "custom",
          path: ["perQuestion", qId],
          message: `errors:extensions.orphanQuestionExtra:${qId}`,
        })
      }
    }

    // 7. leaderboard.afterQuestionIds (if present) must be in questionIds
    if (extras.leaderboard?.afterQuestionIds) {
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

export type QuizExtrasV2 = z.infer<typeof quizExtrasV2Schema>

export const createDefaultQuizExtrasV2 = (
  quizId: string,
  questionIds: string[],
  baseDigest: string,
): QuizExtrasV2 => {
  const timeline: TimelineItem[] = questionIds.map((qId) => ({
    id: crypto.randomUUID(),
    kind: "question",
    questionId: qId,
  }))

  return {
    schemaVersion: 2,
    revision: 1,
    quizId,
    baseDigest,
    questionIds,
    timeline,
    scenes: {},
    defaults: createStudioDefaults(),
    audio: createDefaultAudioExtras(),
    teams: {
      enabled: false,
      teams: [],
      autoAssign: "roundRobin",
    },
    roster: createDefaultRosterExtras(),
    perQuestion: {},
  }
}
