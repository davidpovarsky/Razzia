import assert from "node:assert/strict"
import test from "node:test"
import {
  audienceFavoriteIds,
  type Snapshot,
} from "../../../theme-packages/number-quest-original/1.2.0/theme/src/scene-model.ts"

// Narrow presentation controls only; no native browser acceptance is asserted here.
const state = (changes: Partial<Snapshot> = {}): Snapshot => ({
  roomId: "nq-favorite-control",
  questionId: "q1",
  epoch: 1,
  sequence: 1,
  role: "spectator",
  phase: "results",
  locale: "en",
  reducedMotion: true,
  title: "Number Quest",
  question: "A synthetic survey",
  revealStage: "correct",
  answers: [
    { id: "a", label: "A", votes: 3, percent: 60 },
    { id: "b", label: "B", votes: 2, percent: 40 },
  ],
  leaders: [],
  personalResult: null,
  serverTime: 1000,
  deadline: null,
  remainingMs: 0,
  paused: false,
  canAnswer: false,
  labels: { waiting: "Waiting", submit: "Submit", results: "Results" },
  ...changes,
})

test("audience badge waits for completed native reveal and never labels quiz correctness", () => {
  for (const revealStage of [undefined, "pending", "audience"] as const) {
    assert.deepEqual(audienceFavoriteIds(state({ revealStage })), [])
  }
  assert.deepEqual(audienceFavoriteIds(state({ phase: "voting" })), [])
  assert.deepEqual(
    audienceFavoriteIds(
      state({
        answers: [
          { id: "a", label: "Popular wrong answer", votes: 9, correct: false },
          { id: "b", label: "Correct answer", votes: 1, correct: true },
        ],
      }),
    ),
    [],
  )
})

test("public positive vote counts retain every tied favourite, without recomputing respondents", () => {
  assert.deepEqual(audienceFavoriteIds(state()), ["a"])
  assert.deepEqual(
    audienceFavoriteIds(
      state({
        answers: [
          { id: "a", label: "First", votes: 3, percent: 10 },
          { id: "b", label: "Tied", votes: 3, percent: 80 },
          { id: "c", label: "Other", votes: 2, percent: 10 },
        ],
      }),
    ),
    ["a", "b"],
  )
})

test("zero, missing or invalid vote counts never manufacture a favourite", () => {
  assert.deepEqual(audienceFavoriteIds(state({ answers: [] })), [])
  for (const votes of [0, undefined, -1, 1.5, Number.NaN]) {
    assert.deepEqual(
      audienceFavoriteIds(
        state({
          answers: [
            { id: "a", label: "A", votes },
            { id: "b", label: "B", votes: 0 },
          ],
        }),
      ),
      [],
    )
  }
})
