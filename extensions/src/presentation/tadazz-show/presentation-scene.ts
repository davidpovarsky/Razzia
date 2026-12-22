import type { AroundTheWorldTransitionRole } from "../../core/show-themes/around-the-world"
import { BIG12_DESIGN_ID, type Big12TransitionRole } from "../../core/big12-scene"
import type { ThroughTheYearsTransitionRole } from "../../core/show-themes/through-the-years"
import { PERFECT_PAIR_THEME_VERSION } from "../../core/show-themes/perfect-pair-theme"
import type { PerfectPairTransition } from "../../core/perfect-pair-scene"
import type {
  BirthdayPerson,
  BirthdayTransition,
} from "../../core/birthday-scene"
// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
// Legacy snapshots permit unknown fields; retain their existing text coercion.
function legacyText(value: unknown): string {
  return String(value)
}
import { RAZZIA_THEME_ID } from "../../core/product-branding"
import { isNativeFinaleContentPending } from "../../core/platform-opening"
import type { Status } from "@razzia/common/types/game/status"
import { isLegacyShowRollback } from "../../core/show-themes/selection"
import { isOriginalThemeId } from "../../core/show-themes/original-theme-families"
import { isCompiledOriginalThemeVersion } from "../../core/show-themes/approved-theme-versions"
import type {
  ActiveSceneData,
  PublicRankEntry,
} from "../../core/studio-timeline-schema"
import type {
  AnswerVisual,
  AnswerImageTreatment,
  Interlude,
} from "../../core/media"
import type { RevealDistributionSnapshot } from "../../core/reveal"
import type { TeamDefinition } from "../../core"
import {
  resolveEffectiveCardBackground,
  type CardBackgroundOverride,
} from "../../core/card-appearance"
import { calculateAggregatePercentages } from "../reveal-timeline"
import { projectTeamScores } from "../team-scoring"
import type {
  StageLeaderEntry,
  StageQuestion,
  StageRevealInput,
  StageWinner,
} from "./TadazzStage"

export type ShowRole = "manager" | "player" | "spectator"

/** Minimal shape of the authoritative extension envelope used by the show. */
export interface ShowEnvelope {
  pause?: { paused: boolean }
  gameId?: string
  epoch?: number
  seq?: number
  phase?: string
  questionId?: string | null
  startedAt?: number
  extras: Record<string, unknown>
}

export interface ShowInput {
  role: ShowRole
  isConnected: boolean
  status: { name: Status; data: Record<string, unknown> } | null
  envelope: ShowEnvelope | null
  questionStates: { current: number; total: number | null } | null
}

export interface SceneDescriptor {
  big12Role?: Big12TransitionRole
  throughTheYears?: ThroughTheYearsTransitionRole
  aroundTheWorld?: AroundTheWorldTransitionRole
  throughTheYearsPhoto?: string
  birthday?: BirthdayPerson | BirthdayTransition
  perfectPair?: PerfectPairTransition
  preset?: string
  round?: number
  roundNumber?: number
  recapItems?: Array<{
    label: string
    image?: string
    alt?: string
    imageTreatment?: AnswerImageTreatment
  }>
  id?: string
  kind: string
  title?: string
  subtitle?: string
  description?: string
  mediaUrl?: string
  mediaType?: "image" | "video" | "audio"
  mediaFit?: "contain" | "cover"
  showControls?: boolean
  muted?: boolean
  loop?: boolean
  volume?: number
  durationMs?: number
  maxItemsPerPage?: number
  durationSeconds?: number
  advance?: string
  lottieUrl?: string
  lottieFit?: "contain" | "cover"
  lottieLoop?: boolean
  lottieSpeed?: number
  overlayAnimations?: unknown[]
  endBehavior?: "holdFrame" | "advanceNext" | "fadeToTitle"
  background?: Partial<CardBackgroundOverride> & { mode?: string }
  stageLayout?: "card" | "cinema"
  textOverlay?: boolean
}

