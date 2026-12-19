import { RESULT_PERCENTAGE_MS } from "../reveal-timeline"

export const PACKAGE_REVEAL_TIMING = {
  audienceMs: 200,
  correctMs: RESULT_PERCENTAGE_MS,
} as const

export type PackageRevealStage = "pending" | "audience" | "correct"

export interface PackageRevealClock {
  identity: string
  transportKey?: string
  elapsedMs: number
  sampledAt: number
  paused: boolean
}

function previousPauseState(
  clock: PackageRevealClock | null,
): boolean | undefined {
  return clock?.paused
}

/** Server transport edges may correct the clock; ordinary presence updates cannot rewind it. */
export function advancePackageRevealClock(
  previous: PackageRevealClock | null,
  input: {
    identity: string
    transportKey?: string
    now: number
    startedAt?: number
    elapsedMs?: number
    paused: boolean
  },
): PackageRevealClock {
  const sameResult = previous?.identity === input.identity
  const reconnected =
    input.transportKey !== undefined &&
    input.transportKey !== previous?.transportKey
  const authoritative =
    Number.isFinite(input.elapsedMs) &&
    (!sameResult ||
      input.paused ||
      input.paused !== previousPauseState(previous) ||
      reconnected)
  const elapsedMs = (() => {
    if (authoritative) {
      return Math.max(0, input.elapsedMs ?? 0)
    }

    if (sameResult) {
      return (
        previous.elapsedMs +
        (previous.paused ? 0 : Math.max(0, input.now - previous.sampledAt))
      )
    }

    return Math.max(0, input.now - (input.startedAt ?? input.now))
  })()

  return {
    identity: input.identity,
    transportKey: input.transportKey,
    elapsedMs,
    sampledAt: sameResult ? Math.max(previous.sampledAt, input.now) : input.now,
    paused: input.paused,
  }
}

export function packageRevealStage(input: {
  elapsedMs: number
  hasCorrectAnswer: boolean
  reducedMotion?: boolean
}): PackageRevealStage {
  if (input.elapsedMs < PACKAGE_REVEAL_TIMING.audienceMs) {
    return "pending"
  }

  if (
    input.hasCorrectAnswer &&
    input.elapsedMs >= PACKAGE_REVEAL_TIMING.correctMs
  ) {
    return "correct"
  }

  return "audience"
}

export interface PackageRevealAudioState {
  identity: string
  transportKey?: string
  stage: PackageRevealStage
  highestStage?: PackageRevealStage
}

/** Reconnect and corrected clocks never replay previously observed result cues. */
export function packageRevealAudioTransition(
  previous: PackageRevealAudioState | null,
  input: {
    identity: string
    transportKey?: string
    stage: PackageRevealStage
    elapsedMs: number
    enabled: boolean
    paused: boolean
    reducedMotion?: boolean
  },
) {
  const order = { pending: 0, audience: 1, correct: 2 } as const
  const current = previous?.identity === input.identity ? previous : undefined
  const highest = current?.highestStage ?? current?.stage
  const state: PackageRevealAudioState = {
    identity: input.identity,
    transportKey: input.transportKey,
    stage: input.stage,
    highestStage:
      highest && order[highest] > order[input.stage] ? highest : input.stage,
  }
  const reconnected =
    current !== undefined &&
    input.transportKey !== undefined &&
    input.transportKey !== current.transportKey

  if (
    !input.enabled ||
    input.paused ||
    input.reducedMotion ||
    !current ||
    reconnected ||
    input.stage === "pending" ||
    (highest !== undefined && order[input.stage] <= order[highest])
  ) {
    return { state, cue: undefined }
  }

  const cue = input.stage === "correct" ? "top-pick-reveal" : "survey-reveal"
  const at =
    input.stage === "correct"
      ? PACKAGE_REVEAL_TIMING.correctMs
      : PACKAGE_REVEAL_TIMING.audienceMs

  return { state, cue: input.elapsedMs <= at + 500 ? cue : undefined }
}

export interface PackageTimerAudioState {
  cardKey: string
  epoch: number
  phase: string
  seconds: number
}

/** Preview consumes its native demo clock; it never runs a second voting timer. */
export function packageTimerAudioTransition(
  previous: PackageTimerAudioState | null,
  input: {
    cardKey: string
    epoch: number
    phase: string
    remainingMs: number
    enabled: boolean
    paused: boolean
  },
) {
  const seconds = Math.max(0, Math.ceil(input.remainingMs / 1000))
  const state: PackageTimerAudioState = {
    cardKey: input.cardKey,
    epoch: input.epoch,
    phase: input.phase,
    seconds,
  }

  if (!input.enabled || input.paused) {
    return { state, cue: undefined, volume: 0 }
  }

  if (
    previous?.cardKey === input.cardKey &&
    previous.phase === "voting" &&
    (input.phase === "voteLocked" || input.phase === "results")
  ) {
    return {
      state,
      // The host may finish the native preview clock before its deadline.
      cue: "timer-ended",
      volume: 0.8,
    }
  }

  if (
    (input.phase !== "voting" &&
      !(input.phase === "story-countdown" && seconds <= 5)) ||
    seconds === 0 ||
    (previous?.cardKey === input.cardKey &&
      previous.epoch === input.epoch &&
      previous.phase === input.phase &&
      previous.seconds === seconds)
  ) {
    return { state, cue: undefined, volume: 0 }
  }

  if (seconds <= 3) {
    return { state, cue: "timer-final", volume: 0.42 }
  }

  if (seconds <= 5) {
    return { state, cue: "timer-urgent", volume: 0.34 }
  }

  return { state, cue: "timer-tick", volume: 0.27 }
}
