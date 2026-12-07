import assert from "node:assert/strict"
import { test } from "node:test"
import {
  assertFinalLedger,
  assertPersonalResult,
  countsFor,
  percentagesFor,
  SCHOOL_PLAYERS,
  SCHOOL_QUESTIONS,
  scoreBounds,
} from "./oracles"

// These are isolated admission controls. They do not run an application, score
// live answers or substitute for either new real Game/Socket browser identity.
const window = {
  votingStartsAt: 100_000,
  clickStartedAt: 100_300,
  acceptedObservedAt: 100_500,
}

function personal(overrides: Record<string, unknown> = {}) {
  return {
    questionIndex: 0,
    playerIndex: 0,
    vote: window,
    previousTotal: 450,
    result: {
      correct: true,
      message: "game:correct",
      points: 985,
      myPoints: 1435,
      ...overrides,
    },
  }
}

function ledgerFixture() {
  const deltas = [
    [980, 0, 0],
    [980, 980, 0],
    [980, 0, 0],
    [980, 0, 0],
    [980, 980, 0],
    [980, 0, 0],
    [980, 0, 0],
    [0, 0, 0],
  ]
  const questions = SCHOOL_QUESTIONS.map((question) => ({
    question: question.question,
    type: "single",
    time: 25,
    cooldown: 3,
    playMode: question.solution === null ? "survey" : "quiz",
    maxPoints: question.solution === null ? 0 : 1000,
    penalty: 0,
    answers: [...question.answers],
    ...(question.solution === null ? {} : { solutions: [question.solution] }),
    playerAnswersCount: 3,
    playerAnswers: SCHOOL_PLAYERS.map((name, index) => ({
      playerName: name,
      answerIds: [question.votes[index]],
      ...(question.solution === null
        ? {}
        : {
            correct: question.votes[index] === question.solution,
            points: question.votes[index] === question.solution ? 980 : 0,
          }),
    })),
  }))
  const ledger = {
    subject: "School Files",
    gameMode: "quiz",
    players: [
      { username: "School Alice", points: 6860, rank: 1 },
      { username: "School Bob", points: 1960, rank: 2 },
      { username: "School Cara", points: 0, rank: 3 },
    ],
    questions,
  }

  return { ledger, deltas }
}

test("score window independently bounds the real 25-second 1000-point rule", () => {
  assert.deepEqual(scoreBounds(window), { minimum: 980, maximum: 988 })
  assert.deepEqual(assertPersonalResult(personal()), {
    points: 985,
    total: 1435,
    correct: true,
  })
})

test("response observation may follow the deadline but the real click must precede it", () => {
  assert.deepEqual(
    scoreBounds({
      votingStartsAt: 100_000,
      clickStartedAt: 124_900,
      acceptedObservedAt: 125_100,
    }),
    { minimum: 0, maximum: 4 },
  )
  assert.throws(() =>
    scoreBounds({
      votingStartsAt: 100_000,
      clickStartedAt: 125_001,
      acceptedObservedAt: 125_010,
    }),
  )
})

test("reversed or nonfinite vote evidence is rejected", () => {
  assert.throws(() => scoreBounds({ ...window, acceptedObservedAt: 100_299 }))
  assert.throws(() => scoreBounds({ ...window, clickStartedAt: Number.NaN }))
})

test("a correct-looking result outside the independent score window is rejected", () => {
  assert.throws(() =>
    assertPersonalResult(personal({ points: 1000, myPoints: 1450 })),
  )
})

test("personal correctness cannot be inferred from the largest audience count", () => {
  assert.deepEqual(countsFor(0), [2, 0, 1, 0])
  assert.deepEqual(percentagesFor(0), [67, 0, 33, 0])
  assert.throws(() =>
    assertPersonalResult(
      personal({
        correct: false,
        message: "game:wrong",
        points: 0,
        myPoints: 450,
      }),
    ),
  )
})

test("wrong answers must earn zero despite a plausible total", () => {
  const value = personal({
    correct: false,
    message: "game:wrong",
    points: 0,
    myPoints: 450,
  })
  value.playerIndex = 1
  assert.deepEqual(assertPersonalResult(value), {
    points: 0,
    total: 450,
    correct: false,
  })
  value.result.points = 985
  value.result.myPoints = 1435
  assert.throws(() => assertPersonalResult(value))
})

test("an inflated cumulative total is rejected", () => {
  assert.throws(() => assertPersonalResult(personal({ myPoints: 1436 })))
})

test("a survey cannot qualify a personal correctness result", () => {
  assert.throws(() => assertPersonalResult({ ...personal(), questionIndex: 7 }))
})

test("complete independently known eight-question ledger is admitted", () => {
  const { ledger, deltas } = ledgerFixture()
  assert.deepEqual(assertFinalLedger(ledger, deltas), {
    totals: [6860, 1960, 0],
    rankings: [
      { username: "School Alice", points: 6860 },
      { username: "School Bob", points: 1960 },
      { username: "School Cara", points: 0 },
    ],
  })
})

test("a missing original question cannot qualify a completed School journey", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions.pop()
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("a changed original 25-second question cannot qualify", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions[2].time = 20
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("the crowd favourite cannot replace the actual correct answer", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions[0].solutions = [0]
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("a skipped-question flag is rejected even with otherwise plausible rows", () => {
  const { ledger, deltas } = ledgerFixture()
  Object.assign(ledger.questions[0], { skipped: true })
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("the final ledger must retain all three genuine votes", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions[3].playerAnswers.pop()
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("changed submitted answer IDs are rejected", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions[4].playerAnswers[1].answerIds = [3]
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("persisted per-question points must match the previously admitted live award", () => {
  const { ledger, deltas } = ledgerFixture()
  ledger.questions[4].playerAnswers[0].points = 981
  assert.throws(() => assertFinalLedger(ledger, deltas))
})

test("survey correctness and points fields are rejected even when false or zero", () => {
  const first = ledgerFixture()
  Object.assign(first.ledger.questions[7].playerAnswers[0], { correct: false })
  assert.throws(() => assertFinalLedger(first.ledger, first.deltas))
  const second = ledgerFixture()
  Object.assign(second.ledger.questions[7].playerAnswers[0], { points: 0 })
  assert.throws(() => assertFinalLedger(second.ledger, second.deltas))
})

test("a fabricated final score or reordered ranking is rejected", () => {
  const first = ledgerFixture()
  first.ledger.players[0].points += 1
  assert.throws(() => assertFinalLedger(first.ledger, first.deltas))
  const second = ledgerFixture()
  second.ledger.players.reverse()
  assert.throws(() => assertFinalLedger(second.ledger, second.deltas))
})
