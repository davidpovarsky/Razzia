import assert from "node:assert/strict"
import test from "node:test"
import {
  authoredRound,
  audienceFavoriteIds,
  confirmedWinners,
  displayRoster,
  fitText,
  formatNumber,
  staffPartyScene,
  responseCount,
  secondaryJoinNumbers,
  type Snapshot,
} from "../1.3.0/theme/src/scene-model.ts"

// Unit-level public snapshots only. These controls are not native product acceptance.
function snapshot(changes: Partial<Snapshot> = {}): Snapshot {
  return {
    roomId: "staff-party-contract",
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
  assert.equal(
    staffPartyScene(snapshot({ phase: "closing", leaders })),
    "closing",
  )
  const finale = snapshot({ phase: "closing", cardKind: "finale", leaders })
  assert.equal(staffPartyScene(finale), "winner")
  assert.deepEqual(confirmedWinners(finale), leaders)
})

test("survey and story closings without standings do not manufacture a winner", () => {
  assert.equal(
    staffPartyScene(snapshot({ phase: "closing", cardKind: "summary" })),
    "closing",
  )
  assert.equal(
    staffPartyScene(snapshot({ phase: "closing", finalLeaderboard: true })),
    "closing",
  )
  assert.deepEqual(
    confirmedWinners(
      snapshot({ fullShow: { winners: [{ title: "Story choice" }] } }),
    ),
    [],
  )
})

test("final standings preserve all authoritative first-place ties and scores", () => {
  const leaders = [
    { rank: 1, label: "Actual first", score: 123 },
    { rank: 1, label: "Actual tied first", score: 123 },
    { rank: 3, label: "Actual third", score: 90 },
  ]
  assert.deepEqual(
    confirmedWinners(snapshot({ finalLeaderboard: true, leaders })),
    leaders.slice(0, 2),
  )
  assert.equal(
    staffPartyScene(
      snapshot({ phase: "leaderboard", finalLeaderboard: true, leaders }),
    ),
    "leaderboard",
  )
})

test("question clock and reveal state do not select an independent question engine", () => {
  for (const phase of [
    "question",
    "answerCards",
    "voting",
    "voteLocked",
  ] as const) {
    assert.equal(
      staffPartyScene(snapshot({ phase, remainingMs: 3570, paused: true })),
      "question",
    )
  }
  assert.equal(
    staffPartyScene(snapshot({ phase: "results", revealStage: "audience" })),
    "results",
  )
  assert.equal(
    staffPartyScene(snapshot({ phase: "results", revealStage: "correct" })),
    "results",
  )
})

test("round numbers must be authored and never inferred from question count", () => {
  assert.equal(
    authoredRound(snapshot({ questionNumber: 5, questionCount: 8 })),
    undefined,
  )
  assert.equal(
    authoredRound(snapshot({ scene: { round: 4, roundNumber: 2 } })),
    2,
  )
  assert.equal(
    staffPartyScene(snapshot({ phase: "interlude", cardKind: "transition" })),
    "round",
  )
  assert.equal(
    staffPartyScene(snapshot({ phase: "interlude", cardKind: "media" })),
    "content",
  )
  assert.equal(
    staffPartyScene(
      snapshot({
        phase: "interlude",
        cardKind: "countdown",
        scene: { roundNumber: 2 },
      }),
    ),
    "content",
  )
})

test("participant details remain manager-only and obey hidden roster policy", () => {
  const roster = [{ id: "a", label: "+972 50 000 0000", connected: true }]
  for (const role of ["player", "spectator"] as const) {
    assert.equal(displayRoster(snapshot({ role, roster })), undefined)
  }
  assert.equal(
    displayRoster(
      snapshot({ role: "manager", roster, lobby: { playerDisplay: "hidden" } }),
    ),
    undefined,
  )
  assert.deepEqual(
    displayRoster(
      snapshot({
        role: "manager",
        roster,
      }),
    ),
    roster,
  )
  // The host draws its own board of names here; a second list would repeat it.
  for (const playerDisplay of ["registered", "connected"] as const) {
    assert.equal(
      displayRoster(
        snapshot({ role: "manager", roster, lobby: { playerDisplay } }),
      ),
      undefined,
    )
  }
  assert.equal(displayRoster(snapshot({ role: "manager" })), undefined)
})

