import { expect, it } from "vitest"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import { resultPlaybackElapsed } from "./result-playback-clock"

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
