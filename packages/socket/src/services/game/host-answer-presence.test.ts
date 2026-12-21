import { QUIZZ_MODES } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { setup, MANAGER, TICK_MS } from "@razzia/socket/test/game-setup"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Room = ReturnType<typeof setup>
const games: Array<Room["game"]> = []

function room(mode: "quiz" | "survey" = QUIZZ_MODES.QUIZ) {
  const questions = [0, 1].map(() =>
    createQuestion({
      time: 120,
      solutions: mode === QUIZZ_MODES.SURVEY ? [] : [0],
      playMode: mode,
      maxPoints: 1000,
    }),
  )
  const value = setup(createQuizz(questions, mode), ["Alice", "Bob", "Charlie"])
  games.push(value.game)
  value.game.updateSettings({
    endOnAllAnswered: false,
    autoAdvance: { enable: false, responsesDelay: 5, leaderboardDelay: 5 },
  })

  return { ...value, questions }
}

function participant(game: Room["game"], clientId = "alice") {
  const value = game
    .getHostPresenceSnapshot()
    .players.find((player) => player.clientId === clientId)
  expect(value).toBeDefined()

  return value!
}

async function reveal(value: Room) {
  value.game.advance()
  await vi.advanceTimersByTimeAsync(TICK_MS)
  expect(value.lastStatus(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  for (const game of games.splice(0)) {
    game.dispose()
  }
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe("host answer presence through the real round lifecycle", () => {
  it.each([QUIZZ_MODES.QUIZ, QUIZZ_MODES.SURVEY])(
    "retains accepted answers through %s reveal without marking nonresponders",
    async (mode) => {
      const value = room(mode)
      await value.start()
      const [alice, bob] = value.sockets
      expect(value.game.selectAnswer(alice, [0]).accepted).toBe(true)
      expect(value.game.selectAnswer(bob, [1]).accepted).toBe(true)
      expect(participant(value.game).answeredCurrentQuestion).toBe(true)
      expect(participant(value.game, "charlie").answeredCurrentQuestion).toBe(
        false,
      )

      await reveal(value)

      expect(participant(value.game).answeredCurrentQuestion).toBe(true)
      expect(participant(value.game, "bob").answeredCurrentQuestion).toBe(true)
      expect(participant(value.game, "charlie").answeredCurrentQuestion).toBe(
        false,
      )
      expect(participant(value.game).points).toBe(
        mode === QUIZZ_MODES.QUIZ ? 1000 : 0,
      )
      expect(participant(value.game, "bob").points).toBe(0)
      // Live voting and admission retain their original cleared-answer contract.
      expect(value.game.roundManager.getAnswerCount()).toBe(0)
      expect(value.game.roundManager.getAnsweredPlayerIds().size).toBe(0)
    },
  )

  it("retains the same answered roster row and score after reveal reconnect", async () => {
    const value = room()
    await value.start()
    const [alice] = value.sockets
    expect(value.game.selectAnswer(alice, [0]).accepted).toBe(true)
    const identity = participant(value.game).rosterPlayerId
    await reveal(value)

    value.game.setPlayerDisconnected(alice.id)
    const replacement = value.createSocket("alice-after-reveal", "alice")
    value.game.reconnect(replacement)

    expect(participant(value.game)).toMatchObject({
      rosterPlayerId: identity,
      answeredCurrentQuestion: true,
      points: 1000,
      status: "connected",
    })
    expect(value.game.getHostPresenceSnapshot().registeredTotal).toBe(3)
    expect(
      value.game.roundManager.getQuestionLedgerEntry(0)?.answers,
    ).toMatchObject([{ playerId: replacement.id }])
  })

  it("resets answer presence only for the next question while preserving points", async () => {
    const value = room()
    await value.start()
    expect(value.game.selectAnswer(value.sockets[0], [0]).accepted).toBe(true)
    await reveal(value)
    expect(participant(value.game).answeredCurrentQuestion).toBe(true)

    value.game.advance()
    value.game.advance()
    await value.reachAnswers(value.questions[1], false)

    expect(participant(value.game)).toMatchObject({
      answeredCurrentQuestion: false,
      points: 1000,
    })
    expect(value.game.selectAnswer(value.sockets[1], [1]).accepted).toBe(true)
    await reveal(value)
    expect(participant(value.game).answeredCurrentQuestion).toBe(false)
    expect(participant(value.game, "bob").answeredCurrentQuestion).toBe(true)
    expect(participant(value.game).points).toBe(1000)
  })

  it("clears a scored answer when the host reopens that question for a fresh vote", async () => {
    const value = room()
    await value.start()
    expect(value.game.selectAnswer(value.sockets[0], [0]).accepted).toBe(true)
    await reveal(value)
    expect(participant(value.game).answeredCurrentQuestion).toBe(true)

    expect(value.game.roundManager.reopenQuestion(0)).toBe(true)
    await value.reachAnswers(value.questions[0], false)
    expect(participant(value.game)).toMatchObject({
      answeredCurrentQuestion: false,
      points: 0,
    })
    expect(value.game.selectAnswer(value.sockets[0], [0]).accepted).toBe(true)
    await reveal(value)
    expect(participant(value.game)).toMatchObject({
      answeredCurrentQuestion: true,
      points: 1000,
    })
    expect(
      value.game.roundManager.getQuestionLedgerEntry(0)?.answers,
    ).toHaveLength(1)
  })

  it("clears an accepted answer when an active vote is cancelled", async () => {
    const value = room()
    await value.start()
    expect(value.game.selectAnswer(value.sockets[0], [0]).accepted).toBe(true)
    expect(participant(value.game).answeredCurrentQuestion).toBe(true)

    expect(value.game.roundManager.cancelActiveVote()).toBe(true)
    expect(participant(value.game)).toMatchObject({
      answeredCurrentQuestion: false,
      points: 0,
    })
    expect(value.game.roundManager.getAnswerCount()).toBe(0)
  })
})
