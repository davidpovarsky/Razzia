import assert from "node:assert/strict"
import test from "node:test"
import {
  audienceFavorites,
  currentShowYear,
  openingDisplayYear,
  authoredRound,
  confirmedWinners,
  displayRoster,
  formatNumber,
  formatPercent,
  openingTitleLines,
  originalScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "../1.0.0/theme/src/scene-model.ts"
import { themeCopy, themeLocales } from "../1.0.0/theme/src/messages.ts"

function snapshot(overrides: Record<string, unknown> = {}): Snapshot {
  // Only the base is complete; cases intentionally supply malformed overrides.
  const base: Snapshot = {
    phase: "question",
    role: "manager",
    locale: "en",
    title: "A real authored title",
    answers: [],
    leaders: [],
    questionId: "real-question-id",
    roomId: "qa-time-scene-room",
    epoch: 0,
    sequence: 0,
    reducedMotion: false,
    question: "",
    personalResult: null,
    serverTime: 0,
    deadline: null,
    remainingMs: 0,
    paused: false,
    canAnswer: false,
    labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
  }

  // Keep partial/malformed overrides intact at this test-only boundary.
  return { ...base, ...overrides } as Snapshot
}

test("question phases keep one presentation family through vote lock", () => {
  for (const phase of [
    "question",
    "answerCards",
    "voting",
    "voteLocked",
  ] as const) {
    assert.equal(originalScene(snapshot({ phase })), "question")
  }
  assert.equal(originalScene(snapshot({ phase: "results" })), "results")
  assert.equal(
    originalScene(snapshot({ phase: "results", answerRecap: { items: [] } })),
    "content",
  )
})

test("interstitial content is not mistaken for a round title", () => {
  assert.equal(
    originalScene(snapshot({ phase: "interlude", cardKind: "media" })),
    "content",
  )
  assert.equal(
    originalScene(snapshot({ phase: "interlude", cardKind: "transition" })),
    "round",
  )
  assert.equal(
    originalScene(
      snapshot({ phase: "interlude", scene: { preset: "round-two" } }),
    ),
    "round",
  )
  assert.equal(authoredRound(snapshot({ questionNumber: 9 })), undefined)
  assert.equal(
    authoredRound(snapshot({ scene: { roundNumber: 0, round: 3 } })),
    0,
  )
  assert.equal(authoredRound(snapshot({ scene: { round: 4 } })), 4)
})

test("a current first-place player does not become an unconfirmed winner", () => {
  const leaders = [{ rank: 1, label: "Unconfirmed lead", score: 20 }]
  assert.deepEqual(confirmedWinners(snapshot({ leaders })), [])
  assert.equal(
    originalScene(snapshot({ phase: "closing", leaders })),
    "closing",
  )
  assert.equal(
    originalScene(
      snapshot({ phase: "closing", cardKind: "finale", leaders: [] }),
    ),
    "closing",
  )
})

test("final ties preserve all actual rank-one winners and their scores", () => {
  const leaders = [
    { rank: 1, label: "First winner", score: 2000 },
    { rank: 1, label: "Second winner", score: 2000 },
    { rank: 3, label: "Third player", score: 1500 },
  ]
  const confirmed = snapshot({
    phase: "closing",
    finalLeaderboard: true,
    leaders,
  })
  assert.deepEqual(confirmedWinners(confirmed), leaders.slice(0, 2))
  assert.equal(originalScene(confirmed), "winner")
  assert.deepEqual(
    confirmedWinners(snapshot({ cardKind: "finale", leaders })),
    leaders.slice(0, 2),
  )
})

test("private roster names stay out of player and spectator presentation", () => {
  const roster = [{ id: "one", label: "Private name", connected: true }]
  assert.equal(displayRoster(snapshot({ role: "player", roster })), undefined)
  assert.equal(
    displayRoster(snapshot({ role: "spectator", roster })),
    undefined,
  )
  assert.equal(
    displayRoster(
      snapshot({ role: "manager", lobby: { playerDisplay: "hidden" }, roster }),
    ),
    undefined,
  )
  assert.equal(displayRoster(snapshot({ role: "manager", roster })), roster)
})

test("unique responder counts never add answer-vote totals", () => {
  assert.equal(
    responseCount(
      snapshot({
        answers: [
          { id: "a", votes: 9 },
          { id: "b", votes: 9 },
        ] as Snapshot["answers"],
      }),
    ),
    undefined,
  )
  assert.equal(
    responseCount(
      snapshot({
        interimResults: { totalResponders: 0 },
        fullShow: { voteCount: 12 },
      }),
    ),
    0,
  )
  assert.equal(responseCount(snapshot({ fullShow: { voteCount: 8 } })), 8)
})

test("web-only joining shows no secondary phone numbers; other modes deduplicate", () => {
  const lobby = {
    dialNumbers: {
      first: "020 1000 1000",
      duplicate: "020 1000 1000",
      second: "020 2000 2000",
      absent: "",
    },
  }
  assert.deepEqual(
    secondaryJoinNumbers(snapshot({ joinPhoneNumber: "020 1000 1000", lobby })),
    ["020 2000 2000"],
  )
  assert.deepEqual(
    secondaryJoinNumbers(
      snapshot({ lobby: { ...lobby, joinMode: "web-only" } }),
    ),
    [],
  )
})

test("customer titles stay intact while the source concept default can wrap", () => {
  assert.deepEqual(openingTitleLines("Time Travellers"), ["Time", "Travellers"])
  assert.deepEqual(openingTitleLines("נוסעים בזמן"), ["נוסעים", "בזמן"])
  const customerTitle = "משחק משפחתי ארוך — An Authored Title"
  assert.deepEqual(openingTitleLines(customerTitle), [customerTitle])
})

test("locale presentation is bounded to real values and has a language fallback", () => {
  assert.equal(formatNumber("en", 12345), "12,345")
  assert.equal(formatPercent("en", 37), "37%")
  assert.equal(formatNumber("__invalid_locale__", 8), "8")
  assert.equal(formatPercent("__invalid_locale__", 37), "37%")
  for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    assert.ok(themeLocales.includes(locale))
    assert.ok(themeCopy(locale).themeName)
    assert.ok(themeCopy(locale).correct)
    assert.ok(themeCopy(locale).responses)
  }
  assert.equal(themeCopy("HE-il"), themeCopy("he"))
  assert.equal(themeCopy("unknown-language"), themeCopy("en"))
})

