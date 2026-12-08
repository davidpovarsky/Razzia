import { RESULT_PERCENTAGE_MS } from "../../../../../../../extensions/src/presentation/reveal-timeline"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"

/** The server freezes result time during pause, including a newly joined display. */
export function resultPlaybackElapsed(
  state: ExtensionStateEnvelope | null | undefined,
  serverClockOffset: number | undefined,
  now = Date.now(),
): number | undefined {
  if (state?.phase === "scene") {
    const scene = state.extras.currentScene as { kind?: unknown } | undefined
    const data = state.extras.activeSceneData as
      { interimResults?: { options?: unknown } | null } | undefined
    const options = data?.interimResults?.options

    if (
      scene?.kind !== "interimResults" ||
      !Array.isArray(options) ||
      options.length === 0
    ) {
      return undefined
    }

    const sample = state.extras.sceneElapsedMs
    const elapsedMs =
      typeof sample === "number" && Number.isFinite(sample) && sample >= 0
        ? sample
        : 0

    // Authored scenes already publish their frozen elapsed clock. Resuming shifts
    // startedAt by the pause interval, so acknowledged clocks can add transport
    // time without replaying the bars or counting the pause as animation time.
    return state.pause?.paused || serverClockOffset === undefined
      ? elapsedMs
      : Math.max(elapsedMs, now + serverClockOffset - state.startedAt)
  }

  if (state?.phase !== "responses") {
    return undefined
  }

  const playback = state.extras.resultPlayback as
    { elapsedMs?: unknown; sampledAt?: unknown } | undefined

  if (
    typeof playback?.elapsedMs === "number" &&
    Number.isFinite(playback.elapsedMs) &&
    playback.elapsedMs >= 0 &&
    typeof playback.sampledAt === "number" &&
    Number.isFinite(playback.sampledAt)
  ) {
    return (
      playback.elapsedMs +
      (state.pause?.paused || serverClockOffset === undefined
        ? 0
        : Math.max(0, now + serverClockOffset - playback.sampledAt))
    )
  }

  // Old server snapshots have no frozen result clock. A paused reconnect must
  // remain conservative instead of revealing correctness from wall-clock time.
  return state.pause?.paused || serverClockOffset === undefined
    ? 0
    : Math.max(0, now + serverClockOffset - state.startedAt)
}

/** Personal verdicts share the public percentage embargo, including socket delivery races. */
export function resultRevealReady(
  state: ExtensionStateEnvelope | null | undefined,
  serverClockOffset: number | undefined,
  now = Date.now(),
): boolean {
  if (!state) {
    return true
  }

  if (state.phase === "question" || state.phase === "prepared") {
    return false
  }

  if (state.phase !== "responses") {
    return true
  }

  return (
    (resultPlaybackElapsed(state, serverClockOffset, now) ?? 0) >=
    RESULT_PERCENTAGE_MS
  )
}
