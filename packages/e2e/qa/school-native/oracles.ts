import assert from "node:assert/strict"

// Independent public classroom contract. Do not derive truth or vote choices
// from the imported game, its renderer, its score calculator or its results.
export const SCHOOL_TITLE = "School Files"

export const SCHOOL_POSTER_URL = "/tadazz-show/school-files/poster.png"

export const SCHOOL_THEME = { id: "school-files", version: "1.1.0" } as const

export const SCHOOL_PLAYERS = [
  "School Alice",
  "School Bob",
  "School Cara",
] as const

export const SCHOOL_QUESTIONS = [
  {
    key: "maths",
    question: "What is 8 × 6?",
    answers: ["42", "46", "48", "56"],
    solution: 2,
    votes: [2, 0, 0],
  },
  {
    key: "language",
    question: "Which word is an adjective?",
    answers: ["Jump", "Quickly", "Bright", "Pencil"],
    solution: 2,
    votes: [2, 2, 1],
  },
  {
    key: "science",
    question: "What do plants absorb through their roots?",
    answers: ["Sunlight", "Water", "Clouds", "Moonlight"],
    solution: 1,
    votes: [1, 0, 2],
  },
  {
    key: "geometry",
    question: "How many degrees are there in a right angle?",
    answers: ["45", "90", "180", "360"],
    solution: 1,
    votes: [1, 3, 3],
  },
  {
    key: "fractions",
    question: "Which fraction is equal to one half?",
    answers: ["2/4", "1/4", "3/4", "4/4"],
    solution: 0,
    votes: [0, 0, 1],
  },
  {
    key: "science-sky",
    question: "Which object orbits Earth?",
    answers: ["The Sun", "Mars", "The Moon", "Venus"],
    solution: 2,
    votes: [2, 0, 3],
  },
  {
    key: "time",
    question: "How many minutes are there in an hour and a half?",
    answers: ["60", "75", "90", "120"],
    solution: 2,
    votes: [2, 1, 1],
  },
  {
    key: "reflection",
    question: "Which discovery would you like to explore next?",
    answers: [
      "Space and planets",
      "Animals and nature",
      "Numbers and puzzles",
      "Stories and imagination",
    ],
    solution: null,
    votes: [1, 1, 3],
  },
] as const

export const SCHOOL_TIMELINE_KINDS = [
  "opening",
  "question",
  "question",
  "question",
  "question",
  "transition",
  "question",
  "question",
  "question",
  "question",
  "leaderboard",
  "closing",
] as const

export function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value))

  return value as Record<string, unknown>
}

export function array(value: unknown): unknown[] {
  assert(Array.isArray(value))

  return value as unknown[]
}

export function finite(value: unknown): number {
  assert(typeof value === "number" && Number.isFinite(value))

  return value
}

export function text(value: unknown): string {
  assert(typeof value === "string")

  return value
}

export function questionAt(index: number) {
  assert(Number.isInteger(index) && index >= 0 && index < 8)
  const question = SCHOOL_QUESTIONS.at(index)
  assert(question)

  return question
}

export function countsFor(index: number) {
  const question = questionAt(index)

  return question.answers.map(
    (_, answerIndex) =>
      question.votes.filter((vote) => vote === answerIndex).length,
  )
}

export function percentagesFor(index: number) {
  return countsFor(index).map((count) => Math.round((count * 100) / 3))
}