test("opening counter uses server year rather than any baked artwork year", () => {
  const host = snapshot({ serverTime: Date.UTC(2034, 4, 2), phaseElapsedMs: 0 })
  assert.equal(currentShowYear(host), 2034)
  assert.equal(openingDisplayYear(host), 2034)
  assert.equal(
    currentShowYear(snapshot({ serverTime: 0 }), Date.UTC(2040, 0, 1)),
    2040,
  )
  assert.equal(
    currentShowYear(snapshot({ serverTime: Number.NaN }), Date.UTC(2041, 0, 1)),
    2041,
  )
})

test("historical stops follow host elapsed time and return to actual current year", () => {
  const host = { serverTime: Date.UTC(2026, 11, 10) }
  assert.equal(
    openingDisplayYear(snapshot({ ...host, phaseElapsedMs: 600 })),
    2016,
  )
  assert.equal(
    openingDisplayYear(snapshot({ ...host, phaseElapsedMs: 1200 })),
    2001,
  )
  assert.equal(
    openingDisplayYear(snapshot({ ...host, phaseElapsedMs: 1800 })),
    1979,
  )
  assert.equal(
    openingDisplayYear(snapshot({ ...host, phaseElapsedMs: 2400 })),
    2026,
  )
  assert.equal(
    openingDisplayYear(
      snapshot({ ...host, phaseElapsedMs: 1800, reducedMotion: true }),
    ),
    2026,
  )
  assert.equal(
    openingDisplayYear(
      snapshot({ ...host, phaseElapsedMs: 1800, paused: true }),
    ),
    1979,
  )
})

test("survey favourite badge preserves all ties and never leaks before reveal", () => {
  const answers = [
    { id: "one", label: "One", votes: 8 },
    { id: "two", label: "Two", votes: 8 },
    { id: "three", label: "Three", votes: 3 },
  ]
  assert.deepEqual(
    audienceFavorites(
      snapshot({ phase: "results", revealStage: "correct", answers }),
    ),
    ["one", "two"],
  )
  assert.deepEqual(
    audienceFavorites(
      snapshot({ phase: "results", revealStage: "audience", answers }),
    ),
    [],
  )
  assert.deepEqual(
    audienceFavorites(
      snapshot({ phase: "voting", revealStage: "correct", answers }),
    ),
    [],
  )
  assert.deepEqual(
    audienceFavorites(
      snapshot({
        phase: "results",
        revealStage: "correct",
        answers: [{ ...answers[0], correct: false }, answers[1]],
      }),
    ),
    [],
  )
  assert.deepEqual(
    audienceFavorites(
      snapshot({
        phase: "results",
        revealStage: "correct",
        answers: [{ id: "none", label: "None", votes: 0 }],
      }),
    ),
    [],
  )
})
