import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  createDefaultQuizExtrasV2,
  type PublicInterimResults,
} from "../../core/index"
import {
  createMediaCompletionCommand,
  mediaCompletionScope,
} from "../../presentation/media-completion-command"
import { createAuthoredCoordinator } from "./authored-coordinator"
import { ExtensionGameSession } from "./session"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(song = false) {
  const questionId = crypto.randomUUID()
  const nextQuestionId = crypto.randomUUID()
  const first = crypto.randomUUID()
  const middle = crypto.randomUUID()
  const second = crypto.randomUUID()
  const extras = createDefaultQuizExtrasV2(
    "synthetic-authored-clock",
    [questionId, nextQuestionId],
    "a".repeat(64),
  )
  extras.scenes[first] = {
    id: first,
    kind: "interimResults",
    durationMs: 500,
    advance: song ? "onMediaEnd" : "auto",
    ...(song
      ? {
          audio: {
            mode: "custom" as const,
            url: "/media/synthetic-timing.wav",
            volume: 0.5,
            loop: false,
          },
          mediaEndFallbackMs: 10000,
        }
      : {}),
  }
  extras.scenes[middle] = {
    id: middle,
    kind: "transition",
    durationMs: 500,
    advance: "manual",
  }
  extras.scenes[second] = {
    id: second,
    kind: "interimResults",
    durationMs: 500,
    advance: "auto",
  }
  extras.timeline = [
    { id: crypto.randomUUID(), kind: "question", questionId },
    { id: crypto.randomUUID(), kind: "interimResults", sceneId: first },
    { id: crypto.randomUUID(), kind: "transition", sceneId: middle },
    { id: crypto.randomUUID(), kind: "interimResults", sceneId: second },
    { id: crypto.randomUUID(), kind: "question", questionId: nextQuestionId },
  ]
  const summary: PublicInterimResults = {
    sourceQuestionId: questionId,
    questionText: "Synthetic question",
    totalResponders: 1,
    options: [{ answerIndex: 0, label: "One", count: 1, percentage: 100 }],
    winners: [0],
    isTie: false,
  }
  const session = new ExtensionGameSession("synthetic-result-room", extras)
  const coordinator = createAuthoredCoordinator(extras, session, {
    onStartQuestion: vi.fn(),
    onFinish: vi.fn(),
    onBroadcastState: vi.fn(),
  })

  if (!coordinator) {
    throw new Error("Native authored coordinator not created")
  }

  session.setDelegate({
    getLastCompletedQuestionSummary: () => summary,
    advanceTimelineScene: (...args) => coordinator.advanceScene(...args),
  })
  coordinator.start()
  coordinator.onQuestionCompleted(0)
  const completion = () => {
    const state = session.getStateSnapshot("manager", [])
    const command = createMediaCompletionCommand(state, true, {
      source: "soundtrack",
      url: "/media/synthetic-timing.wav",
      reason: "ended",
      completionScope: mediaCompletionScope(state),
    })

    if (!command) {
      throw new Error("No current original media completion command")
    }

    return command
  }

  return { session, coordinator, completion }
}

it("restarts the real result clock on jump and previous while cancelling superseded timers", () => {
  const { coordinator } = setup()
  expect(coordinator.getAuthoritativeStepEnvelope()?.durationMs).toBe(3000)
  vi.advanceTimersByTime(1000)
  expect(coordinator.jumpToStep(3, 1, vi.fn())).toBe(true)
  vi.advanceTimersByTime(2000)
  expect(coordinator.currentIndex).toBe(3)
  expect(coordinator.previousScene()).toBe(true)
  expect(coordinator.currentIndex).toBe(2)
  expect(coordinator.previousScene()).toBe(true)
  expect(coordinator.currentIndex).toBe(1)
  vi.advanceTimersByTime(2999)
  expect(coordinator.currentIndex).toBe(1)
  vi.advanceTimersByTime(1)
  expect(coordinator.currentIndex).toBe(2)
  expect(coordinator.advanceScene()).toBe(true)
  expect(coordinator.currentIndex).toBe(3)
  vi.advanceTimersByTime(2999)
  expect(coordinator.currentIndex).toBe(3)
  vi.advanceTimersByTime(1)
  expect(coordinator.currentPhase).toBe("question")
  coordinator.dispose()
})

it("keeps duplicate early soundtrack completion and pause on one fixed active deadline", () => {
  const { coordinator, session, completion } = setup(true)
  vi.advanceTimersByTime(1000)
  const first = completion()
  expect(session.handleCommand(first, true).success).toBe(true)
  expect(coordinator.currentIndex).toBe(1)
  expect(coordinator.getPauseSnapshot().remainingMs).toBe(2000)
  vi.advanceTimersByTime(500)
  expect(
    session.handleCommand({ ...first, requestId: "synthetic-redelivery" }, true)
      .success,
  ).toBe(true)
  expect(coordinator.getPauseSnapshot().remainingMs).toBe(1500)
  expect(coordinator.pauseGame()).toBe(true)
  vi.advanceTimersByTime(9000)
  expect(coordinator.currentIndex).toBe(1)
  expect(coordinator.resumeGame()).toBe(true)
  vi.advanceTimersByTime(1499)
  expect(coordinator.currentIndex).toBe(1)
  vi.advanceTimersByTime(1)
  expect(coordinator.currentIndex).toBe(2)
  expect(() =>
    session.handleCommand(
      { ...first, requestId: "synthetic-stale-redelivery" },
      true,
    ),
  ).toThrow("staleEpoch")
  coordinator.dispose()
})

it("allows manual Next to cancel a deferred media completion without later skipping its successor", () => {
  const { coordinator, session, completion } = setup(true)
  vi.advanceTimersByTime(1000)
  expect(session.handleCommand(completion(), true).success).toBe(true)
  expect(coordinator.currentIndex).toBe(1)
  expect(coordinator.advanceScene()).toBe(true)
  expect(coordinator.currentIndex).toBe(2)
  vi.advanceTimersByTime(12000)
  expect(coordinator.currentIndex).toBe(2)
  coordinator.dispose()
})
