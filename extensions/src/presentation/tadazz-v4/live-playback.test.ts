import { describe, expect, it } from "vitest"
import {
  pausedCountdownRemainingMsFor,
  scenePlaybackFor,
  resultElapsedMsToReconcile,
  shouldSettleLockedResultTransition,
} from "./live-playback"
import { TADAZZ_V4_SCENES } from "./types"

describe("authoritative live pause during scene reconstruction", () => {
  it("settles only decorative paused snapshots", () => {
    for (const scene of TADAZZ_V4_SCENES.filter(
      (value) => value !== "countdown" && value !== "survey-results",
    )) {
      expect(
        scenePlaybackFor(scene, {
          reducedMotion: false,
          livePlayback: { paused: true },
        }),
      ).toEqual({
        reducedMotion: true,
        settleScene: true,
        pauseAfterCommit: false,
        countdownRemainingMs: undefined,
      })
    }
  })

  it("holds result information at its authoritative position without skipping motion on resume", () => {
    for (const resultElapsedMs of [0, 1500, 2999, 3000, 5000]) {
      expect(
        scenePlaybackFor("survey-results", {
          reducedMotion: false,
          livePlayback: { paused: true, resultElapsedMs },
        }),
      ).toMatchObject({
        reducedMotion: false,
        settleScene: false,
        pauseAfterCommit: true,
      })
    }
    expect(
      scenePlaybackFor("survey-results", {
        reducedMotion: true,
        livePlayback: { paused: true, resultElapsedMs: 1500 },
      }),
    ).toMatchObject({
      reducedMotion: true,
      settleScene: false,
      pauseAfterCommit: true,
    })
  })

  it("finishes countdown decoration while retaining the exact frozen real clock", () => {
    for (const countdownRemainingMs of [0, 14250, 30000]) {
      expect(
        scenePlaybackFor("countdown", {
          reducedMotion: false,
          livePlayback: { paused: true, countdownRemainingMs },
        }),
      ).toEqual({
        reducedMotion: true,
        settleScene: false,
        pauseAfterCommit: true,
        countdownRemainingMs,
      })
    }
  })

  it("also holds a live countdown while its remainder snapshot is absent", () => {
    expect(
      scenePlaybackFor("countdown", {
        reducedMotion: false,
        livePlayback: { paused: true },
      }),
    ).toMatchObject({
      settleScene: false,
      pauseAfterCommit: true,
      countdownRemainingMs: undefined,
    })
  })

  it("restores normal question motion after resume without a stale frozen clock", () => {
    expect(
      scenePlaybackFor("question", {
        reducedMotion: false,
        livePlayback: { paused: false, countdownRemainingMs: 14250 },
        imperativeRemainingMs: 12000,
      }),
    ).toEqual({
      reducedMotion: false,
      settleScene: false,
      pauseAfterCommit: false,
      countdownRemainingMs: undefined,
    })
    expect(
      pausedCountdownRemainingMsFor(
        { paused: true, countdownRemainingMs: 0 },
        12000,
      ),
    ).toBe(0)
  })

  it("preserves the user's reduced-motion preference after live resume", () => {
    expect(
      scenePlaybackFor("question", {
        reducedMotion: true,
        livePlayback: { paused: false },
      }),
    ).toMatchObject({
      reducedMotion: true,
      settleScene: false,
      pauseAfterCommit: false,
    })
  })

  it("does not make preview no-argument pause sticky across seek reconstruction", () => {
    for (const scene of ["question", "survey-results", "countdown"] as const) {
      expect(scenePlaybackFor(scene, { reducedMotion: false })).toEqual({
        reducedMotion: false,
        settleScene: false,
        pauseAfterCommit: false,
        countdownRemainingMs: undefined,
      })
    }
  })

  it("retains the existing explicit countdown-pause remainder for other callers", () => {
    for (const countdownRemainingMs of [0, 14250]) {
      expect(
        scenePlaybackFor("countdown", {
          reducedMotion: false,
          imperativeRemainingMs: countdownRemainingMs,
        }),
      ).toEqual({
        reducedMotion: false,
        settleScene: false,
        pauseAfterCommit: true,
        countdownRemainingMs,
      })
    }
  })
})

describe("existing live result transport reconciliation", () => {
  it("keeps normal presence snapshots stable while honoring paused snapshots and edges", () => {
    const running = { paused: false, resultElapsedMs: 3200, transportKey: "a" }
    expect(
      resultElapsedMsToReconcile(running, { ...running, resultElapsedMs: 600 }),
    ).toBeUndefined()
    const paused = { ...running, paused: true, resultElapsedMs: 1135 }
    expect(resultElapsedMsToReconcile(running, paused)).toBe(1135)
    expect(
      resultElapsedMsToReconcile(paused, { ...paused, resultElapsedMs: 1200 }),
    ).toBe(1200)
    expect(
      resultElapsedMsToReconcile(paused, {
        ...paused,
        paused: false,
        resultElapsedMs: 1300,
      }),
    ).toBe(1300)
  })
  it("seeks new connections and rejects unavailable or invalid samples", () => {
    const previous = { paused: false, resultElapsedMs: 3200, transportKey: "a" }
    expect(
      resultElapsedMsToReconcile(previous, {
        ...previous,
        transportKey: "b",
        resultElapsedMs: 700,
      }),
    ).toBe(700)
    expect(
      resultElapsedMsToReconcile(undefined, {
        paused: false,
        resultElapsedMs: 0,
      }),
    ).toBe(0)
    expect(
      resultElapsedMsToReconcile(previous, { paused: true }),
    ).toBeUndefined()
    expect(
      resultElapsedMsToReconcile(previous, {
        paused: true,
        resultElapsedMs: Number.NaN,
      }),
    ).toBeUndefined()
    expect(
      resultElapsedMsToReconcile(previous, {
        paused: true,
        resultElapsedMs: -1,
      }),
    ).toBe(0)
  })
})

describe("already committed vote-lock before a paused authoritative result", () => {
  it("settles the outgoing lock only with a finite nonnegative result clock", () => {
    for (const resultElapsedMs of [0, 1, 1125, 2999, 3000, 5000]) {
      expect(
        shouldSettleLockedResultTransition("vote-locked", {
          paused: true,
          resultElapsedMs,
        }),
      ).toBe(true)
    }
  })

  it("preserves every other native scene including information clocks and wipe", () => {
    for (const scene of TADAZZ_V4_SCENES.filter(
      (value) => value !== "vote-locked",
    )) {
      expect(
        shouldSettleLockedResultTransition(scene, {
          paused: true,
          resultElapsedMs: 1125,
        }),
      ).toBe(false)
    }

    expect(
      shouldSettleLockedResultTransition(undefined, {
        paused: true,
        resultElapsedMs: 1125,
      }),
    ).toBe(false)
  })

  it("retains unqualified, running and imperative-preview pause behavior", () => {
    for (const resultElapsedMs of [
      undefined,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(
        shouldSettleLockedResultTransition("vote-locked", {
          paused: true,
          resultElapsedMs,
        }),
      ).toBe(false)
    }

    expect(
      shouldSettleLockedResultTransition("vote-locked", {
        paused: false,
        resultElapsedMs: 1125,
      }),
    ).toBe(false)
    expect(shouldSettleLockedResultTransition("vote-locked", undefined)).toBe(
      false,
    )
  })
})
