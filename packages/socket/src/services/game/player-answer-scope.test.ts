import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EVENTS, QUESTION_LEAD_IN_MS } from "@razzia/common/constants"
import { extensionStateEnvelopeSchema } from "@razzia/extensions/core"
import Game from "@razzia/socket/services/game"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import {
  FIRST_QUESTION_DELAY_MS,
  NEXT_QUESTION_DELAY_MS,
  setup,
} from "@razzia/socket/test/game-setup"

async function persistedGame() {
  const fake = createFakeIo()
  const manager = fake.createSocket("scope-manager")
  const player = fake.createSocket("scope-player")
  const quizz = {
    ...createQuizz([
      createQuestion({ time: 120 }),
      createQuestion({ time: 120 }),
    ]),
    id: randomUUID(),
  }
  const game = new Game(fake.io, "scope-manager", quizz)
  game.reconnect(manager)
  expect(game.join(player, "Scoped player")).toBeNull()
  game.updateSettings({
    endOnAllAnswered: false,
    autoAdvance: { enable: false, responsesDelay: 5, leaderboardDelay: 5 },
  })
  const state = () =>
    extensionStateEnvelopeSchema.parse(
      fake.lastEvent(manager.id, EVENTS.EXTENSIONS.STATE)?.data,
    )
  const scope = () => {
    const current = state()
    expect(current.questionId).toBeTruthy()

    return { epoch: current.epoch, questionId: current.questionId! }
  }
  const command = (
    action: "END_ANSWER_TIMER" | "PREVIOUS_SCREEN",
    payload: Record<string, unknown> = {},
  ) =>
    game.handleExtensionCommand({
      v: 1,
      gameId: game.gameId,
      requestId: randomUUID(),
      action,
      payload: { epoch: state().epoch, ...payload },
    })

  // Use the native platform opening, lobby and RoundManager, not a stub session.
  await game.start(manager)
  await game.start(manager)
  void game.start(manager)
  await vi.advanceTimersByTimeAsync(
    FIRST_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
  )
  expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true)
  expect(state().phase).toBe("question")

  return { ...fake, game, manager, player, state, scope, command }
}

describe("browser answer admission against the real native game", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it("rejects partial, wrong-question and wrong-epoch scope before mutating the round", async () => {
    const { game, player, scope } = await persistedGame()
    const current = scope()
    for (const partial of [
      { epoch: current.epoch },
      { questionId: current.questionId },
    ]) {
      expect(game.selectAnswer(player, [0], partial)).toEqual({
        accepted: false,
        reason: "invalid_answer_scope",
      })
    }
    expect(
      game.selectAnswer(player, [0], { ...current, epoch: current.epoch + 1 }),
    ).toEqual({
      accepted: false,
      reason: "stale_epoch",
    })
    expect(
      game.selectAnswer(player, [0], { ...current, questionId: randomUUID() }),
    ).toEqual({
      accepted: false,
      reason: "stale_question",
    })
    expect(game.roundManager.getAnswerCount()).toBe(0)
    expect(game.selectAnswer(player, [0], current)).toEqual({ accepted: true })
    expect(game.selectAnswer(player, [0], current).accepted).toBe(false)
    expect(game.roundManager.getAnswerCount()).toBe(1)
  })

  it("Previous invalidates the same question's prior epoch and rolls back its one score", async () => {
    const { game, player, scope, command } = await persistedGame()
    const old = scope()
    expect(game.selectAnswer(player, [0], old).accepted).toBe(true)
    expect(command("END_ANSWER_TIMER").success).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(game.players[0].points).toBeGreaterThan(0)
    expect(command("PREVIOUS_SCREEN", { confirmed: true }).success).toBe(true)
    await vi.advanceTimersByTimeAsync(
      NEXT_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
    )
    const reopened = scope()
    expect(reopened.questionId).toBe(old.questionId)
    expect(reopened.epoch).toBeGreaterThan(old.epoch)
    expect(game.players[0].points).toBe(0)
    expect(game.selectAnswer(player, [0], old)).toEqual({
      accepted: false,
      reason: "stale_epoch",
    })
    expect(game.roundManager.getAnswerCount()).toBe(0)
    expect(game.selectAnswer(player, [0], reopened).accepted).toBe(true)
    expect(command("END_ANSWER_TIMER").success).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(game.players[0].points).toBeGreaterThan(0)
    expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  })

  it("rejects an old question's delayed vote and retains old unscoped client compatibility", async () => {
    const { game, player, scope, command } = await persistedGame()
    const first = scope()
    expect(command("END_ANSWER_TIMER").success).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    game.advance()
    game.advance()
    await vi.advanceTimersByTimeAsync(
      NEXT_QUESTION_DELAY_MS + QUESTION_LEAD_IN_MS,
    )
    expect(game.roundManager.currentQuestionIndex).toBe(1)
    expect(game.roundManager.isCurrentlyAcceptingAnswers).toBe(true)
    expect(scope().questionId).not.toBe(first.questionId)
    expect(game.selectAnswer(player, [0], first)).toEqual({
      accepted: false,
      reason: "stale_epoch",
    })
    expect(game.roundManager.getAnswerCount()).toBe(0)
    expect(game.selectAnswer(player, [0]).accepted).toBe(true)
    expect(game.roundManager.getAnswerCount()).toBe(1)
  })

  it("does not mistake a legacy RoundManager generation for an authoritative extension identity", async () => {
    const { game, sockets, start } = setup(createQuizz([createQuestion()]))
    await start()
    expect(
      game.selectAnswer(sockets[0], [0], {
        epoch: game.roundManager.currentEpoch,
        questionId: "invented",
      }),
    ).toEqual({ accepted: false, reason: "invalid_answer_scope" })
    expect(game.roundManager.getAnswerCount()).toBe(0)
    expect(game.selectAnswer(sockets[0], [0]).accepted).toBe(true)
  })
})
