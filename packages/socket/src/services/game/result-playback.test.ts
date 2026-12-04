import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDefaultQuizExtras } from "@razzia/extensions/core"
import { ExtensionGameSession } from "@razzia/extensions/server/game/session"

beforeEach(() => vi.useFakeTimers({ now: 10_000 }))
afterEach(() => vi.useRealTimers())

function createSession() {
  const session = new ExtensionGameSession(
    "results-clock",
    createDefaultQuizExtras("quiz", [crypto.randomUUID()], "0".repeat(64)),
  )
  let paused = false
  session.setDelegate({
    pauseGame: () => {
      paused = true
      return true
    },
    resumeGame: () => {
      paused = false
      return true
    },
    getPauseSnapshot: () => ({ paused, remainingMs: null, deadline: null }),
  })
  session.onQuestionStart(0)
  session.setPhase("responses")
  const command = (action: "PAUSE_GAME" | "RESUME_GAME") =>
    session.handleCommand(
      {
        v: 1,
        gameId: session.gameId,
        action,
        requestId: crypto.randomUUID(),
        payload: { epoch: session.currentEpoch },
      },
      true,
    )
  return { session, command }
}

it("reconstructs the same result time for host, player, and display after pause and reconnect", () => {
  const { session, command } = createSession()
  vi.advanceTimersByTime(1200)
  command("PAUSE_GAME")
  vi.advanceTimersByTime(9000)
  for (const role of ["manager", "player", "spectator"] as const) {
    expect(session.getStateSnapshot(role, []).extras.resultPlayback).toEqual({
      elapsedMs: 1200,
      sampledAt: 20200,
    })
  }
  command("RESUME_GAME")
  vi.advanceTimersByTime(1799)
  expect(
    session.getStateSnapshot("spectator", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 2999 })
  vi.advanceTimersByTime(1)
  expect(
    session.getStateSnapshot("manager", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 3000 })
})

it("restarts the result clock for replay and never adds it to a different phase", () => {
  const { session, command } = createSession()
  vi.advanceTimersByTime(1000)
  command("PAUSE_GAME")
  vi.advanceTimersByTime(10000)
  command("RESUME_GAME")
  session.onQuestionStart(0)
  expect(
    session.getStateSnapshot("player", []).extras.resultPlayback,
  ).toBeUndefined()
  vi.advanceTimersByTime(5000)
  session.setPhase("responses")
  expect(
    session.getStateSnapshot("spectator", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 0 })
  vi.advanceTimersByTime(700)
  session.onPresenceChanged()
  expect(
    session.getStateSnapshot("spectator", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 700 })
})

it("history inspection retains the running clock and a paused Replay starts a new epoch", () => {
  const { session, command } = createSession()
  vi.advanceTimersByTime(1200)
  session.handleCommand(
    {
      v: 1,
      gameId: session.gameId,
      action: "VIEW_HISTORY",
      requestId: crypto.randomUUID(),
      payload: { questionIndex: 0, epoch: session.currentEpoch },
    },
    true,
  )
  expect(
    session.getStateSnapshot("manager", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 1200 })
  command("PAUSE_GAME")
  vi.advanceTimersByTime(9000)
  const previousEpoch = session.currentEpoch
  session.onReplayCheckpoint(0)
  expect(session.currentEpoch).toBeGreaterThan(previousEpoch)
  expect(
    session.getStateSnapshot("manager", []).extras.resultPlayback,
  ).toBeUndefined()
  command("RESUME_GAME")
  session.onQuestionStart(0)
  vi.advanceTimersByTime(500)
  session.setPhase("responses")
  expect(
    session.getStateSnapshot("spectator", []).extras.resultPlayback,
  ).toMatchObject({ elapsedMs: 0 })
})
