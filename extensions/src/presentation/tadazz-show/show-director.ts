import { aroundTheWorldClip } from "../../core/show-themes/around-the-world"
import { perfectPairClip } from "../../core/perfect-pair-scene"
import { BIG12_DESIGN_ID } from "../../core/big12-scene"
import { throughTheYearsClip } from "../../core/show-themes/through-the-years"
import { displayLobbyDialNumbers } from "../room-join/contract"
// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
// oxlint-disable no-await-in-loop -- Scene choreography and ordered stage operations must complete before the next step starts.
import type { AnswerImageTreatment } from "../../core/media"
import type { RecapPlayback } from "./recap-playback"
import type { StageSceneText } from "./stage-scene-caption"
import {
  isFullShowScene,
  type FullShowInput,
  type FullShowScene,
} from "../tadazz-v4/FullShowScenes"
import {
  isShowSceneContentPending,
  type ShowScene,
  type SceneDescriptor,
} from "./presentation-scene"
import type {
  StageLeaderEntry,
  StageMode,
  StageQuestion,
  StageRevealInput,
  StageWinner,
  TadazzStageHandle,
} from "./TadazzStage"

/** Shared by native scene planning and editor controls for the same authored content. */
export function hasAuthoredCinematicContent(
  scene: Pick<SceneDescriptor, "mediaUrl" | "lottieUrl" | "overlayAnimations">,
): boolean {
  return Boolean(
    scene.mediaUrl ||
    scene.lottieUrl ||
    (scene.overlayAnimations?.length ?? 0) > 0,
  )
}

/** Foreground audio and authored Lottie keep their existing shared media owner. */
export function usesSharedScenePresenter(scene: SceneDescriptor): boolean {
  return (
    (scene.kind === "media" && scene.mediaType === "audio") ||
    (scene.kind === "animation" &&
      Boolean(scene.lottieUrl) &&
      !isFullShowScene(scene.preset ?? ""))
  )
}

/** One call on the stage handle. The director never invents data. */
export type StageStep =
  | {
      op: "showIntro"
      text?: StageSceneText
    }
  | {
      op: "showQuestion"
      question: StageQuestion
    }
  | {
      op: "presentOptions"
      question: StageQuestion
    }
  | {
      op: "nextQuestion"
      question: StageQuestion
    }
  | {
      op: "openVoting"
      question?: StageQuestion
      seconds: number | null
      deadlineMs?: number
    }
  | {
      op: "lockVoting"
    }
  | {
      op: "revealResults"
      reveal: StageRevealInput
    }
  | {
      op: "showLeaderboard"
      entries: StageLeaderEntry[]
      title?: string
      revealFromRank?: 3 | 5
    }
  | {
      op: "updateLeaderboard"
      entries: StageLeaderEntry[]
      title?: string
      revealFromRank?: 3 | 5
    }
  | {
      op: "playZZWipe"
      thenCustom: boolean
      interlude?: {
        title: string
        subtitle?: string
      }
    }
  | {
      op: "showFinale"
      winner: StageWinner | null
      text?: StageSceneText
    }
  | {
      op: "showFullShowScene"
      scene: FullShowScene
      data: FullShowInput
    }
  | {
      op: "showTopPick"
      authoredRound?: number
      question?: StageQuestion
      counts?: number[]
      topIndex?: number | null
      emptyMessage?: string
      title?: string
      subtitle?: string
    }
  | {
      op: "showRoundRecap"
      winners: Array<{
        label: string
        image?: string
        alt?: string
        imageTreatment?: AnswerImageTreatment
      }>
      maxItemsPerPage?: number
      playback: RecapPlayback
      round?: number | null
      title?: string
      subtitle?: string
    }
  | {
      op: "showInterlude"
      title: string
      subtitle?: string
    }
  | {
      op: "custom"
    }
  | {
      op: "hold"
      ms: number
    }

export interface StageSnapshot {
  theme?: { id: string; version: string }
  questionKey: string | null
  mode: StageMode
}

