import assert from "node:assert/strict"
import { test } from "node:test"
import { assertResumedResult } from "./result-resume-oracle.mjs"

// Original retained WebKit case2312b953 (running) and case93eb33d5 (finished).
// These literals are independent observations, not Motion constants or output.
function priorSurvey() {
  return {
    paused: {
      expectedElapsedMs: 2546,
      transitionSettled: false,
      clocks: [
        { identity: 1, playState: "paused", currentTime: 2546, duration: 3000 },
      ],
    },
    resumed: {
      expectedElapsedMs: 2738,
      transitionSettled: false,
      clocks: [
        {
          identity: 1,
          playState: "running",
          currentTime: 2734,
          duration: 3000,
        },
      ],
    },
  }
}

function currentSurvey() {
  return {
    paused: {
      expectedElapsedMs: 2861,
      transitionSettled: false,
      clocks: [
        { identity: 1, playState: "paused", currentTime: 2861, duration: 3000 },
      ],
    },
    resumed: {
      expectedElapsedMs: 3359,
      transitionSettled: true,
      clocks: [
        {
          identity: 1,
          playState: "finished",
          currentTime: 3000,
          duration: 3000,
        },
      ],
    },
  }
}

test("Retained WebKit survey resume before 3000ms remains running", () => {
  const { paused, resumed } = priorSurvey()
  assertResumedResult("fresh-survey", paused, resumed)
})

test("Retained WebKit survey resume after 3000ms is completed", () => {
  const { paused, resumed } = currentSurvey()
  assertResumedResult("fresh-survey", paused, resumed)
})

test("Quiz resume remains running beyond 3000ms until 5000ms", () => {
  const { paused, resumed } = currentSurvey()
  paused.clocks[0].duration = 5000
  resumed.clocks[0] = {
    identity: 1,
    playState: "running",
    currentTime: 3356,
    duration: 5000,
  }
  resumed.transitionSettled = false
  assertResumedResult("fresh-quiz", paused, resumed)
})

test("Quiz resume completes at the independent 5000ms boundary", () => {
  const { paused, resumed } = currentSurvey()
  paused.clocks[0].duration = 5000
  resumed.clocks[0].duration = 5000
  resumed.clocks[0].currentTime = 5000
  resumed.expectedElapsedMs = 5359
  assertResumedResult("fresh-quiz", paused, resumed)
})

test("The original 150ms alignment bound remains inclusive", () => {
  const { paused, resumed } = priorSurvey()
  resumed.clocks[0].currentTime = 2588
  assertResumedResult("fresh-survey", paused, resumed)
})

test("A 151ms clock mismatch is rejected", () => {
  const { paused, resumed } = priorSurvey()
  resumed.clocks[0].currentTime = 2587
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /original 150ms bound/,
  )
})

test("Finishing before the authoritative duration is rejected", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 2990
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /state follows the independent authoritative duration/,
  )
})

test("A stalled 2861ms clock at authority3359ms is rejected", () => {
  const { paused, resumed } = currentSurvey()
  resumed.clocks[0].currentTime = 2861
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /advances authority and the held native clock/,
  )
})

test("A post-duration running or paused result is rejected", () => {
  for (const playState of ["running", "paused"]) {
    const { paused, resumed } = currentSurvey()
    resumed.clocks[0].playState = playState
    assert.throws(
      () => assertResumedResult("fresh-survey", paused, resumed),
      /state follows the independent authoritative duration/,
    )
  }
})

test("Completed results require exact terminal time and settlement", () => {
  const { paused, resumed } = currentSurvey()
  resumed.clocks[0].currentTime = 2999
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /Completed clock is at its end/,
  )
  resumed.clocks[0].currentTime = 3000
  resumed.transitionSettled = false
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /Transition settlement follows/,
  )
})

test("An active result cannot already settle or replace the clock", () => {
  const { paused, resumed } = priorSurvey()
  resumed.transitionSettled = true
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /Transition settlement follows/,
  )
  resumed.transitionSettled = false
  resumed.clocks[0].identity = 2
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /Resume retains the clock/,
  )
})

test("Nonfinite authority cannot qualify resume", () => {
  for (const expectedElapsedMs of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const { paused, resumed } = priorSurvey()
    resumed.expectedElapsedMs = expectedElapsedMs
    assert.throws(
      () => assertResumedResult("fresh-survey", paused, resumed),
      /Finite independent authority and native clocks/,
    )
  }
})

test("A resume must advance beyond the held partial clock", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 2900
  resumed.transitionSettled = false
  resumed.clocks[0].playState = "running"
  resumed.clocks[0].currentTime = 2861
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /advances authority and the held native clock/,
  )
})

// Synthetic boundary cases derived from the unchanged 150ms sampling contract.
// They are distinct from the two retained browser observations above.
test("A near-end authority3001 native2997 snapshot may still run", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 3001
  resumed.transitionSettled = false
  resumed.clocks[0].playState = "running"
  resumed.clocks[0].currentTime = 2997
  assertResumedResult("fresh-survey", paused, resumed)
})

test("An unfinished boundary snapshot retains the inclusive150ms lag", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 3149
  resumed.transitionSettled = false
  resumed.clocks[0].playState = "running"
  resumed.clocks[0].currentTime = 2999
  assertResumedResult("fresh-survey", paused, resumed)
})

test("Authority3150 independently requires survey completion", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 3150
  resumed.transitionSettled = false
  resumed.clocks[0].playState = "running"
  resumed.clocks[0].currentTime = 2999
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /authoritative duration within 150ms/,
  )
})

test("An unfinished post-end clock cannot hide151ms lag by capping", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 3100
  resumed.transitionSettled = false
  resumed.clocks[0].playState = "running"
  resumed.clocks[0].currentTime = 2949
  assert.throws(
    () => assertResumedResult("fresh-survey", paused, resumed),
    /original 150ms bound/,
  )
})

test("The exact independent3000ms terminal boundary is admitted", () => {
  const { paused, resumed } = currentSurvey()
  resumed.expectedElapsedMs = 3000
  assertResumedResult("fresh-survey", paused, resumed)
})
