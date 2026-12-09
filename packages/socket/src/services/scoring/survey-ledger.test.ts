import {
  QUESTION_TYPES,
  QUIZZ_MODES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import { quizzValidator } from "@razzia/common/validators/quizz"
import {
  recomputeScoresFromLedger,
  type LedgerQuestionEntry,
} from "@razzia/extensions/server"
import { QUESTION_SCORING } from "@razzia/socket/services/scoring"
import {
  createPlayer,
  createQuestion,
  createQuizz,
} from "@razzia/socket/test/fixtures"
import { setup, TICK_MS } from "@razzia/socket/test/game-setup"
import { afterEach, describe, expect, it, vi } from "vitest"

const player = () =>
  createPlayer({ id: "survey-ledger-player", username: "Synthetic player" })

const entry = (
  questionIndex: number,
  question: Question,
  points: number,
): LedgerQuestionEntry => ({
  questionIndex,
  question,
  answers: [{ playerId: player().id, answerIds: [0], points }],
})

function replay(entries: LedgerQuestionEntry[]) {
  expect(
    quizzValidator.safeParse(createQuizz(entries.map((item) => item.question)))
      .success,
  ).toBe(true)

  return recomputeScoresFromLedger([player()], entries, QUESTION_SCORING)[0]
}

afterEach(() => {
  vi.useRealTimers()
})

describe("TQL07 survey ledger neutrality", () => {
  it("does not award retained correct-answer points when a survey is followed by a quiz", () => {
    const survey = createQuestion({ playMode: "survey", solutions: [0] })
    const quiz = createQuestion({ playMode: "quiz", solutions: [0] })
    const result = replay([entry(0, survey, 1000), entry(1, quiz, 650)])

    expect(result.points).toBe(650)
    expect(result.streak).toBe(1)
  })

  it("does not subtract a retained survey penalty from earlier quiz scores", () => {
    const quiz = createQuestion({ playMode: "quiz", solutions: [0] })
    const survey = createQuestion({
      playMode: "survey",
      solutions: [],
      penalty: 300,
    })
    const result = replay([
      entry(0, quiz, 200),
      entry(1, survey, 1000),
      entry(2, quiz, 400),
    ])

    expect(result.points).toBe(600)
    expect(result.streak).toBe(2)
  })

  it("keeps later quiz totals finite after a lenient multiple-choice survey", () => {
    const survey = createQuestion({
      type: QUESTION_TYPES.MULTI,
      playMode: "survey",
      solutions: [],
      options: { scoringMode: SCORING_MODES.LENIENT },
    })
    const quiz = createQuestion({ playMode: "quiz", solutions: [0] })
    const result = replay([entry(0, survey, 1000), entry(1, quiz, 650)])

    expect(Number.isFinite(result.points)).toBe(true)
    expect(result.points).toBe(650)
    expect(result.streak).toBe(1)
  })

  it("preserves a quiz streak and latest scored result across an unanswered survey", () => {
    const quiz = createQuestion({ playMode: "quiz", solutions: [0] })
    const survey = createQuestion({ playMode: "survey", solutions: [] })
    const result = replay([
      entry(0, quiz, 200),
      { questionIndex: 1, question: survey, answers: [] },
    ])

    expect(result).toMatchObject({
      points: 200,
      streak: 1,
      lastCorrect: true,
      lastPoints: 200,
    })
  })

  it("honors a round-resolved inherited survey mode and an explicit quiz override", () => {
    const inheritedSurvey = {
      ...entry(
        0,
        createQuestion({ playMode: undefined, solutions: [0] }),
        1000,
      ),
      playMode: "survey" as const,
    }
    const explicitQuiz = {
      ...entry(1, createQuestion({ playMode: "quiz", solutions: [0] }), 650),
      playMode: "quiz" as const,
    }
    const result = replay([inheritedSurvey, explicitQuiz])

    expect(result.points).toBe(650)
    expect(result.streak).toBe(1)
  })

  it("preserves resolved modes in the original Game through reconnect and checkpoint replay", async () => {
    // Original Game/RoundManager with the repository's fake transport/clock.
    // This is an engine integration unit, not real Socket/browser acceptance.
    vi.useFakeTimers()
    const survey = createQuestion({ solutions: [0], maxPoints: 1000 })
    const quiz = createQuestion({
      playMode: "quiz",
      solutions: [0],
      maxPoints: 650,
    })
    const source = createQuizz([survey, quiz], QUIZZ_MODES.SURVEY)
    expect(quizzValidator.safeParse(source).success).toBe(true)
    const { game, sockets, createSocket, start, reachAnswers } = setup(source, [
      "Alice",
    ])

    try {
      await start()
      game.selectAnswer(sockets[0], [0])
      game.advance()
      await vi.advanceTimersByTimeAsync(TICK_MS)
      expect(game.players[0].points).toBe(0)

      game.advance()
      await reachAnswers(quiz, false)
      const reconnected = createSocket("alice-survey-reconnected", "alice")
      game.reconnect(reconnected)
      game.selectAnswer(reconnected, [0])
      game.advance()
      await vi.advanceTimersByTimeAsync(TICK_MS)
      expect.soft(game.players[0].points).toBe(650)
      expect.soft(game.players[0].streak).toBe(1)

      expect(game.roundManager.replayFromCheckpoint(1)).toBe(true)
      await reachAnswers(quiz, false)
      expect(game.players[0].points).toBe(0)
      game.selectAnswer(reconnected, [0])
      game.advance()
      await vi.advanceTimersByTimeAsync(TICK_MS)
      expect.soft(game.players[0].points).toBe(650)
      expect.soft(game.players[0].streak).toBe(1)
    } finally {
      game.dispose()
    }
  })
})
