import type { DemoClockSnapshot } from "../../core/show-library/preview-schemas"

/** Translate a trusted relative demo clock at a transition or resume boundary. */
export function previewVotingDeadline(
  clock: Pick<DemoClockSnapshot, "elapsedMs" | "deadlineMs">,
  wallNow: number,
) {
  if (!Number.isFinite(wallNow) || !Number.isFinite(clock.elapsedMs)) {
    throw new Error("show-preview:invalid-clock")
  }

  if (clock.deadlineMs === null) {
    return null
  }

  if (!Number.isFinite(clock.deadlineMs)) {
    throw new Error("show-preview:invalid-clock")
  }

  const remainingMs = Math.max(0, clock.deadlineMs - clock.elapsedMs)

  return { remainingMs, wallDeadlineMs: wallNow + remainingMs }
}

/** Frozen native countdown input, derived only from the existing preview clock. */
export function previewCountdownRemainingMs(
  clock: Pick<DemoClockSnapshot, "elapsedMs" | "deadlineMs">,
  seconds: number | null,
): number | undefined {
  if (seconds === null || seconds <= 0) {
    return undefined
  }

  if (!Number.isFinite(seconds)) {
    throw new Error("show-preview:invalid-clock")
  }

  const durationMs = seconds * 1000
  const deadline = previewVotingDeadline(clock, 0)

  // A reading lead-in may put the deadline beyond the voting duration. A
  // missing deadline in a still editor frame displays the authored duration.
  return Math.min(durationMs, deadline?.remainingMs ?? durationMs)
}