export type ShowScene =
  | { kind: "connecting"; key: string }
  | { kind: "lobby"; key: string; inviteCode?: string; text?: string }
  | { kind: "wait"; key: string; text: string }
  | { kind: "start"; key: string; subject: string; time: number }
  | {
      kind: "prepared"
      key: string
      questionNumber: number
      totalAnswers: number
    }
  | {
      kind: "question"
      key: string
      question: StageQuestion
      questionType?: string
      questionMediaType?: string
      media?: QuestionMediaRef
    }
  | {
      kind: "voting"
      key: string
      question: StageQuestion
      questionType: string
      questionMediaType?: string
      seconds: number | null
      remainingSeconds: number | null
      votingStartsAt?: number
      votingEndsAt?: number
      totalPlayers: number
      answers: string[]
      options?: unknown
      media?: QuestionMediaRef
      answersOnly?: boolean
      fullQuestion?: string
    }
  | {
      kind: "results"
      key: string
      question: StageQuestion
      questionType: string
      questionMediaType?: string
      reveal: StageRevealInput
      estimation?: RevealDistributionSnapshot["estimation"]
      responders?: { responders: number; eligible: number }
      note?: string
    }
  | {
      kind: "player-result"
      key: string
      correct: boolean
      message: string
      points: number
      myPoints: number
      rank: number
      aheadOfMe: string | null
    }
  | {
      kind: "leaderboard"
      key: string
      previous: StageLeaderEntry[]
      entries: StageLeaderEntry[]
    }
  | {
      kind: "finale"
      key: string
      winner: StageWinner | null
      rank?: number
      subject?: string
    }
  | {
      kind: "summary"
      key: string
      subject: string
      totalPlayers: number
      totalQuestions: number
    }
  | {
      kind: "scene"
      key: string
      scene: SceneDescriptor
      activeSceneData?: ActiveSceneData
      startedAt?: number
      stepIndex?: number
      elapsedMs?: number
      paused?: boolean
    }
  | { kind: "interlude"; key: string; interlude: Interlude; startedAt?: number }

export interface QuestionMediaRef {
  type: string
  url: string
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {}

const NO_TIME_LIMIT = -1

/** Build the stage question from authoritative status + answerVisuals (by answerIndex). */
export function buildStageQuestion(input: {
  text: string
  keyText?: string
  answers: string[]
  answerCount?: number
  visuals?: AnswerVisual[]
  questionId?: string | null
  questionStates: ShowInput["questionStates"]
  teams?: StageQuestion["teams"]
  note?: string
  questionImage?: string
  photoAlt?: string
  round?: number
}): StageQuestion {
  const {
    text,
    keyText,
    answers,
    visuals,
    questionStates,
    note,
    questionImage,
    photoAlt,
  } = input
  const number = questionStates?.current ?? 1
  const roundMatch = /^Round\s+(\d+)\b/i.exec(keyText ?? text)
  const round = input.round ?? (roundMatch ? Number(roundMatch[1]) : null)

  return {
    key: `${keyText ?? text}#${number}`,
    question: text,
    number,
    totalQuestions: questionStates?.total ?? null,
    teams: input.teams,
    answerCount: input.answerCount ?? answers.length,
    hasAnswerImages: Boolean(
      visuals?.some((visual) => visual.url && visual.display !== "text"),
    ),
    round,
    ...(note ? { note } : {}),
    ...(questionImage ? { questionImage, photoAlt: photoAlt || text } : {}),
    options: answers.map((label, index) => {
      const visual = visuals?.find((v) => v.answerIndex === index)
      const showImage = Boolean(
        visual?.url &&
        (visual.display === undefined ||
          visual.display === "image" ||
          visual.display === "both"),
      )

      return {
        label,
        ...(showImage && visual?.display !== "text"
          ? { display: visual?.display }
          : {}),
        image: showImage ? visual?.url : undefined,
        ...(visual?.imageTreatment
          ? { imageTreatment: visual.imageTreatment }
          : {}),
        alt: visual?.alt || label || `Choice ${index + 1}`,
      }
    }),
  }
}

/** Read only current, already-public team totals; never reuse leaderboard data. */
function currentQuestionTeamScores(
  envelope: ShowEnvelope | null,
  questionId: unknown,
): StageQuestion["teams"] {
  if (
    !envelope ||
    !isTadazzV4Active(envelope) ||
    typeof questionId !== "string" ||
    questionId.length === 0 ||
    questionId !== envelope.questionId ||
    (envelope.phase !== "question" && envelope.phase !== "responses") ||
    typeof envelope.epoch !== "number" ||
    !Number.isSafeInteger(envelope.epoch) ||
    envelope.epoch < 0 ||
    typeof envelope.seq !== "number" ||
    !Number.isSafeInteger(envelope.seq) ||
    envelope.seq < 0
  ) {
    return undefined
  }

  const { extras } = envelope
  const raw = extras.teamScores

  if (asRecord(extras.teams).enabled !== true || !Array.isArray(raw)) {
    return undefined
  }

  const ids = new Set<string>()
  const teams: NonNullable<StageQuestion["teams"]> = []

  for (const value of raw) {
    const row = asRecord(value)

    if (
      typeof row.id !== "string" ||
      row.id.trim().length === 0 ||
      ids.has(row.id) ||
      typeof row.name !== "string" ||
      row.name.trim().length === 0 ||
      typeof row.points !== "number" ||
      !Number.isFinite(row.points)
    ) {
      return undefined
    }

    ids.add(row.id)
    teams.push({ id: row.id, name: row.name, score: row.points })
  }

  return teams
}

/** Answer visuals are only trusted when they belong to the current answer set. */
export function currentAnswerVisuals(
  envelope: ShowEnvelope | null,
  answersCount: number,
): AnswerVisual[] | undefined {
  const raw = envelope?.extras.answerVisuals as AnswerVisual[] | undefined

  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined
  }

