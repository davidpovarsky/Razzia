import type { ExtensionCommand } from "../core/commands"
import type { ExtensionStateEnvelope } from "../core/state"
import type { SceneConfig } from "../core/studio-timeline-schema"
import type { Interlude } from "../core/media"
import {
  interludeMediaCompletionSource,
  interludeSafetyTimeoutMs,
  sceneMediaCompletionSource,
} from "../core/media-completion"

interface ActiveStep {
  sceneId?: string
  stepIndex?: number
  startedAt?: number
  advance?: "auto" | "manual" | "onMediaEnd"
}

export function mediaCompletionScope(
  state: ExtensionStateEnvelope,
): string | undefined {
  if (state.phase === "scene") {
    const step = state.extras.activeTimelineStep as ActiveStep | undefined

    if (step?.sceneId && step.stepIndex !== undefined) {
      return `${state.gameId}:${state.epoch}:${step.stepIndex}:${step.sceneId}`
    }
  }

  if (
    state.phase === "interlude" &&
    typeof state.extras.interludeId === "string"
  ) {
    return `${state.gameId}:${state.epoch}:${state.extras.interludeId}`
  }

  return undefined
}

export interface AuthoredMediaCompletion {
  source: "foreground" | "soundtrack"
  url: string
  completionScope?: string
  reason: "ended" | "duration"
}

/** Only the active authored recording can request progression. The server repeats these checks. */
export function createMediaCompletionCommand(
  state: ExtensionStateEnvelope,
  isManager: boolean,
  completion: AuthoredMediaCompletion,
): ExtensionCommand | null {
  const scope = mediaCompletionScope(state)

  if (
    !isManager ||
    state.pause?.paused ||
    !scope ||
    scope !== completion.completionScope ||
    completion.reason !== "ended"
  ) {
    return null
  }

  if (state.phase === "scene") {
    const step = state.extras.activeTimelineStep as ActiveStep | undefined
    const scene = state.extras.currentScene as SceneConfig | undefined
    const media = sceneMediaCompletionSource(scene, step?.advance === "onMediaEnd")

    if (
      step?.advance !== "onMediaEnd" ||
      !media ||
      media.loop ||
      media.kind !== completion.source ||
      media.url !== completion.url
    ) {
      return null
    }

    return {
      v: 1,
      gameId: state.gameId,
      action: "ADVANCE_TIMELINE_SCENE",
      payload: {
        epoch: state.epoch,
        sceneId: step.sceneId,
        timelineStepIndex: step.stepIndex,
        reason: "mediaEnded",
        mediaId: media.mediaId,
      },
      requestId: `media-end:${scope}`,
    }
  }

  if (state.phase === "interlude") {
    const interlude = state.extras.interlude as Interlude | undefined
    const media = interludeMediaCompletionSource(interlude)

    if (
      interlude?.advance !== "onMediaEnd" ||
      !media ||
      media.loop ||
      media.kind !== completion.source ||
      media.url !== completion.url
    ) {
      return null
    }

    return {
      v: 1,
      gameId: state.gameId,
      action: "END_OR_SKIP_INTERLUDE",
      payload: {
        epoch: state.epoch,
        interludeId: state.extras.interludeId as string,
        reason: "ended",
        mediaId: media.mediaId,
      },
      requestId: `media-end:${scope}`,
    }
  }

  return null
}

/** Resume the existing recording after reconnect, without treating reconnect as another song. */
export function authoredScenePlayback(state: ExtensionStateEnvelope | null) {
  if (!state) {
    return undefined
  }

  const completionScope = mediaCompletionScope(state)

  if (!completionScope) {
    return undefined
  }

  const step = state.extras.activeTimelineStep as ActiveStep | undefined
  let startedAt = step?.startedAt ?? state.startedAt

  if (state.pause?.paused && typeof state.extras.sceneElapsedMs === "number") {
    startedAt = Date.now() - Math.max(0, state.extras.sceneElapsedMs)
  }

  if (
    state.phase === "interlude" &&
    state.pause?.remainingMs !== null &&
    state.pause?.remainingMs !== undefined
  ) {
    const interlude = state.extras.interlude as Interlude | undefined

    if (interlude) {
      startedAt =
        Date.now() -
        (interludeSafetyTimeoutMs(interlude) - state.pause.remainingMs)
    }
  }

  return {
    completionScope,
    startedAt,
    elapsedMs: Math.max(0, Date.now() - startedAt),
  }
}
