import type { TadazzV4LivePlayback, TadazzV4Scene } from "./types"

/** Read at the native commit, after any awaited outgoing choreography. */
export function readLiveResultElapsedMs(
  livePlayback: TadazzV4LivePlayback | undefined,
): number | undefined {
  const elapsedMs = livePlayback?.readResultElapsedMs
    ? livePlayback.readResultElapsedMs()
    : livePlayback?.resultElapsedMs

  return typeof elapsedMs === "number" && Number.isFinite(elapsedMs)
    ? Math.max(0, elapsedMs)
    : undefined
}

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

/** Reconcile authoritative transport edges without restarting ordinary running snapshots. */
export function resultElapsedMsToReconcile(
  previous: TadazzV4LivePlayback | undefined,
  next: TadazzV4LivePlayback | undefined,
): number | undefined {
  if (!next) {
    return undefined
  }

  const reconnected =
    next.transportKey !== undefined &&
    next.transportKey !== previous?.transportKey
  const authorityBoundary =
    next.paused || next.paused !== previous?.paused || reconnected

  return authorityBoundary ? readLiveResultElapsedMs(next) : undefined
}

/**
 * A paused authoritative result must reach its information clock even when the
 * preceding vote-lock decoration was already committed. Other native scenes and
 * imperative previews retain their existing pause behavior.
 */
export function shouldSettleLockedResultTransition(
  scene: TadazzV4Scene | undefined,
  livePlayback: TadazzV4LivePlayback | undefined,
): boolean {
  const elapsedMs = livePlayback?.resultElapsedMs

  return (
    scene === "vote-locked" &&
    livePlayback?.paused === true &&
    typeof elapsedMs === "number" &&
    Number.isFinite(elapsedMs) &&
    elapsedMs >= 0
  )
}
