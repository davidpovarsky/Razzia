import { RESULT_PERCENTAGE_MS } from "../../../../../../../extensions/src/presentation/reveal-timeline"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"

/** The server freezes result time during pause, including a newly joined display. */
export function resultPlaybackElapsed(
  state: ExtensionStateEnvelope | null | undefined,
  serverClockOffset: number | undefined,
  now = Date.now(),
): number | undefined {
  if (state?.phase !== "responses") return undefined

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
  if (!state) return true

  if (state.phase === "question" || state.phase === "prepared") return false

  if (state.phase !== "responses") return true

  return (
    (resultPlaybackElapsed(state, serverClockOffset, now) ?? 0) >=
    RESULT_PERCENTAGE_MS
  )
}
