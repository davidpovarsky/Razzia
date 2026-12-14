import assert from "node:assert/strict"
import test from "node:test"
import {
  authoredRound,
  confirmedWinners,
  displayRoster,
  formatNumber,
  numberQuestScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "../../../theme-packages/number-quest-original/1.2.0/theme/src/scene-model.ts"

// Unit-level public snapshots only. These controls are not native product acceptance.
function snapshot(changes: Partial<Snapshot> = {}): Snapshot {
  return {
    roomId: "number-quest-contract",
    questionId: "original-question",
    epoch: 2,
    sequence: 4,
    role: "spectator",
    phase: "voting",
    locale: "en",
    reducedMotion: true,
    title: "Authored saved game title",
    question: "Original authored question",
    answers: [],
    leaders: [],
    personalResult: null,
    serverTime: 10000,
    deadline: 22000,
    remainingMs: 12000,
    paused: false,
    canAnswer: false,
    labels: { waiting: "Waiting", submit: "Submit", results: "Results" },
    ...changes,
  }
}

test("only a host-confirmed competitive finale can present a winner", () => {
  const leaders = [{ rank: 1, label: "Actual winner", score: 0 }]
  assert.deepEqual(confirmedWinners(snapshot({ leaders })), [])
  assert.equal(numberQuestScene(snapshot({ phase: "closing", leaders })), "closing")
  const finale = snapshot({ phase: "closing", cardKind: "finale", leaders })
  assert.equal(numberQuestScene(finale), "winner")
  assert.deepEqual(confirmedWinners(finale), leaders)
})

test("survey and story closings without standings do not manufacture a winner", () => {
  assert.equal(numberQuestScene(snapshot({ phase: "closing", cardKind: "summary" })), "closing")
  assert.equal(numberQuestScene(snapshot({ phase: "closing", finalLeaderboard: true })), "closing")
  assert.deepEqual(confirmedWinners(snapshot({ fullShow: { winners: [{ title: "Story choice" }] } })), [])
})

test("final standings preserve all authoritative first-place ties and scores", () => {
  const leaders = [
    { rank: 1, label: "Actual first", score: 123 },
    { rank: 1, label: "Actual tied first", score: 123 },
    { rank: 3, label: "Actual third", score: 90 },
  ]
  assert.deepEqual(confirmedWinners(snapshot({ finalLeaderboard: true, leaders })), leaders.slice(0, 2))
  assert.equal(numberQuestScene(snapshot({ phase: "leaderboard", finalLeaderboard: true, leaders })), "leaderboard")
})

test("question clock and reveal state do not select an independent question engine", () => {
  for (const phase of ["question", "answerCards", "voting", "voteLocked"] as const) {
    assert.equal(numberQuestScene(snapshot({ phase, remainingMs: 3570, paused: true })), "question")
  }
  assert.equal(numberQuestScene(snapshot({ phase: "results", revealStage: "audience" })), "results")
  assert.equal(numberQuestScene(snapshot({ phase: "results", revealStage: "correct" })), "results")
})

test("round numbers must be authored and never inferred from question count", () => {
  assert.equal(authoredRound(snapshot({ questionNumber: 5, questionCount: 8 })), undefined)
  assert.equal(authoredRound(snapshot({ scene: { round: 4, roundNumber: 2 } })), 2)
  assert.equal(numberQuestScene(snapshot({ phase: "interlude", cardKind: "transition" })), "round")
  assert.equal(numberQuestScene(snapshot({ phase: "interlude", cardKind: "media" })), "content")
  assert.equal(numberQuestScene(snapshot({ phase: "interlude", cardKind: "countdown", scene: { roundNumber: 2 } })), "content")
})

test("participant details remain manager-only and obey hidden roster policy", () => {
  const roster = [{ id: "a", label: "+972 50 000 0000", connected: true }]
  for (const role of ["player", "spectator"] as const) {
    assert.equal(displayRoster(snapshot({ role, roster })), undefined)
  }
  assert.equal(displayRoster(snapshot({ role: "manager", roster, lobby: { playerDisplay: "hidden" } })), undefined)
  assert.deepEqual(displayRoster(snapshot({ role: "manager", roster, lobby: { playerDisplay: "registered" } })), roster)
  assert.equal(displayRoster(snapshot({ role: "manager" })), undefined)
})

test("multiple-choice answer vote sums are not used as unique respondent counts", () => {
  const answers = [{ id: "1", label: "A", votes: 4 }, { id: "2", label: "B", votes: 4 }]
  assert.equal(responseCount(snapshot({ questionType: "multi", answers })), undefined)
  assert.equal(responseCount(snapshot({ questionType: "multi", answers, fullShow: { voteCount: 4 } })), 4)
  assert.equal(responseCount(snapshot({ interimResults: { sourceQuestionId: null, questionText: "Poll", totalResponders: 0, options: [] } })), 0)
})

test("secondary dial numbers use only supplied eligible data and deduplicate the primary", () => {
  const joinPhoneNumber = "+972 2 000 0000"
  const lobby = { joinMode: "both" as const, dialNumbers: { il: joinPhoneNumber, uk: "+44 20 0000 0000" } }
  assert.deepEqual(secondaryJoinNumbers(snapshot({ joinPhoneNumber, lobby })), [lobby.dialNumbers.uk])
  assert.deepEqual(secondaryJoinNumbers(snapshot({ joinPhoneNumber, lobby: { ...lobby, joinMode: "web-only" } })), [])
  assert.deepEqual(secondaryJoinNumbers(snapshot()), [])
})

test("display formatting retains real numeric values across existing locales", () => {
  for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    assert.equal(formatNumber(locale, 1234), new Intl.NumberFormat(locale).format(1234))
  }
})