  if (raw.some((v) => v.answerIndex >= answersCount)) {
    return undefined
  }

  return raw
}

/** Counts/percentages for a reveal — server snapshot first, otherwise responses. */
export function buildReveal(input: {
  answersCount: number
  responses: Record<number, number>
  solutions?: number[]
  snapshot?: RevealDistributionSnapshot
  note?: string
}): StageRevealInput {
  const { answersCount, responses, solutions, snapshot, note } = input
  const counts = Array.from({ length: answersCount }, (_, i) => {
    const fromSnapshot = snapshot?.options?.[i]?.count

    return Math.max(0, (fromSnapshot ?? responses[i] ?? 0) || 0)
  })
  let percentages: number[] | undefined = undefined

  if (snapshot?.options) {
    percentages = counts.map((_, i) => snapshot.options?.[i]?.percentage ?? 0)
  } else {
    const denominator = (() => {
      if (snapshot && snapshot.totalResponders > 0) {
        return snapshot.totalResponders
      }

      if (snapshot && snapshot.eligiblePlayers > 0) {
        return snapshot.eligiblePlayers
      }

      return undefined
    })()
    const map = calculateAggregatePercentages(responses, denominator)
    percentages = counts.map((_, i) => map[i] ?? 0)
  }

  const sol = solutions ?? snapshot?.solutions
  const isQuiz = Array.isArray(sol) && sol.length > 0

  return {
    counts,
    percentages,
    mode: isQuiz ? "quiz" : "survey",
    solutions: isQuiz ? sol : undefined,
    ...(note ? { note } : {}),
  }
}

interface TeamsExtras {
  enabled?: boolean
  teams?: TeamDefinition[]
  assignments?: Record<string, string>
}

interface PlayerLike {
  id: string
  clientId?: string
  username: string
  points: number
  streak?: number
  connected?: boolean
}

/** Individual or team leaderboard entries from authoritative players. */
export function leaderboardEntries(
  players: PlayerLike[],
  teams: TeamsExtras | undefined,
): StageLeaderEntry[] {
  if (teams?.enabled && teams.teams && teams.teams.length >= 2) {
    return projectTeamScores(teams.teams, players, teams.assignments ?? {}).map(
      (t) => ({
        id: `team:${t.team.id}`,
        name: t.team.name,
        score: t.totalPoints,
      }),
    )
  }

  return players.map((p) => ({
    id: p.id,
    name: p.username,
    score: p.points || 0,
    ...(typeof p.streak === "number" ? { streak: p.streak } : {}),
  }))
}

