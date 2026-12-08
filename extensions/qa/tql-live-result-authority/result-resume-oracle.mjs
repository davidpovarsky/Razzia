import assert from "node:assert/strict"

/**
 * @typedef {{ identity: number, playState: string, currentTime: number,
 * duration: number }} ResultClock
 * @typedef {{ expectedElapsedMs: number, transitionSettled: boolean,
 * clocks: Array<ResultClock> }} ResultCheckpoint
 */

/**
 * Authority continues after a finite native animation reaches its end.
 * Keep the independent 3000ms survey / 5000ms quiz contract and 150ms bound.
 * @param {string} name
 * @param {ResultCheckpoint} paused
 * @param {ResultCheckpoint} resumed
 */
export function assertResumedResult(name, paused, resumed) {
  assert(["fresh-survey", "fresh-quiz"].includes(name), "Known result mode")
  const duration = name === "fresh-survey" ? 3000 : 5000
  assert.equal(paused.clocks.length, 1)
  assert.equal(resumed.clocks.length, 1)
  const [heldClock] = paused.clocks
  const [clock] = resumed.clocks
  assert.equal(heldClock.duration, duration, "Independent held duration")
  assert.equal(clock.duration, duration, "Independent resumed duration")
  assert.equal(clock.identity, heldClock.identity, "Resume retains the clock")
  assert(
    [
      paused.expectedElapsedMs,
      resumed.expectedElapsedMs,
      heldClock.currentTime,
      clock.currentTime,
    ].every((value) => Number.isFinite(value) && value >= 0),
    "Finite independent authority and native clocks",
  )
  assert(
    paused.expectedElapsedMs < duration && heldClock.currentTime < duration,
    "Pause checkpoint precedes natural completion",
  )
  assert(
    resumed.expectedElapsedMs > paused.expectedElapsedMs &&
      clock.currentTime > heldClock.currentTime,
    "Resume advances authority and the held native clock",
  )

  if (clock.playState === "finished") {
    assert(
      resumed.expectedElapsedMs >= duration,
      "Resume state follows the independent authoritative duration",
    )
    assert.equal(clock.currentTime, duration, "Completed clock is at its end")
    assert.equal(
      resumed.transitionSettled,
      true,
      "Transition settlement follows the independent authoritative duration",
    )
  } else {
    assert.equal(
      clock.playState,
      "running",
      "Resume state follows the independent authoritative duration",
    )
    assert(
      resumed.expectedElapsedMs < duration + 150,
      "Resume state follows the independent authoritative duration within 150ms",
    )
    assert(clock.currentTime < duration, "Active clock has not finished early")
    // The native timeline can trail the later authority sample across the end.
    // Until finished, compare against uncapped authority so lag cannot be hidden.
    assert(
      Math.abs(clock.currentTime - resumed.expectedElapsedMs) <= 150,
      "Resumed native clock remains within the original 150ms bound",
    )
    assert.equal(
      resumed.transitionSettled,
      false,
      "Transition settlement follows the independent authoritative duration",
    )
  }
}
