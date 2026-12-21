import assert from "node:assert/strict"
import { test } from "node:test"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { getPublicDemo } from "../../../../extensions/src/core/show-library/public-demo-catalogue"
import { preflightShowImport } from "../../../../extensions/src/core/show-import-preflight"
import { quizExtrasV2Schema } from "../../../../extensions/src/core/studio-timeline-schema"
import {
  assertAuthoredSchool,
  assertFinalLedger,
  assertNativeQuestions,
  assertSchoolLibraryListing,
  assertPersonalResult,
  countsFor,
  percentagesFor,
  SCHOOL_PLAYERS,
  SCHOOL_QUESTIONS,
  SCHOOL_THEME,
  SCHOOL_TIMELINE_KINDS,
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
    cooldown: 2,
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

test("actual classroom catalogue preserves all eight independently authored School cards", () => {
  const demo = getPublicDemo("classroom")
  assert(demo)
  assert.equal(demo.metadata.id, "classroom")
  assertAuthoredSchool(demo.show)
})

function convertedClassroom() {
  const demo = getPublicDemo("classroom")
  assert(demo)
  assert.equal(demo.metadata.id, "classroom")
  assert.equal(demo.metadata.questionCount, 8)
  assertAuthoredSchool(demo.show)
  const preflight = preflightShowImport(
    JSON.stringify(demo.show),
    "classroom.tada.json",
  )
  assert.equal(preflight.ok, true)
  assert.deepEqual(preflight.issues, [])
  assert(preflight.normalizedBundleDraft)
  assert(preflight.summary)
  assert.equal(preflight.summary.totalCards, 12)
  assert.equal(preflight.summary.questionCount, 8)
  assert.equal(preflight.summary.quizCount, 7)
  assert.equal(preflight.summary.surveyCount, 1)
  const bundle = preflight.normalizedBundleDraft
  const quiz = quizzValidator.parse(bundle.quizz)
  const extras = quizExtrasV2Schema.parse(bundle.extras)
  assert.deepEqual(
    extras.timeline.map((step) => step.kind),
    SCHOOL_TIMELINE_KINDS,
  )
  assert.deepEqual(extras.defaults.showTheme, {
    ...SCHOOL_THEME,
    overrides: {},
  })
  assert.equal(extras.defaults.leaderboardPolicy, "cardOnly")
  assert.equal(extras.questionIds.length, 8)
  assert.equal(new Set(extras.questionIds).size, 8)
  assert.deepEqual(
    extras.timeline.flatMap((step) =>
      step.kind === "question" ? [step.questionId] : [],
    ),
    extras.questionIds,
  )

  return { quiz, extras }
}

test("actual classroom conversion preserves all eight native questions and its serialized roundtrip", () => {
  const { quiz, extras } = convertedClassroom()
  assertNativeQuestions(quiz)
  const serialized = JSON.stringify(quiz)
  const restored = quizzValidator.parse(JSON.parse(serialized))
  assertNativeQuestions(restored)
  const survey = restored.questions.at(7)
  assert(survey)
  assert.equal(survey.solutions, undefined)
  assert.equal(Object.hasOwn(survey, "solutions"), false)
  const restoredExtras = quizExtrasV2Schema.parse(
    JSON.parse(JSON.stringify(extras)),
  )
  assert.deepEqual(
    JSON.parse(JSON.stringify(restoredExtras)),
    JSON.parse(JSON.stringify(extras)),
  )
})

test("native School rejects explicit survey solutions and changed quiz solution indices", () => {
  const { quiz } = convertedClassroom()
  assertNativeQuestions(quiz)
  for (const solutions of [[], [0], null, false, 0, "", {}]) {
    const changed = {
      ...quiz,
      questions: quiz.questions.map((question, index) =>
        index === 7 ? { ...question, solutions } : question,
      ),
    }
    assert.throws(() => assertNativeQuestions(changed))
  }
  for (let index = 0; index < 7; index += 1) {
    const original = quiz.questions.at(index)
    assert(original)
    const solution = original.solutions?.at(0)
    assert(solution !== undefined)
    for (const solutions of [undefined, [], [(solution + 1) % 4], null]) {
      const changed = {
        ...quiz,
        questions: quiz.questions.map((question, questionIndex) =>
          questionIndex === index ? { ...question, solutions } : question,
        ),
      }
      assert.throws(() => assertNativeQuestions(changed))
    }
  }
})

function libraryWindow() {
  return {
    quizId: "school_contract_quiz",
    importStartedAt: Date.parse("2026-12-07T12:00:00.000Z"),
    listedAt: Date.parse("2026-12-07T12:00:02.000Z"),
  }
}

function libraryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "school_contract_quiz",
    subject: "School Files",
    posterUrl: "/tadazz-show/school-files/poster.png",
    questionCount: 8,
    updatedAt: "2026-12-07T12:00:01.000Z",
    ...overrides,
  }
}

