import { expect, it } from "vitest"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import {
  resultPlaybackElapsed,
  resultRevealReady,
} from "./result-playback-clock"

const snapshot = (paused = false): ExtensionStateEnvelope => ({
  v: 1,
  gameId: "clock",
  seq: 1,
  epoch: 1,
  phase: "responses",
  startedAt: 10000,
  pause: {
    paused,
    remainingMs: null,
    deadline: null,
    phase: "responses",
    epoch: 1,
  },
  extras: { resultPlayback: { elapsedMs: 1200, sampledAt: 11200 } },
})

it("adds only elapsed transport time with server offset when running", () => {
  expect(resultPlaybackElapsed(snapshot(), 500, 11000)).toBe(1500)
  expect(resultPlaybackElapsed(snapshot(), 500, 10000)).toBe(1200)
})

it("holds the authoritative result sample for paused newly connected viewers", () => {
  expect(resultPlaybackElapsed(snapshot(true), 500, 30000)).toBe(1200)
  expect(
    resultPlaybackElapsed({ ...snapshot(true), extras: {} }, 500, 30000),
  ).toBe(0)
})

it("ignores unrelated phases and falls back for old running servers", () => {
  expect(
    resultPlaybackElapsed({ ...snapshot(), phase: "question" }, 0, 12000),
  ).toBeUndefined()
  expect(resultPlaybackElapsed({ ...snapshot(), extras: {} }, 500, 11000)).toBe(
    1500,
  )
})

it("keeps personal correctness embargoed through pause and split status delivery", () => {
  const paused = snapshot(true)
  expect(resultRevealReady(paused, 500, 50000)).toBe(false)
  expect(resultRevealReady({ ...paused, phase: "question" }, 500, 50000)).toBe(
    false,
  )
  expect(resultRevealReady({ ...paused, phase: "prepared" }, 500, 50000)).toBe(
    false,
  )
  expect(resultRevealReady(snapshot(), 500, 12499)).toBe(false)
  expect(resultRevealReady(snapshot(), 500, 12500)).toBe(true)
  expect(
    resultRevealReady(
      {
        ...paused,
        extras: { resultPlayback: { elapsedMs: 3000, sampledAt: 50000 } },
      },
      500,
      50000,
    ),
  ).toBe(true)
  expect(resultRevealReady(null, 0, 50000)).toBe(true)
})

it("uses only the authoritative sample until the connection clock is acknowledged", () => {
  expect(resultPlaybackElapsed(snapshot(), undefined, 500000)).toBe(1200)
  expect(resultRevealReady(snapshot(), undefined, 500000)).toBe(false)
  expect(
    resultPlaybackElapsed({ ...snapshot(), extras: {} }, undefined, 500000),
  ).toBe(0)
  expect(resultRevealReady(null, undefined, 500000)).toBe(true)
})