/** Timing snapshots patch the current scene; only presentation changes enter it. */
export function showSceneTransitionIdentity(scene: ShowScene): string {
  if (
    scene.kind === "voting" ||
    (scene.kind === "scene" &&
      scene.scene.kind === "animation" &&
      isFullShowScene(scene.scene.preset ?? ""))
  ) {
    return scene.key
  }

  if (scene.kind === "scene") {
    // Pause/resume changes startedAt and every broadcast refreshes elapsedMs.
    // Neither may interrupt and restart the already-painted authored scene.
    return JSON.stringify({
      kind: scene.kind,
      key: scene.key,
      scene: scene.scene,
      activeSceneData: scene.activeSceneData,
      stepIndex: scene.stepIndex,
    })
  }

  return JSON.stringify(scene)
}

/** Hold between the old and the new leaderboard (legacy Razzia timing). */
export const LEADERBOARD_UPDATE_DELAY_MS = 1600

const QUESTION_EXIT_KINDS = new Set([
  "results",
  "leaderboard",
  "player-result",
  "scene",
  "interlude",
])
const isQuestionScene = (s: ShowScene | null) =>
  s?.kind === "question" || s?.kind === "voting" || s?.kind === "results"
const sameEntries = (a: StageLeaderEntry[], b: StageLeaderEntry[]) =>
  a.length === b.length &&
  a.every((e, i) => e.id === b[i]?.id && e.score === b[i]?.score)

/**
 * Maps an authoritative scene change to the reference animation methods:
 *  question     → showQuestion() | nextQuestion() (ZZ wipe when leaving a previous question)
 *  voting       → openVoting(server seconds, question with answers)
 *  results      → lockVoting() (always played) + revealResults(server snapshot)
 *  leaderboard  → showLeaderboard(old) + updateLeaderboard(new)
 *  prepared     → playZZWipe() covering into the branded "Question N" card
 *  finale       → showFinale(real winner | null)
 *  scene kinds  → leaderboard/interimResults/transition/opening/closing as above
 */
export /* oxlint-disable max-params -- Preserve the existing positional protocol/animation API; changing callers is outside this lint repair. */
function planTransition(
  prev: ShowScene | null,
  next: ShowScene,
  stage: StageSnapshot,
  now = Date.now(),
): StageStep[] {
  if (isShowSceneContentPending(next)) {
    return []
  }

  const leavingQuestion =
    prev !== null &&
    (QUESTION_EXIT_KINDS.has(prev.kind) ||
      (isQuestionScene(prev) &&
        "question" in prev &&
        "question" in next &&
        prev.question.key !==
          (
            next as {
              question: StageQuestion
            }
          ).question.key))

  switch (next.kind) {
    case "question": {
      if (
        stage.questionKey === next.question.key &&
        (stage.mode === "question" || stage.mode === "voting")
      ) {
        return []
      }

      return [
        leavingQuestion && stage.mode !== "custom"
          ? {
              op: "nextQuestion",
              question: next.question,
            }
          : {
              op: "showQuestion",
              question: next.question,
            },
      ]
    }

    case "voting": {
      const steps: StageStep[] = []
      // Answers and the clock enter together; never await card choreography.
      const remaining = next.remainingSeconds ?? next.seconds
      steps.push({
        op: "openVoting",
        question: next.question,
        seconds: next.seconds,
        deadlineMs:
          next.votingEndsAt ??
          (remaining !== null && remaining !== undefined
            ? now + remaining * 1000
            : undefined),
      })

      return steps
    }

    case "results": {
      const steps: StageStep[] = []
      const onStage =
        stage.questionKey === next.question.key &&
        (stage.mode === "voting" ||
          stage.mode === "question" ||
          stage.mode === "locked" ||
          stage.mode === "results")

      if (!onStage) {
        steps.push({
          op: "showQuestion",
          question: next.question,
        })
      } else {
        steps.push({
          op: "presentOptions",
          question: next.question,
        })

        if (stage.mode === "voting" || stage.mode === "question") {
          steps.push({
            op: "lockVoting",
          })
        }
      }

      if (next.question.options.length > 0) {
        steps.push({
          op: "revealResults",
          reveal: next.reveal,
        })
      }

      return steps
    }

    case "leaderboard": {
      const steps: StageStep[] = []
      const start = next.previous.length > 0 ? next.previous : next.entries
      steps.push(
        stage.mode === "leaderboard"
          ? {
              op: "updateLeaderboard",
              entries: start,
            }
          : {
              op: "showLeaderboard",
              entries: start,
            },
      )

      if (
        next.previous.length > 0 &&
        !sameEntries(next.previous, next.entries)
      ) {
        steps.push({
          op: "hold",
          ms: LEADERBOARD_UPDATE_DELAY_MS,
        })
        steps.push({
          op: "updateLeaderboard",
          entries: next.entries,
        })
      }

      return steps
    }

    case "finale":
      if (
        stage.theme?.id === BIG12_DESIGN_ID &&
        prev?.kind === "scene" &&
        prev.scene.kind === "closing"
      ) {
        return []
      }

      // An authored closing may already own this exact winner screen. Keep its
      // painted finale when the server commits FINISHED after the closing hold.
      if (
        stage.mode === "finale" &&
        prev?.kind === "scene" &&
        prev.scene.kind === "closing" &&
        !hasAuthoredCinematicContent(prev.scene)
      ) {
        const previousWinner = topWinner(
          prev.activeSceneData?.leaderboard?.entries,
        )

        if (
          previousWinner?.name === next.winner?.name &&
          previousWinner?.score === next.winner?.score
        ) {
          return []
        }
      }

      return [
        {
          op: "showFinale",
          winner: next.winner,
        },
      ]

    case "prepared":
      return isQuestionScene(prev) ||
        prev?.kind === "leaderboard" ||
        prev?.kind === "player-result"
        ? [
            {
              op: "playZZWipe",
              thenCustom: true,
            },
          ]
        : [
            {
              op: "custom",
            },
          ]

    case "interlude": {
      if (next.interlude.kind === "title" && next.interlude.title) {
        return [
          {
            op: "showInterlude",
            title: next.interlude.title,
          },
        ]
      }

      return [
        {
          op: "custom",
        },
      ]
    }

    case "scene":
      return planScene(prev, next, stage)

    case "wait":
      if (
        isQuestionScene(prev) ||
        stage.mode === "voting" ||
        stage.mode === "question" ||
        Boolean(stage.questionKey)
      ) {
        return []
      }

      return [
        {
          op: "custom",
        },
      ]

    default:
      return stage.mode === "custom"
        ? [
            {
              op: "custom",
            },
          ]
        : [
            {
              op: "custom",
            },
          ]
  }
}

