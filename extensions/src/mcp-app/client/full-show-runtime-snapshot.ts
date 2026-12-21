import type { RuntimeSnapshot } from "../../core/packages/protocol.ts"
import { packageRevealStage } from "../../presentation/package-runtime/reveal-clock.ts"
import {
  easeOutCubic,
  resultPercentageProgress,
} from "../../presentation/reveal-timeline.ts"
import type { FullShowFrameV3 } from "../contracts/full-show-frame.ts"
import type { FullShowPlaybackSnapshot } from "./full-show-playback.ts"

/** Native preview and external preview observe one clock and one result milestone. */
export function fullShowRuntimeSnapshot(
  frame: FullShowFrameV3,
  source: RuntimeSnapshot,
  {
    playback,
    settled = false,
    now = Date.now(),
  }: {
    playback: FullShowPlaybackSnapshot
    settled?: boolean
    now?: number
  },
): RuntimeSnapshot {
  const elapsed = playback.clock.elapsedMs
  const remainingMs =
    source.phase === "voting" && playback.clock.deadlineMs !== null
      ? Math.max(0, playback.clock.deadlineMs - elapsed)
      : 0
  const reducedMotion = source.reducedMotion || settled
  const result = source.phase === "results" || source.phase === "personalResult"
  const revealStage = result
    ? packageRevealStage({
        elapsedMs: elapsed,
        hasCorrectAnswer:
          source.answers.some((answer) => answer.correct === true) ||
          source.estimationResult?.target !== undefined,
        reducedMotion,
      })
    : undefined
  const progress = reducedMotion
    ? 1
    : easeOutCubic(resultPercentageProgress(elapsed))
  const snapshot: RuntimeSnapshot = {
    ...source,
    epoch: playback.clock.epoch,
    sequence: playback.clock.sequence,
    serverTime: now,
    remainingMs,
    deadline: remainingMs > 0 ? now + remainingMs : null,
    paused: playback.userPaused,
    reducedMotion,
    canAnswer: false,
    canResolveStoryTie: false,
    phaseElapsedMs: elapsed,
    ...(revealStage ? { revealStage } : {}),
    presentation: {
      ...source.presentation,
      editing: false,
      answerEntranceKey: `${frame.inventory.draftId}:${source.questionId}:${
        playback.audioEpoch
      }`,
      answerEntranceElapsedMs: ["answerCards", "voting"].includes(source.phase)
        ? elapsed
        : source.presentation?.answerEntranceElapsedMs,
    },
    answers: source.answers.map((answer) => {
      const { correct, percent, votes, ...choice } = answer

      return {
        ...choice,
        ...(result && revealStage !== "pending"
          ? {
              ...(percent === undefined
                ? {}
                : { percent: Math.round(percent * progress) }),
              ...(votes === undefined ? {} : { votes }),
            }
          : {}),
        ...(result && revealStage === "correct" && correct !== undefined
          ? { correct }
          : {}),
      }
    }),
  }

  if (revealStage !== "correct") {
    delete snapshot.questionNote
  }

  if (snapshot.estimationResult) {
    const { target, closestGuess, median, guesses, ...numeric } =
      snapshot.estimationResult
    snapshot.estimationResult = {
      ...numeric,
      ...(revealStage !== "pending" ? { median, guesses } : {}),
      ...(revealStage === "correct" ? { target, closestGuess } : {}),
    }
  }

  return snapshot
}