export function assertAuthoredSchool(value: unknown) {
  const show = record(value)
  assert.equal(show.format, "tada-show")
  assert.equal(show.version, 1)
  assert.equal(show.title, SCHOOL_TITLE)
  assert.equal(show.baseGameMode, "quiz")
  assert.deepEqual(show.settings, [])
  assert.deepEqual(record(show.defaults).showTheme, {
    ...SCHOOL_THEME,
    overrides: {},
  })
  const cards = array(show.cards).map(record)
  assert.equal(cards.length, 12)
  assert.deepEqual(
    cards.map((card) => card.kind),
    [
      "opening",
      "quiz",
      "quiz",
      "quiz",
      "quiz",
      "transition",
      "quiz",
      "quiz",
      "quiz",
      "survey",
      "leaderboard",
      "closing",
    ],
  )
  const questions = cards.filter(
    (card) => card.kind === "quiz" || card.kind === "survey",
  )
  questions.forEach((card, index) => {
    const expected = questionAt(index)
    assert.deepEqual(card, {
      key: expected.key,
      kind: expected.solution === null ? "survey" : "quiz",
      questionType: "single",
      question: expected.question,
      timeSeconds: 25,
      cooldownSeconds: 2,
      maxPoints: expected.solution === null ? 0 : 1000,
      penalty: 0,
      correctAnswers: expected.solution === null ? [] : [expected.solution + 1],
      answers: expected.answers.map((answer) => ({
        text: answer,
        display: "text",
      })),
    })
  })
  assert.deepEqual(cards.at(0), {
    key: "welcome",
    kind: "opening",
    title: "Class Files",
    subtitle: "Choose your answer. Share the moment.",
    durationMs: 4000,
    advance: "auto",
  })
  assert.deepEqual(cards.at(5), {
    key: "halfway",
    kind: "transition",
    title: "Keep the momentum",
    description: "There is still time for a surprise.",
    durationMs: 2500,
    advance: "auto",
  })
  assert.deepEqual(cards.at(10), {
    key: "final-scores",
    kind: "leaderboard",
    title: "Your moment to shine",
    durationMs: 6000,
    advance: "manual",
  })
  assert.deepEqual(cards.at(11), {
    key: "thank-you",
    kind: "closing",
    title: "Thanks for playing together!",
    subtitle: "Keep the laughter. Take the memories.",
    durationMs: 5000,
    advance: "manual",
  })
}

export function assertNativeQuestions(value: unknown) {
  const quiz = record(value)
  assert.equal(quiz.subject, SCHOOL_TITLE)
  assert.equal(quiz.gameMode, "quiz")
  const questions = array(quiz.questions).map(record)
  assert.equal(questions.length, 8)
  questions.forEach((question, index) => {
    const expected = questionAt(index)
    assert.equal(question.type, "single")
    assert.equal(
      question.playMode,
      expected.solution === null ? "survey" : "quiz",
    )
    assert.equal(question.question, expected.question)
    assert.deepEqual(question.answers, expected.answers)
    assert.deepEqual(
      question.solutions,
      expected.solution === null ? undefined : [expected.solution],
    )
    assert.equal(question.time, 25)
    assert.equal(question.cooldown, 2)
    assert.equal(question.maxPoints, expected.solution === null ? 0 : 1000)
    assert.equal(question.penalty, 0)
  })
}

export function assertSchoolLibraryListing(
  value: unknown,
  expected: {
    quizId: string
    importStartedAt: number
    listedAt: number
  },
) {
  const { quizId, importStartedAt, listedAt } = expected
  assert.match(quizId, /^[A-Za-z0-9_-]+$/u)
  assert(Number.isSafeInteger(importStartedAt) && importStartedAt > 0)
  assert(Number.isSafeInteger(listedAt) && listedAt >= importStartedAt)
  const rows = array(record(value).quizz).map(record)
  const bySubject = rows.filter((row) => row.subject === SCHOOL_TITLE)
  const byId = rows.filter((row) => row.id === quizId)
  assert.equal(bySubject.length, 1)
  assert.equal(byId.length, 1)
  const row = bySubject.at(0)
  assert(row)
  assert.equal(row, byId.at(0))
  assert.deepEqual(Object.keys(row).sort(), [
    "id",
    "posterUrl",
    "questionCount",
    "subject",
    "updatedAt",
  ])
  assert.equal(row.id, quizId)
  assert.equal(row.subject, SCHOOL_TITLE)
  assert.equal(row.questionCount, 8)
  assert.equal(row.posterUrl, SCHOOL_POSTER_URL)
  const updatedAt = text(row.updatedAt)
  const updatedMs = Date.parse(updatedAt)
  assert(Number.isFinite(updatedMs))
  assert.equal(new Date(updatedMs).toISOString(), updatedAt)
  assert(updatedMs >= importStartedAt && updatedMs <= listedAt)

  return {
    id: quizId,
    subject: SCHOOL_TITLE,
    questionCount: 8,
    posterUrl: SCHOOL_POSTER_URL,
    updatedAt,
  }
}

export interface VoteWindow {
  votingStartsAt: number
  clickStartedAt: number
  acceptedObservedAt: number
}