test("School library listing admits the complete independently expected metadata", () => {
  const demo = getPublicDemo("classroom")
  assert(demo)
  assert.equal(demo.show.posterUrl, "/tadazz-show/school-files/poster.png")
  assert.equal(demo.metadata.questionCount, 8)
  const row = libraryRow()
  const response = {
    quizz: [
      {
        id: "existing_example",
        subject: "Existing example",
        questionCount: 1,
        updatedAt: "2020-01-01T00:00:00.000Z",
      },
      row,
    ],
  }
  assert.deepEqual(assertSchoolLibraryListing(response, libraryWindow()), row)
})

test("School library listing requires one exact subject and imported identity", () => {
  const row = libraryRow()
  for (const quizz of [
    [],
    [libraryRow({ id: "different_quiz" })],
    [libraryRow({ subject: "Different title" })],
    [row, libraryRow()],
    [row, libraryRow({ id: "second_school" })],
    [row, libraryRow({ subject: "Duplicate imported identity" })],
  ]) {
    assert.throws(() => assertSchoolLibraryListing({ quizz }, libraryWindow()))
  }
})

test("School library listing rejects missing altered or additional metadata", () => {
  for (const override of [
    { questionCount: 7 },
    { questionCount: 9 },
    { questionCount: "8" },
    { posterUrl: "/tadazz-show/school-files/wrong.png" },
    { posterUrl: "" },
    { posterUrl: null },
    { unexpected: "metadata must not be silently discarded" },
  ]) {
    assert.throws(() =>
      assertSchoolLibraryListing(
        { quizz: [libraryRow(override)] },
        libraryWindow(),
      ),
    )
  }
  for (const field of [
    "id",
    "subject",
    "posterUrl",
    "questionCount",
    "updatedAt",
  ]) {
    const row: Record<string, unknown> = libraryRow()
    const missing = Object.fromEntries(
      Object.entries(row).filter(([key]) => key !== field),
    )
    assert.throws(() =>
      assertSchoolLibraryListing({ quizz: [missing] }, libraryWindow()),
    )
  }
})

test("School library listing rejects stale future or noncanonical update times", () => {
  for (const updatedAt of [
    "2026-12-07T11:59:59.999Z",
    "2026-12-07T12:00:02.001Z",
    "2026-12-07T12:00:01Z",
    "2026-12-07T14:00:01.000+02:00",
    "not-a-date",
    "",
    0,
    null,
    undefined,
  ]) {
    assert.throws(() =>
      assertSchoolLibraryListing(
        { quizz: [libraryRow({ updatedAt })] },
        libraryWindow(),
      ),
    )
  }
})

test("School library listing rejects invalid import observation windows", () => {
  const valid = libraryWindow()
  for (const observation of [
    { ...valid, quizId: "" },
    { ...valid, quizId: "../other" },
    { ...valid, importStartedAt: Number.NaN },
    { ...valid, importStartedAt: Number.POSITIVE_INFINITY },
    { ...valid, importStartedAt: 0 },
    { ...valid, importStartedAt: valid.importStartedAt + 0.5 },
    { ...valid, listedAt: Number.NaN },
    { ...valid, listedAt: Number.POSITIVE_INFINITY },
    { ...valid, listedAt: valid.importStartedAt - 1 },
    { ...valid, listedAt: valid.listedAt + 0.5 },
  ]) {
    assert.throws(() =>
      assertSchoolLibraryListing({ quizz: [libraryRow()] }, observation),
    )
  }
})
