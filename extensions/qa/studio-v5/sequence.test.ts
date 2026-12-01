import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { setup, MANAGER, TICK_MS } from "@razzia/socket/test/game-setup"
import { STATUS } from "@razzia/common/types/game/status"
import { StudioShowCoordinator } from "../../src/server/game/studio-show-coordinator"
import type {
  SceneConfig,
  TimelineItem,
} from "../../src/core/studio-timeline-schema"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
describe("Studio V5 sequence acceptance", () => {
  it("plays twenty distinct mixed quiz/poll questions once in authored order and reaches the real ending", async () => {
    const questions = Array.from({ length: 20 }, (_, i) =>
      createQuestion({
        question: `Studio V5 sequential question ${i}`,
        playMode: i % 2 === 0 ? "quiz" : "survey",
        solutions: i % 2 === 0 ? [0] : [],
        time: 20,
      }),
    )
    const { game, sockets, start, lastStatus } = setup(createQuizz(questions), [
      "Alice",
      "Bob",
    ])
    const observed: number[] = []

    try {
      await start()
      for (let i = 0; i < questions.length; i += 1) {
        if (i > 0) {
          // Wait for the actual phase; previous advance ticks may already have
          // consumed part of the next question's lead-in.
          for (
            let tick = 0;
            tick < 60 && !game.roundManager.isCurrentlyAcceptingAnswers;
            tick += 1
          ) {
            await vi.advanceTimersByTimeAsync(250)
          }
        }

        expect(game.roundManager.currentQuestionIndex).toBe(i)
        expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true)
        observed.push(game.roundManager.currentQuestionIndex)
        game.selectAnswer(sockets[0], [0])
        game.selectAnswer(sockets[1], [1])
        game.advance()
        await vi.advanceTimersByTimeAsync(TICK_MS)
        expect(game.roundManager.currentStepName).toBe("reveal")
        game.advance()
        await vi.advanceTimersByTimeAsync(TICK_MS)

        if (game.roundManager.currentStepName === "leaderboard") {
          game.advance()
          await vi.advanceTimersByTimeAsync(TICK_MS)
        }
      }
      expect(observed).toEqual(Array.from({ length: 20 }, (_, i) => i))
      expect(new Set(observed).size).toBe(20)
      expect(lastStatus(MANAGER)?.name).toBe(STATUS.FINISHED)
      expect(
        game.players.find((p) => p.username === "Alice")?.points,
      ).toBeGreaterThan(0)
    } finally {
      game.dispose()
    }
  })
  it("interleaves all scene kinds with twenty questions and rejects repeated completion/scene epochs", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `question-${i}`)
    const kinds = [
      "opening",
      "transition",
      "media",
      "animation",
      "countdown",
      "leaderboard",
      "interimResults",
      "answerRecap",
      "closing",
    ] as const
    const scenes: Record<string, SceneConfig> = {}
    const timeline: TimelineItem[] = []
    for (let i = 0; i < 20; i += 1) {
      const kind = kinds[i % kinds.length],
        id = `scene-${i}`
      scenes[id] = {
        id,
        kind,
        title: `Scene ${i}`,
        advance: "manual",
        durationMs: 1000,
        ...(kind === "countdown" ? { durationSeconds: 1 } : {}),
        ...(kind === "animation" ? { preset: "spotlight" } : {}),
        ...(kind === "media"
          ? { mediaUrl: "/media/fixture.png", mediaType: "image" }
          : {}),
      } as SceneConfig
      timeline.push(
        { id: `scene-card-${i}`, kind, sceneId: id },
        { id: `question-card-${i}`, kind: "question", questionId: ids[i] },
      )
    }
    const observed: number[] = [],
      finished = vi.fn()
    const coordinator = new StudioShowCoordinator({
      timeline,
      scenes,
      questionIds: ids,
      defaults: {
        newQuestionMode: "quiz",
        leaderboardPolicy: "cardOnly",
        advanceMode: "manual",
      },
      callbacks: {
        onStartQuestion: (i) => {
          observed.push(i)
        },
        onFinish: finished,
        onBroadcastState: () => undefined,
      },
    })
    coordinator.start()
    for (let i = 0; i < 20; i += 1) {
      expect(coordinator.currentStep?.item.kind).not.toBe("question")
      const step = coordinator.currentStep!,
        epoch = coordinator.currentEpoch
      expect(
        coordinator.advanceScene(
          step.item.kind === "question" ? undefined : step.item.sceneId,
          epoch,
        ),
      ).toBe(true)
      expect(coordinator.advanceScene(undefined, epoch)).toBe(false)
      expect(observed.at(-1)).toBe(i)
      coordinator.onQuestionCompleted(i)
      coordinator.onQuestionCompleted(i)
    }
    expect(observed).toEqual(Array.from({ length: 20 }, (_, i) => i))
    expect(finished).toHaveBeenCalledTimes(1)
    expect(coordinator.currentPhase).toBe("finished")
  })
})