test("multiple-choice answer vote sums are not used as unique respondent counts", () => {
  const answers = [
    { id: "1", label: "A", votes: 4 },
    { id: "2", label: "B", votes: 4 },
  ]
  assert.equal(
    responseCount(snapshot({ questionType: "multi", answers })),
    undefined,
  )
  assert.equal(
    responseCount(
      snapshot({ questionType: "multi", answers, fullShow: { voteCount: 4 } }),
    ),
    4,
  )
  assert.equal(
    responseCount(
      snapshot({
        interimResults: {
          sourceQuestionId: null,
          questionText: "Poll",
          totalResponders: 0,
          options: [],
        },
      }),
    ),
    0,
  )
})

test("secondary dial numbers use only supplied eligible data and deduplicate the primary", () => {
  const joinPhoneNumber = "+972 2 000 0000"
  const lobby = {
    joinMode: "both" as const,
    dialNumbers: { il: joinPhoneNumber, uk: "+44 20 0000 0000" },
  }
  assert.deepEqual(secondaryJoinNumbers(snapshot({ joinPhoneNumber, lobby })), [
    lobby.dialNumbers.uk,
  ])
  assert.deepEqual(
    secondaryJoinNumbers(
      snapshot({ joinPhoneNumber, lobby: { ...lobby, joinMode: "web-only" } }),
    ),
    [],
  )
  assert.deepEqual(secondaryJoinNumbers(snapshot()), [])
})

test("display formatting retains real numeric values across existing locales", () => {
  for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    assert.equal(
      formatNumber(locale, 1234),
      new Intl.NumberFormat(locale).format(1234),
    )
  }
})

test("survey favourites wait for completed reveal and preserve tied actual counts", () => {
  const answers = [
    { id: "a", label: "A", votes: 5 },
    { id: "b", label: "B", votes: 5 },
    { id: "c", label: "C", votes: 2 },
  ]
  assert.deepEqual(
    audienceFavoriteIds(
      snapshot({ phase: "results", revealStage: "correct", answers }),
    ),
    ["a", "b"],
  )
  for (const revealStage of ["pending", "audience"] as const) {
    assert.deepEqual(
      audienceFavoriteIds(snapshot({ phase: "results", revealStage, answers })),
      [],
    )
  }
})
test("quiz popularity can never turn an incorrect answer into a favourite badge", () => {
  const answers = [
    { id: "a", label: "A", votes: 9, correct: false },
    { id: "b", label: "B", votes: 1, correct: true },
  ]
  assert.deepEqual(
    audienceFavoriteIds(
      snapshot({ phase: "results", revealStage: "correct", answers }),
    ),
    [],
  )
})
test("unknown or zero poll counts cannot manufacture an audience favourite", () => {
  for (const answers of [
    [{ id: "a", label: "A", votes: 0 }],
    [{ id: "a", label: "A" }],
    [{ id: "a", label: "A", votes: -1 }],
  ]) {
    assert.deepEqual(
      audienceFavoriteIds(
        snapshot({ phase: "results", revealStage: "correct", answers }),
      ),
      [],
    )
  }
})

test("answer text takes the largest size that breaks no word and fits its lines", () => {
  const box = { width: 80, height: 74, max: 16.5, min: 7.5 }
  assert.equal(fitText(["Yes", "No"], box), box.max)
  const long = fitText(["An endless snack cupboard", "A massage chair"], box)
  // 1.2.1 broke this word as "cupboar-d".
  assert.ok(long < box.max && long > box.min)
  assert.ok(fitText(["תיבת דואר ריקה"], box) > 12)
  assert.equal(fitText(["Uninterruptedly ".repeat(30)], box), box.min)
})