/* oxlint-enable max-params */
function planScene(
  prev: ShowScene | null,
  next: Extract<
    ShowScene,
    {
      kind: "scene"
    }
  >,
  stage: StageSnapshot,
): StageStep[] {
  const { scene, activeSceneData } = next
  if (
    stage.theme?.id === BIG12_DESIGN_ID &&
    (scene.kind === "opening" || scene.kind === "closing" ||
      (scene.kind === "transition" &&
        (scene.big12Role || /^(?:round-[1-4]|results-are-in|one-last-question|tribute)$/u.test(scene.id ?? "")))) &&
    !hasAuthoredCinematicContent(scene) &&
    !scene.background
  ) {
    return [{ op: "custom" }]
  }
  if (
    throughTheYearsClip(stage.theme, scene) ||
    aroundTheWorldClip(stage.theme, scene)
  ) {
    return [{ op: "custom" }]
  }
  if (
    (perfectPairClip(stage.theme, scene) && !hasAuthoredCinematicContent(scene) && !scene.background) ||
    (scene.kind === "transition" && scene.perfectPair)
  ) {
    return [{ op: "custom" }]
  }
  if (
    scene.birthday &&
    (scene.kind === "opening" || scene.kind === "transition")
  ) {
    return [{ op: "custom" }]
  }

  const recapPlayback: RecapPlayback = {
    key: next.key,
    durationMs: scene.durationMs ?? 8000,
    startedAt: next.startedAt,
    elapsedMs: next.elapsedMs,
    paused: next.paused,
    repeat: scene.advance === "manual",
  }

  switch (scene.kind) {
    case "leaderboard": {
      const entries = (activeSceneData?.leaderboard?.entries ?? []).map(
        (e) => ({
          id: `rank:${e.displayName}`,
          name: e.displayName,
          score: e.points,
        }),
      )

      const revealFromRank = activeSceneData?.leaderboard?.revealFromRank

      return [
        {
          op:
            stage.mode === "leaderboard"
              ? "updateLeaderboard"
              : "showLeaderboard",
          entries,
          title: scene.title,
          ...(revealFromRank ? { revealFromRank } : {}),
        },
      ]
    }

    case "interimResults": {
      const r = activeSceneData?.interimResults

      if (!r || r.options.length === 0) {
        return [
          {
            op: "custom",
          },
        ]
      }

      const prevQ =
        prev && "question" in prev && prev.question.question === r.questionText
          ? prev.question
          : null
      const onStage =
        Boolean(stage.questionKey?.startsWith(`${r.questionText}#`)) &&
        (stage.mode === "voting" ||
          stage.mode === "question" ||
          stage.mode === "locked" ||
          stage.mode === "results")
      const question: StageQuestion = {
        key:
          prevQ?.key ??
          (onStage && stage.questionKey
            ? stage.questionKey
            : `${r.questionText}#0`),
        question: r.questionText,
        number: prevQ?.number ?? 0,
        totalQuestions: prevQ?.totalQuestions ?? null,
        options: r.options.map((o) => ({
          label: o.label,
          image: o.imageUrl,
          alt: o.alt || o.label,
          ...(o.imageTreatment ? { imageTreatment: o.imageTreatment } : {}),
        })),
      }
      const steps: StageStep[] = []

      if (!onStage) {
        steps.push({
          op: "showQuestion",
          question,
        })
      } else {
        steps.push({
          op: "presentOptions",
          question,
        })

        if (stage.mode === "voting" || stage.mode === "question") {
          steps.push({
            op: "lockVoting",
          })
        }
      }

      const { showPercentages } = scene as {
        showPercentages?: boolean
      }
      steps.push({
        op: "revealResults",
        reveal: {
          title: scene.title,
          counts: r.options.map((o) => o.count),
          percentages: r.options.map((o) => o.percentage),
          mode: "survey",
          ...(typeof showPercentages === "boolean"
            ? {
                showPercentages,
              }
            : {}),
        },
      })

      return steps
    }

    case "answerRecap": {
      const recap = activeSceneData?.answerRecap
      const fallbackItems = (
        scene as {
          recapItems?: Array<{
            label?: string
            image?: string
            alt?: string
            imageTreatment?: AnswerImageTreatment
          }>
        }
      ).recapItems

      if (
        (!recap || recap.items.length === 0) &&
        (!fallbackItems || fallbackItems.length === 0)
      ) {
        return [
          {
            op: "custom",
          },
        ]
      }

      const winners =
        recap && recap.items.length > 0
          ? recap.items.map((item) => {
              const option =
                (recap.mode === "correctAnswer"
                  ? item.correctOptions?.[0]
                  : undefined) ?? item.winningOptions[0]

              return {
                label: option ? option.label : item.questionText,
                image: option?.imageUrl,
                alt: option?.alt || option?.label || item.questionText,
                ...(option?.imageTreatment
                  ? { imageTreatment: option.imageTreatment }
                  : {}),
              }
            })
          : (fallbackItems ?? []).map((fi) => ({
              label: fi.label ?? "",
              image: fi.image,
              alt: fi.alt ?? fi.label,
              ...(fi.imageTreatment
                ? { imageTreatment: fi.imageTreatment }
                : {}),
            }))

      return [
        {
          op: "showRoundRecap",
          winners,
          maxItemsPerPage: recap?.maxItemsPerPage ?? scene.maxItemsPerPage,
          playback: recapPlayback,
          title: scene.title,
          subtitle: scene.subtitle ?? recap?.subtitle,
        },
      ]
    }

    case "interlude":
      return [
        {
          op: "showInterlude",
          title: scene.title ?? "INTERLUDE",
          subtitle: scene.subtitle ?? scene.description,
        },
      ]

    case "transition":
      return [
        scene.title
          ? {
              op: "playZZWipe",
              thenCustom: true,
              interlude: {
                title: scene.title,
                subtitle: scene.subtitle ?? scene.description,
              },
            }
          : {
              op: "playZZWipe",
              thenCustom: true,
            },
      ]

    case "animation": {
      const { preset } = scene as {
        preset?: string
      }

      // The existing ScenePresenter owns an explicitly authored Lottie. Keep
      // Creating Worlds' full-show choreography on its original native path.
      if (usesSharedScenePresenter(scene)) {
        return [{ op: "custom" }]
      }

      if (preset === "grand-finale" && activeSceneData?.leaderboard?.isFinal) {
        return [
          {
            op: "showFinale",
            winner: topWinner(activeSceneData.leaderboard.entries),
            ...(scene.title || scene.subtitle
              ? { text: { title: scene.title, subtitle: scene.subtitle } }
              : {}),
          },
        ]
      }

      if (preset && isFullShowScene(preset)) {
        const authored = scene as typeof scene & {
          round?: number
          completed?: number
          dialNumber?: string
          connectedTables?: number[]
          representatives?: Array<{
            table: number
            name: string
          }>
          winners?: Array<{
            title: string
            imageUrl?: string
            alt?: string
            imageTreatment?: AnswerImageTreatment
          }>
          contestants?: Array<{
            title: string
            imageUrl?: string
            alt?: string
            imageTreatment?: AnswerImageTreatment
          }>
          voteCount?: number
          resolvedIndex?: number | null
          eventArtworkUrl?: string
          curtainLeftUrl?: string
          curtainRightUrl?: string
          groupPage?: number
          storyRoles?: string[]
        }
        const recap = activeSceneData?.answerRecap
        const winners = recap?.items?.slice(0, 5).map((item) => {
          const option =
            item.winningOptions?.length === 1
              ? item.winningOptions[0]
              : undefined

          return option
            ? {
                title: option.label,
                imageUrl: option.imageUrl,
                alt: option.alt,
                ...(option.imageTreatment
                  ? { imageTreatment: option.imageTreatment }
                  : {}),
              }
            : {
                title: "",
              }
        })
        const fullShowAuth = activeSceneData?.fullShow
        const joinMode =
          preset === "phone-instructions" ? fullShowAuth?.joinMode : undefined
        const dialNumber =
          displayLobbyDialNumbers(fullShowAuth ?? undefined) ??
          displayLobbyDialNumbers({ dialNumber: authored.dialNumber })
        const isLive =
          fullShowAuth?.isLive ??
          Boolean(activeSceneData?.interimResults ?? recap)

        return [
          {
            op: "showFullShowScene",
            scene: preset,
            data: {
              sceneStartedAt: next.startedAt,
              sceneElapsedMs: next.elapsedMs,
              scenePaused: next.paused,
              title: scene.title,
              subtitle: scene.subtitle,
              round: fullShowAuth?.round ?? authored.round,
              completed:
                authored.completed ??
                recap?.items?.length ??
                fullShowAuth?.completed,
              ...(joinMode ? { joinMode } : {}),
              dialNumber: joinMode === "web-only" ? undefined : dialNumber,
              connectedTables:
                fullShowAuth?.connectedTables ?? authored.connectedTables,
              representatives:
                fullShowAuth?.representatives ?? authored.representatives,
              winners: authored.winners ?? winners,
              contestants:
                fullShowAuth?.tieCandidates?.map((option) => ({
                  title: option.label,
                  imageUrl: option.imageUrl,
                  alt: option.alt,
                  ...(option.imageTreatment
                    ? { imageTreatment: option.imageTreatment }
                    : {}),
                })) ??
                activeSceneData?.interimResults?.options
                  .filter((option) =>
                    (activeSceneData.interimResults?.winners ?? []).includes(
                      option.answerIndex ?? -1,
                    ),
                  )
                  .map((option) => ({
                    title: option.label,
                    imageUrl: option.imageUrl,
                    alt: option.alt,
                    ...(option.imageTreatment
                      ? { imageTreatment: option.imageTreatment }
                      : {}),
                  })) ??
                authored.contestants,
              voteCount:
                activeSceneData?.interimResults?.options.find((option) =>
                  (activeSceneData.interimResults?.winners ?? []).includes(
                    option.answerIndex ?? -1,
                  ),
                )?.count ?? authored.voteCount,
              resolvedIndex:
                fullShowAuth?.tieResolvedIndex !== undefined
                  ? fullShowAuth.tieResolvedIndex
                  : authored.resolvedIndex,
              eventArtworkUrl: authored.eventArtworkUrl,
              curtainLeftUrl: authored.curtainLeftUrl,
              curtainRightUrl: authored.curtainRightUrl,
              groupPage: fullShowAuth?.groupPage ?? authored.groupPage,
              storyRoles: authored.storyRoles,
              isLive,
            },
          },
        ]
      }

      const r = activeSceneData?.interimResults

      if (preset === "round-recap") {
        return [
          {
            op: "showRoundRecap",
            maxItemsPerPage: activeSceneData?.answerRecap?.maxItemsPerPage ?? 5,
            playback: recapPlayback,
            title: scene.title,
            subtitle: scene.subtitle,
            round: (
              scene as {
                round?: number
              }
            ).round,
            winners: (activeSceneData?.answerRecap?.items ?? []).map((item) =>
              item.winningOptions.length === 1
                ? {
                    label: item.winningOptions[0].label,
                    image: item.winningOptions[0].imageUrl,
                    alt: item.winningOptions[0].alt,
                    ...(item.winningOptions[0].imageTreatment
                      ? {
                          imageTreatment: item.winningOptions[0].imageTreatment,
                        }
                      : {}),
                  }
                : {
                    label:
                      item.winningOptions.length > 1
                        ? item.winningOptions
                            .map((option) => option.label)
                            .join(" / ")
                        : "—",
                  },
            ),
          },
        ]
      }

      if (preset === "interlude") {
        return [
          {
            op: "showInterlude",
            title: scene.title || "A WHOLE NEW WORLD",
            subtitle: scene.subtitle,
          },
        ]
      }

      if (preset === "z-wipe") {
        return [
          {
            op: "playZZWipe",
            thenCustom: false,
          },
        ]
      }

      if (
        preset === "top-pick" ||
        preset === "most-chosen" ||
        preset === "spotlight"
      ) {
        const prevQ = prev && "question" in prev ? prev.question : undefined
        const question: StageQuestion | undefined = r
          ? {
              key: prevQ?.key ?? `${r.questionText}#0`,
              question: r.questionText,
              number: prevQ?.number ?? 1,
              totalQuestions: prevQ?.totalQuestions ?? null,
              options: r.options.map((o) => ({
                label: o.label,
                image: o.imageUrl,
                alt: o.alt || o.label,
                ...(o.imageTreatment
                  ? { imageTreatment: o.imageTreatment }
                  : {}),
              })),
            }
          : prevQ
        const counts = r ? r.options.map((o) => o.count) : undefined
        const tieData = activeSceneData?.fullShow
        const resolvedCandidate =
          typeof tieData?.tieResolvedIndex === "number"
            ? tieData.tieCandidates?.[tieData.tieResolvedIndex]
            : undefined
        const topIndex = resolvedCandidate?.answerIndex

        return [
          {
            op: "showTopPick",
            ...(scene.round ? { authoredRound: scene.round } : {}),
            question,
            counts,
            topIndex,
            emptyMessage: scene.subtitle ?? scene.description,
            ...(scene.title ? { title: scene.title } : {}),
            ...(scene.subtitle ? { subtitle: scene.subtitle } : {}),
          },
        ]
      }

      if (scene.title) {
        return [
          {
            op: "showInterlude",
            title: scene.title,
            subtitle: scene.subtitle ?? scene.description,
          },
        ]
      }

      return [
        {
          op: "custom",
        },
      ]
    }

    case "opening":

    case "closing":

    case "media":
      if (hasAuthoredCinematicContent(scene)) {
        return [
          {
            op: "custom",
          },
        ]
      }

      if (scene.kind === "opening") {
        return [
          {
            op: "showIntro",
            ...(scene.title || scene.subtitle
              ? { text: { title: scene.title, subtitle: scene.subtitle } }
              : {}),
          },
        ]
      }

      if (scene.kind === "closing") {
        const winner = topWinner(activeSceneData?.leaderboard?.entries)

        return [
          {
            op: "showFinale",
            winner,
            ...(scene.title || scene.subtitle
              ? { text: { title: scene.title, subtitle: scene.subtitle } }
              : {}),
          },
        ]
      }

      return [
        {
          op: "custom",
        },
      ]

    default:
      return prev?.kind === "voting" || prev?.kind === "results"
        ? [
            {
              op: "playZZWipe",
              thenCustom: true,
            },
          ]
        : [
            {
              op: "custom",
            },
          ]
  }
}
function topWinner(
  entries:
    | Array<{
        displayName: string
        points: number
      }>
    | undefined,
): StageWinner | null {
  const sorted = [...(entries ?? [])].sort((a, b) => b.points - a.points)
  const { 0: best } = sorted

  if (!best || !(best.points > 0)) {
    return null
  }

  return {
    name: sorted
      .filter((e) => e.points === best.points)
      .map((e) => e.displayName)
      .join(" & "),
    score: best.points,
  }
}