export function sceneRankEntries(
  entries: PublicRankEntry[] | undefined,
): StageLeaderEntry[] {
  return (entries ?? []).map((e) => ({
    id: `rank:${e.displayName}`,
    name: e.displayName,
    score: e.points,
  }))
}

/** Winner (or joint winners) from ranked entries; null when nobody scored. */
export function resolveWinner(
  ranked: Array<{ name: string; score: number }>,
): StageWinner | null {
  const sorted = [...ranked].sort((a, b) => b.score - a.score)
  const { 0: best } = sorted

  if (!best || !(best.score > 0)) {
    return null
  }

  const joint = sorted.filter((e) => e.score === best.score).map((e) => e.name)

  return { name: joint.join(" & "), score: best.score }
}

function sceneKey(envelope: ShowEnvelope | null, suffix: string): string {
  return `${envelope?.gameId ?? ""}:${envelope?.epoch ?? 0}:${suffix}`
}

/**
 * Computes the single authoritative presentation scene. Server timeline
 * scenes/interludes take precedence over the Razzia status (same rule as the
 * legacy GameWrapper). Every Razzia status maps to a TADAZZ screen; there is
 * no fallback to the legacy UI.
 */
export function computeShowScene(input: ShowInput): ShowScene {
  const { envelope, status, role, questionStates: counter } = input
  const extras = envelope?.extras ?? {}
  const selection = asRecord(asRecord(extras.defaults).showTheme)
  const perfectPair = selection.id === "perfect-pair" && selection.version === PERFECT_PAIR_THEME_VERSION
  const perfectPairRound =
    perfectPair && typeof extras.perfectPairRound === "number"
      ? extras.perfectPairRound
      : undefined
  const big12 = selection.id === BIG12_DESIGN_ID
  const authoredRound =
    big12 && typeof extras.big12Round === "number"
      ? extras.big12Round
      : typeof extras.celebrationRound === "number"
        ? extras.celebrationRound
        : perfectPairRound
  const originalQuestionImages =
    isTadazzV4Active(envelope) &&
    typeof selection.id === "string" &&
    isOriginalThemeId(selection.id) &&
    typeof selection.version === "string" &&
    isCompiledOriginalThemeVersion(selection.id, selection.version)

  if (envelope?.phase === "scene") {
    const scene = extras.currentScene as SceneDescriptor | undefined
    const step = extras.activeTimelineStep as
      { kind?: string; stepIndex?: number; sceneId?: string } | undefined

    if (scene || (step && step.kind !== "question")) {
      const descriptor: SceneDescriptor = scene ?? {
        kind: step?.kind ?? "transition",
        id: step?.sceneId,
      }

      return {
        kind: "scene",
        key: sceneKey(
          envelope,
          `scene:${descriptor.id ?? descriptor.kind}:${step?.stepIndex ?? ""}`,
        ),
        scene: descriptor,
        activeSceneData: extras.activeSceneData as ActiveSceneData | undefined,
        startedAt: envelope.startedAt,
        stepIndex: step?.stepIndex,
        elapsedMs:
          typeof extras.sceneElapsedMs === "number"
            ? extras.sceneElapsedMs
            : undefined,
        paused: envelope.pause?.paused,
      }
    }
  }

  if (envelope?.phase === "interlude" && extras.interlude) {
    return {
      kind: "interlude",
      key: sceneKey(envelope, "interlude"),
      interlude: extras.interlude as Interlude,
      startedAt: envelope.startedAt,
    }
  }

  // The closing snapshot precedes the final native status. Retain the painted
  // ending while its winner/summary arrives, never replay the previous question.
  if (
    isNativeFinaleContentPending({
      presentationLaunch: extras.presentationLaunch,
      activeTimelineStep: extras.activeTimelineStep,
      statusName: status?.name,
    })
  ) {
    return { kind: "wait", key: "wait:finale-content", text: "" }
  }

  if (!status) {
    return input.isConnected
      ? { kind: "wait", key: "wait:initial", text: "game:waitingForPlayers" }
      : { kind: "connecting", key: "connecting" }
  }

  const data = asRecord(status.data)
  const activeQuestion = asRecord(extras.activeTimelineStep)

  if (
    (typeof data.questionId === "string" &&
      activeQuestion.kind === "question" &&
      typeof activeQuestion.questionId === "string" &&
      data.questionId !== activeQuestion.questionId) ||
    (typeof data.questionId === "string" &&
      envelope?.questionId &&
      data.questionId !== envelope.questionId) ||
    (typeof data.questionNumber === "number" &&
      counter &&
      data.questionNumber !== counter.current)
  ) {
    return {
      kind: "wait",
      key: "wait:question-content",
      text: "game:waitingForAnswers",
    }
  }

  // UPDATE_QUESTION and the content status arrive as separate socket events.
  // Never combine the new counter with the preceding question's content.
  const questionStates =
    typeof data.questionNumber === "number" &&
    Number.isInteger(data.questionNumber) &&
    data.questionNumber > 0
      ? { current: data.questionNumber, total: counter?.total ?? null }
      : counter
  const qNumber = questionStates?.current ?? 0
  const teams = currentQuestionTeamScores(envelope, data.questionId)

  switch (status.name) {
    case "SHOW_ROOM":
      if (role === "player") {
        return {
          kind: "wait",
          key: "wait:room",
          text:
            typeof data.text === "string"
              ? data.text
              : "game:waitingForPlayers",
        }
      }

      return {
        kind: "lobby",
        key: "lobby",
        inviteCode:
          typeof data.inviteCode === "string" ? data.inviteCode : undefined,
        text: typeof data.text === "string" ? data.text : undefined,
      }

    case "WAIT":
      return {
        kind: "wait",
        key: `wait:${legacyText(data.text ?? "")}:${qNumber}`,
        text: legacyText(data.text ?? ""),
      }

    case "SHOW_START":
      return {
        kind: "start",
        key: "start",
        subject: legacyText(data.subject ?? ""),
        time: Number(data.time) || 0,
      }

    case "SHOW_PREPARED":
      return {
        kind: "prepared",
        key: `prepared:${Number(data.questionNumber) || qNumber}`,
        questionNumber: Number(data.questionNumber) || qNumber,
        totalAnswers: Number(data.totalAnswers) || 0,
      }

    case "SHOW_QUESTION": {
      const media = asRecord(data.media)
      const answerCount = Number(data.totalAnswers) || 0
      const visuals = currentAnswerVisuals(envelope, answerCount)
      const hasAnswerImages = visuals?.some(
        (visual) => visual.url && visual.display !== "text",
      )
      const question = buildStageQuestion({
        text: legacyText(data.question ?? ""),
        answers: [],
        answerCount,
        visuals,
        questionImage:
          media.type === "image" &&
          (big12 || perfectPair || originalQuestionImages || (answerCount === 4 && !hasAnswerImages)) &&
          typeof media.url === "string"
            ? media.url
            : undefined,
        questionId: envelope?.questionId,
        questionStates,
        teams,
        round: authoredRound,
      })

      return {
        kind: "question",
        key: `question:${question.key}`,
        question: {
          ...question,
          entranceSeconds:
            typeof data.answerTimerSeconds === "number" &&
            Number.isFinite(data.answerTimerSeconds) &&
            data.answerTimerSeconds > 0
              ? data.answerTimerSeconds
              : undefined,
        },
        questionType:
          typeof data.questionType === "string" ? data.questionType : undefined,
        questionMediaType:
          typeof data.questionMediaType === "string"
            ? data.questionMediaType
            : undefined,
        media:
          typeof media.url === "string"
            ? { type: legacyText(media.type ?? ""), url: media.url }
            : undefined,
      }
    }

    case "SELECT_ANSWER": {
      const answers = Array.isArray(data.answers)
        ? (data.answers as string[])
        : []
      const fullQuestion = legacyText(data.question ?? "")
      const answersOnly = Boolean(data.answersOnly)
      const media = asRecord(data.media)
      const mediaRef =
        typeof media.url === "string"
          ? { type: legacyText(media.type ?? ""), url: media.url }
          : undefined
      const visuals = currentAnswerVisuals(envelope, answers.length)
      const hasAnswerImages = Boolean(
        visuals?.some(
          (v) => v.url && (v.display === "image" || v.display === "both"),
        ),
      )
      const hasStageQuestionImage =
        mediaRef?.type.toLowerCase() === "image" &&
        (big12 || perfectPair || originalQuestionImages
          ? !(role === "player" && answersOnly)
          : !hasAnswerImages && answers.length === 4)
      const question = buildStageQuestion({
        text: role === "player" && answersOnly ? "" : fullQuestion,
        keyText: fullQuestion,
        answers,
        visuals,
        questionId: envelope?.questionId,
        questionStates,
        teams,
        round: authoredRound,
        questionImage: hasStageQuestionImage ? mediaRef?.url : undefined,
        photoAlt: fullQuestion,
      })
      const time = Number(data.time)
      const startsAt =
        typeof data.votingStartsAt === "number"
          ? data.votingStartsAt
          : undefined
      const endsAt =
        typeof data.votingEndsAt === "number" ? data.votingEndsAt : undefined
      const inferredTime = (() => {
        if (startsAt !== undefined && endsAt !== undefined) {
          return (endsAt - startsAt) / 1000
        }

        if (typeof data.remainingTime === "number") {
          return data.remainingTime
        }

        return 0
      })()
      const timedSeconds =
        Number.isFinite(time) && time > 0 ? time : inferredTime

      return {
        kind: "voting",
        key: `voting:${question.key}`,
        question,
        questionType: legacyText(data.questionType ?? "single"),
        questionMediaType:
          typeof media.type === "string" ? media.type : undefined,
        seconds:
          time !== NO_TIME_LIMIT &&
          Number.isFinite(timedSeconds) &&
          timedSeconds > 0
            ? timedSeconds
            : null,
        remainingSeconds:
          typeof data.remainingTime === "number" ? data.remainingTime : null,
        votingStartsAt:
          typeof data.votingStartsAt === "number"
            ? data.votingStartsAt
            : undefined,
        votingEndsAt:
          typeof data.votingEndsAt === "number" ? data.votingEndsAt : undefined,
        totalPlayers: Number(data.totalPlayer) || 0,
        answers,
        options: data.options,
        media: mediaRef,
        answersOnly,
        fullQuestion,
      }
    }

    case "SHOW_RESPONSES": {
      const media = asRecord(data.media)
      const answers = Array.isArray(data.answers)
        ? (data.answers as string[])
        : []
      const note = typeof data.note === "string" ? data.note : undefined
      const question = buildStageQuestion({
        text: legacyText(data.question ?? ""),
        answers,
        visuals: currentAnswerVisuals(envelope, answers.length),
        questionId: envelope?.questionId,
        questionStates,
        teams,
        round: authoredRound,
        note,
        questionImage:
          (big12 || perfectPair || originalQuestionImages) &&
          media.type === "image" &&
          typeof media.url === "string"
            ? media.url
            : undefined,
      })
      const rawSnapshot = extras.revealDistribution as
        RevealDistributionSnapshot | undefined
      const snapshotValid =
        rawSnapshot &&
        (questionStates
          ? rawSnapshot.questionIndex === questionStates.current - 1
          : true) &&
        (!rawSnapshot.questionId ||
          !envelope?.questionId ||
          rawSnapshot.questionId === envelope.questionId)
      const snapshot = snapshotValid ? rawSnapshot : undefined

      return {
        kind: "results",
        key: `results:${question.key}`,
        question,
        questionType: legacyText(data.type ?? "single"),
        questionMediaType:
          typeof media.type === "string" ? media.type : undefined,
        reveal: buildReveal({
          answersCount: answers.length,
          responses: asRecord(data.responses) as Record<number, number>,
          solutions: Array.isArray(data.solutions)
            ? (data.solutions as number[])
            : undefined,
          snapshot,
          note,
        }),
        estimation: snapshot?.estimation,
        responders: snapshot
          ? {
              responders: snapshot.totalResponders,
              eligible: snapshot.eligiblePlayers,
            }
          : undefined,
        note,
      }
    }

    case "SHOW_RESULT":
      return {
        kind: "player-result",
        key: `result:${qNumber}`,
        correct: Boolean(data.correct),
        message: legacyText(data.message ?? ""),
        points: Number(data.points) || 0,
        myPoints: Number(data.myPoints) || 0,
        rank: Number(data.rank) || 0,
        aheadOfMe: typeof data.aheadOfMe === "string" ? data.aheadOfMe : null,
      }

    case "SHOW_LEADERBOARD": {
      const leaderboardTeams = extras.teams as TeamsExtras | undefined
      const previous = leaderboardEntries(
        (data.oldLeaderboard as PlayerLike[]) ?? [],
        leaderboardTeams,
      )
      const entries = leaderboardEntries(
        (data.leaderboard as PlayerLike[]) ?? [],
        leaderboardTeams,
      )

      return {
        kind: "leaderboard",
        key: `leaderboard:${qNumber}`,
        previous,
        entries,
      }
    }

    case "FINISHED": {
      const top = Array.isArray(data.top)
        ? (data.top as Array<{ username: string; points: number }>)
        : []

      return {
        kind: "finale",
        key: "finale",
        winner: resolveWinner(
          top.map((p) => ({ name: p.username, score: p.points || 0 })),
        ),
        rank:
          role === "player" && typeof data.rank === "number"
            ? data.rank
            : undefined,
        subject: typeof data.subject === "string" ? data.subject : undefined,
      }
    }

    case "SUMMARY":
      return {
        kind: "summary",
        key: "summary",
        subject: legacyText(data.subject ?? ""),
        totalPlayers: Number(data.totalPlayers) || 0,
        totalQuestions: Number(data.totalQuestions) || 0,
      }

    default:
      return {
        kind: "wait",
        key: `wait:unknown:${String(status.name)}`,
        text: "",
      }
  }
}