// The real server's acceptance lies between the UI request and its WAIT receipt.
// These clocks share the isolated host; no browser clock or game timer is changed.
// This independently states the public 1000-point linear 25-second rule.
export function scoreBounds(window: VoteWindow) {
  const { votingStartsAt, clickStartedAt, acceptedObservedAt } = window
  assert(
    Number.isFinite(votingStartsAt) &&
      Number.isFinite(clickStartedAt) &&
      Number.isFinite(acceptedObservedAt),
  )
  assert(
    votingStartsAt <= clickStartedAt && clickStartedAt <= acceptedObservedAt,
  )
  assert(clickStartedAt < votingStartsAt + 25_000)
  const at = (time: number) =>
    Math.round(Math.max(0, 1000 - ((time - votingStartsAt) * 1000) / 25_000))

  return { minimum: at(acceptedObservedAt), maximum: at(clickStartedAt) }
}

export function assertPersonalResult(input: {
  questionIndex: number
  playerIndex: number
  result: unknown
  vote: VoteWindow
  previousTotal: number
}) {
  const expected = questionAt(input.questionIndex)
  assert.notEqual(
    expected.solution,
    null,
    "A survey must not send a personal correctness result",
  )
  const vote = expected.votes.at(input.playerIndex)
  assert(vote !== undefined)
  const correct = vote === expected.solution
  const result = record(input.result)
  const points = finite(result.points)
  assert(Number.isInteger(points))
  assert.equal(result.correct, correct)
  assert.equal(result.message, correct ? "game:correct" : "game:wrong")

  if (correct) {
    const bounds = scoreBounds(input.vote)
    assert(points >= bounds.minimum && points <= bounds.maximum)
    assert(points > 0 && points <= 1000)
  } else {
    assert.equal(points, 0)
  }

  assert.equal(result.myPoints, input.previousTotal + points)

  return { points, total: input.previousTotal + points, correct }
}

export function rankedPlayers(totals: readonly number[]) {
  assert.equal(totals.length, 3)

  return SCHOOL_PLAYERS.map((username, index) => {
    const points = totals.at(index)
    assert(points !== undefined && Number.isInteger(points) && points >= 0)

    return { username, points }
  }).sort((left, right) => right.points - left.points)
}

export function assertFinalLedger(
  value: unknown,
  deltas: ReadonlyArray<readonly number[]>,
) {
  assert.equal(deltas.length, 8)
  const totals = SCHOOL_PLAYERS.map((_, playerIndex) =>
    deltas.reduce((sum, row) => sum + finite(row.at(playerIndex)), 0),
  )
  const result = record(value)
  assert.equal(result.subject, SCHOOL_TITLE)
  assert.equal(result.gameMode, "quiz")
  assert.deepEqual(
    result.players,
    rankedPlayers(totals).map((player, index) => ({
      ...player,
      rank: index + 1,
    })),
  )
  const questions = array(result.questions).map(record)
  assert.equal(questions.length, 8)
  questions.forEach((question, index) => {
    const expected = questionAt(index)
    assert.equal(question.question, expected.question)
    assert.equal(question.type, "single")
    assert.equal(question.time, 25)
    assert.equal(question.cooldown, 2)
    assert.equal(
      question.playMode,
      expected.solution === null ? "survey" : "quiz",
    )
    assert.equal(question.maxPoints, expected.solution === null ? 0 : 1000)
    assert.equal(question.penalty, 0)
    assert.notEqual(question.skipped, true)
    assert.equal(question.skipReason, undefined)
    assert.deepEqual(question.answers, expected.answers)
    assert.deepEqual(
      question.solutions,
      expected.solution === null ? undefined : [expected.solution],
    )
    assert.equal(question.playerAnswersCount, 3)
    const answers = array(question.playerAnswers).map(record)
    assert.equal(answers.length, 3)
    assert.deepEqual(
      answers.map((answer) => text(answer.playerName)).sort(),
      [...SCHOOL_PLAYERS].sort(),
    )
    SCHOOL_PLAYERS.forEach((name, playerIndex) => {
      const answer = answers.find((row) => row.playerName === name)
      assert(answer)
      assert.deepEqual(answer.answerIds, [expected.votes.at(playerIndex)])

      if (expected.solution === null) {
        assert.equal(Object.hasOwn(answer, "correct"), false)
        assert.equal(Object.hasOwn(answer, "points"), false)
        assert.equal(deltas.at(index)?.at(playerIndex), 0)
      } else {
        assert.equal(
          answer.correct,
          expected.votes.at(playerIndex) === expected.solution,
        )
        assert.equal(answer.points, deltas.at(index)?.at(playerIndex))
      }
    })
  })

  return { totals, rankings: rankedPlayers(totals) }
}