/**
 * Resume after refresh/reconnect: render the CURRENT authoritative state
 * without replaying history (no lock flash, no old→new leaderboard race,
 * no holds). Remaining steps run with reduced motion by the caller.
 */
export function collapseForResume(steps: StageStep[]): StageStep[] {
  const out: StageStep[] = []
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i]

    if (step.op === "hold" || step.op === "lockVoting") {
      continue
    }

    if (step.op === "updateLeaderboard" && out.length > 0) {
      const last = out[out.length - 1]

      if (last.op === "showLeaderboard" || last.op === "updateLeaderboard") {
        out[out.length - 1] = {
          op: last.op,
          entries: step.entries,
        }

        continue
      }
    }

    if (step.op === "nextQuestion") {
      out.push({
        op: "showQuestion",
        question: step.question,
      })

      continue
    }

    if (step.op === "playZZWipe") {
      const hasFollowUp = i + 1 < steps.length

      if (!hasFollowUp) {
        out.push(
          (() => {
            if (step.interlude) {
              return {
                op: "showInterlude",
                ...step.interlude,
              }
            }

            if (step.thenCustom) {
              return {
                op: "custom",
              }
            }

            return step
          })(),
        )
      }

      continue
    }

    out.push(step)
  }

  return out
}

/** Executes a plan on the stage; returns false if superseded by a newer token. */
export async function runSteps(
  handle: TadazzStageHandle,
  steps: StageStep[],
  isCurrent: () => boolean,
): Promise<boolean> {
  for (const step of steps) {
    if (!isCurrent()) {
      return false
    }

    switch (step.op) {
      case "showIntro":
        await handle.showIntro(step.text)

        break

      case "showQuestion":
        await handle.showQuestion(step.question)

        break

      case "presentOptions":
        await handle.presentOptions(step.question)

        break

      case "nextQuestion":
        await handle.nextQuestion(step.question)

        break

      case "openVoting":
        await handle.openVoting(step.seconds, step.deadlineMs, step.question)

        break

      case "lockVoting":
        await handle.lockVoting()

        break

      case "revealResults":
        await handle.revealResults(step.reveal)

        break

      case "showLeaderboard":
        await handle.showLeaderboard(
          step.entries,
          step.title,
          step.revealFromRank,
        )

        break

      case "updateLeaderboard":
        await handle.updateLeaderboard(
          step.entries,
          step.title,
          step.revealFromRank,
        )

        break

      case "playZZWipe": {
        const { interlude } = step

        if (interlude && handle.showInterlude) {
          const showInterlude = handle.showInterlude.bind(handle)
          await handle.playZZWipe(() => {
            void showInterlude(interlude)
          })
        } else {
          await handle.playZZWipe(
            step.thenCustom ? () => handle.showCustomScreen() : undefined,
          )
        }

        break
      }

      case "showFinale":
        await handle.showFinale(step.winner, step.text)

        break

      case "showFullShowScene":
        if (handle.showFullShowScene) {
          await handle.showFullShowScene(step.scene, step.data)
        } else {
          await handle.showCustomScreen()
        }

        break

      case "showTopPick":
        if (handle.showTopPick) {
          await handle.showTopPick(step)
        } else {
          await handle.showCustomScreen()
        }

        break

      case "showRoundRecap":
        if (handle.showRoundRecap) {
          await handle.showRoundRecap(step)
        } else {
          await handle.showCustomScreen()
        }

        break

      case "showInterlude":
        if (handle.showInterlude) {
          await handle.showInterlude(step)
        } else {
          await handle.showCustomScreen()
        }

        break

      case "custom":
        await handle.showCustomScreen()

        break

      case "hold":
        await new Promise((r) => {
          setTimeout(r, step.ms)
        })

        break
    }
  }

  return isCurrent()
}