/** Split socket deliveries must not replace the currently painted scene. */
export function isShowSceneContentPending(scene: ShowScene): boolean {
  return (
    scene.kind === "wait" &&
    (scene.key === "wait:question-content" ||
      scene.key === "wait:finale-content")
  )
}

/** Per-card / per-scene authored background (card mode) overrides the show backdrop. */
export function resolveStageBackdrop(
  envelope: ShowEnvelope | null,
): CardBackgroundOverride | null {
  const extras = envelope?.extras ?? {}
  const scene = extras.currentScene as SceneDescriptor | undefined
  const raw =
    (extras.cardBackground as CardBackgroundOverride | undefined) ??
    (scene?.background as CardBackgroundOverride | undefined)
  const effective = resolveEffectiveCardBackground(raw)

  if (effective.mode !== "card" || (!effective.url && !effective.fill)) {
    return null
  }

  return {
    url: effective.url,
    ...(effective.fill ? { fill: effective.fill } : {}),
    fit: effective.fit === "contain" ? "contain" : "cover",
    position: effective.position,
    overlayOpacity: effective.overlayOpacity,
    ...(effective.treatment ? { treatment: effective.treatment } : {}),
  }
}

/** Global show activation: on for every game unless the show opts back to legacy. */
export function isTadazzShowActive(
  envelope: ShowEnvelope | null | undefined,
): boolean {
  const defaults = envelope?.extras?.defaults as
    | { motionKit?: string; showTheme?: { id?: string; version?: string } }
    | undefined

  return (
    !isLegacyShowRollback(defaults) &&
    !(
      defaults?.showTheme?.id === RAZZIA_THEME_ID &&
      defaults.showTheme.version === "1.0.0"
    )
  )
}

/** Whether the active show stage uses the v4 design kit (default: true unless goldy-20261105 or legacy). */
export function isTadazzV4Active(
  envelope: ShowEnvelope | null | undefined,
): boolean {
  const defaults = envelope?.extras?.defaults as
    | { motionKit?: string; showTheme?: { id?: string; version?: string } }
    | undefined

  return (
    isTadazzShowActive(envelope) && defaults?.motionKit !== "goldy-20261105"
  )
}
