import type { RuntimeSnapshot } from "../../core/packages/protocol"
import type { ShowScene } from "../tadazz-show/presentation-scene"
import type { BackgroundFill } from "../../core/background-fill"

export interface PackageScenePresentation {
  scene: ShowScene
  questionId: string
  epoch: number
  sequence: number
  remainingMs: number
  deadline: number | null
  backgroundUrl?: string
  backgroundFill?: BackgroundFill
  backgroundPresentation?: NonNullable<
    RuntimeSnapshot["presentation"]
  >["background"]
  phaseElapsedMs?: number
  revealStage?: "pending" | "audience" | "correct"
}

/**
 * Socket content, counters and extension envelopes arrive independently. A
 * pending coherence check is not a lobby or a new scene. Keep the last complete
 * public presentation until a complete replacement arrives; the caller disables
 * answer intents while it is holding. Never carry a frame across room/theme/role.
 */
export function createPackageSceneContinuity() {
  let context: string | null = null
  let current: PackageScenePresentation | null = null

  return {
    select(
      identity: string,
      next: PackageScenePresentation,
      {
        holdPrepared = false,
        holdQuestionWait = false,
      }: { holdPrepared?: boolean; holdQuestionWait?: boolean } = {},
    ) {
      if (identity !== context) {
        context = identity
        current = null
      }

      // A stale status can arrive after Next, even alongside the latest
      // envelope. Never rewind an Atelier display within the same attempt.
      // Explicit jumps and replays carry a fresh timeline epoch.
      if (holdQuestionWait && current) {
        const from = current.scene
        const to = next.scene
        const staleEnvelope = next.sequence < current.sequence
        const staleQuestion =
          next.epoch === current.epoch &&
          (from.kind === "question" ||
            from.kind === "voting" ||
            from.kind === "results") &&
          (to.kind === "question" ||
            to.kind === "voting" ||
            to.kind === "results") &&
          (to.question.number < from.question.number ||
            (current.questionId !== "" &&
              next.questionId === current.questionId &&
              ((from.kind === "results" && to.kind !== "results") ||
                (from.kind === "voting" && to.kind === "question"))))

        if (staleEnvelope || staleQuestion) {
          return { presentation: current, holding: true }
        }
      }

      // A player's native WAIT acknowledgement does not erase the question
      // they just answered. Keep its public choices in the same renderer while
      // the caller locks answer intents; accept the newest authoritative clock.
      if (
        next.scene.kind === "wait" &&
        next.scene.text === "game:waitingForAnswers" &&
        current?.scene.kind === "voting" &&
        current.questionId === next.questionId
      ) {
        current = {
          ...next,
          scene: current.scene,
          backgroundUrl: current.backgroundUrl,
          backgroundFill: current.backgroundFill,
          backgroundPresentation: current.backgroundPresentation,
        }

        return { presentation: current, holding: true }
      }

      // A transient WAIT in the handoff must not map back to the lobby.
      // Only the display opts in. A player still receives their own WAIT.
      const betweenScreens =
        holdQuestionWait &&
        next.scene.kind === "wait" &&
        (current?.scene.kind === "results" ||
          current?.scene.kind === "question" ||
          current?.scene.kind === "voting" ||
          current?.scene.kind === "scene") &&
        next.scene.key !== "wait:room" &&
        next.scene.key !== "wait:finale-content"
      // SHOW_ROOM can briefly resurface after a round introduction while
      // the first question is loading. Keep the committed transition in
      // this display only. A fresh room has no previous presentation.
      const staleJoin =
        holdQuestionWait &&
        current?.scene.kind === "scene" &&
        current.scene.scene.kind === "transition" &&
        (next.scene.kind === "lobby" ||
          next.scene.kind === "connecting" ||
          (next.scene.kind === "wait" && next.scene.key === "wait:room") ||
          (next.scene.kind === "scene" &&
            next.scene.scene.preset === "phone-instructions"))
      const holding =
        staleJoin ||
        betweenScreens ||
        (holdQuestionWait &&
          next.scene.kind === "start" &&
          current?.scene.kind === "scene") ||
        (holdPrepared && next.scene.kind === "prepared") ||
        (next.scene.kind === "wait" &&
          next.scene.key === "wait:question-content")

      if (!holding) {
        current = next
      }

      return { presentation: current ?? next, holding }
    },
  }
}
