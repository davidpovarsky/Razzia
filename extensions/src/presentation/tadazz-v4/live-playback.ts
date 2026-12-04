import type { TadazzV4LivePlayback, TadazzV4Scene } from "./types"

/** Live authority takes precedence over the separate imperative preview clock. */
export function pausedCountdownRemainingMsFor(
  livePlayback: TadazzV4LivePlayback | undefined,
  imperativeRemainingMs: number | undefined,
): number | undefined {
  if (livePlayback) {
    return livePlayback.paused ? livePlayback.countdownRemainingMs : undefined
  }

  return imperativeRemainingMs
}

/**
 * A newly committed live scene is a snapshot when its game is already paused.
 * Finish its decoration so the director can reconstruct all authoritative
 * content. Countdown and result information clocks keep their frozen position;
 * pausing must not reveal the correct answer before its milestone.
 * Preview pause/seek deliberately retains its explicit reconstruction lifecycle.
 */
export function scenePlaybackFor(
  scene: TadazzV4Scene,
  options: {
    reducedMotion: boolean
    livePlayback?: TadazzV4LivePlayback
    imperativeRemainingMs?: number
  },
) {
  const livePaused = options.livePlayback?.paused === true
  const hasInformationClock =
    scene === "countdown" || scene === "survey-results"
  const countdownRemainingMs = pausedCountdownRemainingMsFor(
    options.livePlayback,
    options.imperativeRemainingMs,
  )

  return {
    reducedMotion:
      options.reducedMotion || (livePaused && scene !== "survey-results"),
    settleScene: livePaused && !hasInformationClock,
    pauseAfterCommit: options.livePlayback
      ? livePaused && hasInformationClock
      : countdownRemainingMs !== undefined,
    countdownRemainingMs,
  }
}
