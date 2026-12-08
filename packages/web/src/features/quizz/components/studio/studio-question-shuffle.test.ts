import { describe, expect, it } from "vitest"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  resolveSequenceAppearance,
  sceneConfigSchema,
  type QuizExtrasV2,
  type TimelineItem,
} from "@razzia/extensions/core"
import {
  createStudioHistory,
  isStudioSnapshot,
  moveStudioHistory,
  recordStudioEdit,
  type StudioSnapshot,
} from "./studio-snapshot"
import {
  planQuestionShuffle,
  shuffleStudioQuestions,
} from "./studio-question-shuffle"

const id = (value: number) =>
  `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`
function fixture(count = 6): StudioSnapshot & { extras: QuizExtrasV2 } {
  const questionIds = Array.from({ length: count }, (_, index) => id(index + 1))
  const values = {
    subject: "Keep original account game",
    gameMode: "quiz" as const,
    questions: questionIds.map((_, index) => ({
      type: "single" as const,
      question: `Question ${index + 1}`,
      answers: Array.from(
        { length: 2 + (index % 4) },
        (_unusedAnswer, answer) => `Answer ${answer}`,
      ),
      solutions: [index % 2],
      cooldown: 2,
      time: 20 + index,
    })),
  }
  const extras = createDefaultQuizExtrasV2(
    "original-game",
    questionIds,
    computeCanonicalBaseDigest(values),
  )
  extras.timeline.forEach((item, index) => {
    item.id = id(index + 1001)
  })

  return {
    values,
    extras,
    questionIds,
    selectedTimelineId: extras.timeline[0]?.id ?? null,
    currentIndex: count ? 0 : -1,
  }
}
function scene(
  show: ReturnType<typeof fixture>,
  at: number,
  kind:
    | "transition"
    | "media"
    | "animation"
    | "leaderboard"
    | "answerRecap" = "transition",
) {
  const sceneId = id(2001 + Object.keys(show.extras.scenes).length)
  const config = sceneConfigSchema.parse({
    id: sceneId,
    kind,
    title: "Keep exact screen",
    durationMs: 4000,
  })
  show.extras.scenes[sceneId] = config
  const item = {
    id: id(3001 + Object.keys(show.extras.scenes).length),
    kind,
    sceneId,
  } as TimelineItem
  show.extras.timeline.splice(at, 0, item)

  return item
}
function seeded(seed: number) {
  let value = seed

  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) | 0

    return (value >>> 0) / 4294967296
  }
}
function shuffle(show: StudioSnapshot, seed = 17) {
  const next = shuffleStudioQuestions(show, seeded(seed))
  expect(next).not.toBeNull()
  expect(isStudioSnapshot(next)).toBe(true)

  return next! as StudioSnapshot & { extras: QuizExtrasV2 }
}
function assertAuthoredDataPreserved(
  before: ReturnType<typeof fixture>,
  after: ReturnType<typeof shuffle>,
) {
  const originals = new Map(
    before.questionIds.map((value, index) => [
      value,
      before.values.questions[index],
    ]),
  )
  after.questionIds.forEach((value, index) => {
    expect(after.values.questions[index]).toEqual(originals.get(value))
  })
  expect([...after.questionIds].sort()).toEqual([...before.questionIds].sort())
  expect(after.extras.timeline.map((item) => item.id).sort()).toEqual(
    before.extras.timeline.map((item) => item.id).sort(),
  )
  const {
    timeline: _oldTimeline,
    questionIds: _oldIds,
    ...oldExtras
  } = before.extras
  const {
    timeline: _newTimeline,
    questionIds: _newIds,
    ...newExtras
  } = after.extras
  expect(newExtras).toEqual(oldExtras)
  expect(after.values.subject).toBe(before.values.subject)
  expect(after.values.gameMode).toBe(before.values.gameMode)
}

describe("Studio question shuffle uses existing stable authoring identities", () => {
  it.each([0, 1])("leaves %i-question documents unchanged", (count) => {
    const before = fixture(count)
    expect(planQuestionShuffle(before).movableCount).toBe(0)
    expect(shuffleStudioQuestions(before, seeded(3))).toBeNull()
  })
  it("always swaps two independent questions, including duplicate text", () => {
    const before = fixture(2)
    before.values.questions[1].question = before.values.questions[0].question
    const next = shuffle(before)
    expect(next.questionIds).toEqual([...before.questionIds].reverse())
    assertAuthoredDataPreserved(before, next)
  })
  it("shuffles many questions with 2–5 answers without changing any authored data", () => {
    const before = fixture(14)
    const saved = structuredClone(before)
    const next = shuffle(before)
    expect(next.questionIds).not.toEqual(before.questionIds)
    expect(before).toEqual(saved)
    assertAuthoredDataPreserved(before, next)
  })
  it("retains single, multi, survey and estimation question semantics", () => {
    const before = fixture(5)
    const { questions } = before.values
    questions[1] = {
      ...questions[1],
      type: "multi",
      solutions: [0, 1],
      options: { scoringMode: "balanced" },
    }
    questions[2] = { ...questions[2], playMode: "survey", solutions: undefined }
    questions[3] = {
      ...questions[3],
      type: "estimation",
      answers: ["42"],
      solutions: [0],
      options: { inputMode: "input", min: 0, max: 100, step: 1, margin: 10 },
    }
    assertAuthoredDataPreserved(before, shuffle(before))
  })
  it("keeps question images, answer images, timers, points, audio and decorations attached to their IDs", () => {
    const before = fixture()
    const [, question] = before.values.questions
    question.media = { type: "image", url: "/media/question.png" }
    question.maxPoints = 1000
    question.penalty = 20
    before.extras.perQuestion[before.questionIds[1]] = {
      answerVisuals: [
        {
          answerIndex: 0,
          display: "image",
          url: "/media/answer.png",
          alt: "Original answer",
        },
      ],
      reveal: {
        effect: "blur",
        durationMs: 500,
        trigger: "automatic",
        audience: "all",
      },
    }
    assertAuthoredDataPreserved(before, shuffle(before))
  })
  it("preserves every non-question index, exact screen and question membership in each round", () => {
    const before = fixture(9)
    scene(before, 0)
    scene(before, 4)
    scene(before, 8, "leaderboard")
    scene(before, before.extras.timeline.length)
    const next = shuffle(before)
    const rounds = [
      [1, 2, 3],
      [5, 6, 7],
      [9, 10, 11],
    ]
    for (const positions of rounds) {
      expect(
        positions.map((index) => next.extras.timeline[index].id).sort(),
      ).toEqual(
        positions.map((index) => before.extras.timeline[index].id).sort(),
      )
      expect(
        positions.map((index) => next.extras.timeline[index].id),
      ).not.toEqual(positions.map((index) => before.extras.timeline[index].id))
    }
    before.extras.timeline.forEach((item, index) => {
      if (item.kind !== "question") {
        expect(next.extras.timeline[index]).toEqual(item)
      }
    })
    assertAuthoredDataPreserved(before, next)
  })
  it("keeps question-level round anchors and card theme pins fixed without changing inherited appearances", () => {
    const before = fixture(10)
    before.extras.timeline[3].themeAssignment = {
      round: { id: "family-mix-up", version: "1.0.0" },
    }
    before.extras.timeline[6].themeAssignment = {
      card: { id: "tadazz-classic", version: "1.0.0" },
    }
    const appearances = new Map(
      before.extras.timeline.map((item, index) => [
        item.id,
        resolveSequenceAppearance(
          before.extras.defaults,
          before.extras.timeline,
          index,
        ),
      ]),
    )
    const next = shuffle(before)
    expect(next.extras.timeline[3]).toEqual(before.extras.timeline[3])
    expect(next.extras.timeline[6]).toEqual(before.extras.timeline[6])
    next.extras.timeline.forEach((item, index) => {
      expect(
        resolveSequenceAppearance(
          next.extras.defaults,
          next.extras.timeline,
          index,
        ),
      ).toEqual(appearances.get(item.id))
    })
  })
  it.each(["media", "animation"] as const)(
    "leaves an entire potentially dependent run after %s intact",
    (kind) => {
      const before = fixture(8)
      scene(before, 0, kind)
      scene(before, 6)
      const next = shuffle(before)
      expect(next.extras.timeline.slice(0, 7)).toEqual(
        before.extras.timeline.slice(0, 7),
      )
      expect(next.questionIds.slice(5)).not.toEqual(before.questionIds.slice(5))
      expect(planQuestionShuffle(before).protectedCount).toBe(5)
    },
  )
  it("leaves a run preceding a reveal media screen intact", () => {
    const before = fixture(8)
    scene(before, 5, "media")
    scene(before, 6)
    const next = shuffle(before)
    expect(next.questionIds.slice(0, 5)).toEqual(before.questionIds.slice(0, 5))
    expect(next.questionIds.slice(5)).not.toEqual(before.questionIds.slice(5))
  })
  it("does not reorder a story-building section, but can shuffle a later independent round", () => {
    const before = fixture(7)
    before.extras.defaults.showTheme = {
      id: "story-builder",
      version: "1.0.0",
      overrides: {},
    }
    before.extras.timeline[3].themeAssignment = {
      round: { id: "tadazz-classic", version: "1.0.0" },
    }
    const next = shuffle(before)
    expect(next.questionIds.slice(0, 4)).toEqual(before.questionIds.slice(0, 4))
    expect(next.questionIds.slice(4)).not.toEqual(before.questionIds.slice(4))
  })
  it("protects composition-bound cards until their dependency safety is known", () => {
    const before = fixture()
    before.extras.defaults.showCompositionScopeAliases = {
      first: before.extras.timeline[0].id,
    }
    expect(planQuestionShuffle(before).protectedCount).toBe(6)
    expect(shuffleStudioQuestions(before)).toBeNull()
  })
  it.each(["question", "timeline", "extras"] as const)(
    "protects the full section for unknown %s dependency metadata",
    (where) => {
      const before = fixture(8)
      scene(before, 5)
      let value: object = before.values.questions[2]

      if (where === "timeline") {
        value = before.extras.timeline.at(2) ?? value
      } else if (where === "extras") {
        value = {}
        before.extras.perQuestion[before.questionIds[2]] = value
      }

      Object.assign(value, { dependsOnQuestionId: before.questionIds[0] })
      const next = shuffle(before)
      expect(next.questionIds.slice(0, 5)).toEqual(
        before.questionIds.slice(0, 5),
      )
      expect(next.questionIds.slice(5)).not.toEqual(before.questionIds.slice(5))
    },
  )
  it("preserves scheduled checkpoint identity and recap start positions", () => {
    const before = fixture(10)
    before.extras.leaderboard = {
      mode: "selected",
      afterQuestionIds: [before.questionIds[3]],
    }
    const recap = scene(before, 7, "answerRecap")

    if (recap.kind === "answerRecap") {
      const config = before.extras.scenes[recap.sceneId]

      if (config.kind === "answerRecap") {
        config.startQuestionId = before.questionIds.at(4)
      }
    }

    const next = shuffle(before)
    expect(next.questionIds[3]).toBe(before.questionIds[3])
    expect(next.questionIds[4]).toBe(before.questionIds[4])
    expect(next.extras.scenes).toEqual(before.extras.scenes)
    expect(next.extras.leaderboard).toEqual(before.extras.leaderboard)
  })
  it("keeps implicit every-N leaderboard groups separate", () => {
    const before = fixture(9)
    before.extras.leaderboard = { mode: "everyN", everyN: 3 }
    const next = shuffle(before)
    for (let index = 0; index < 9; index += 3) {
      expect(next.questionIds.slice(index, index + 3).sort()).toEqual(
        before.questionIds.slice(index, index + 3).sort(),
      )
    }
  })
  it("preserves category-end checkpoint groups even without transition cards", () => {
    const before = fixture(9)
    before.extras.leaderboard = { mode: "categoryEnd" }
    before.values.questions.forEach((question, index) => {
      Object.assign(question, {
        category: ["History", "Family", "Final"][Math.floor(index / 3)],
      })
    })
    const next = shuffle(before)
    expect(next.values.questions.map((question) => question.category)).toEqual(
      before.values.questions.map(
        (question) => (question as { category?: string }).category,
      ),
    )
    expect(next.questionIds).not.toEqual(before.questionIds)
  })
  it("protects every question in an interlude-dependent run", () => {
    const before = fixture(8)
    before.extras.perQuestion[before.questionIds[2]] = {
      interlude: {
        kind: "image",
        title: "Remember the picture",
        url: "/media/memory.png",
        durationMs: 5000,
        advance: "auto",
      },
    }
    scene(before, 5)
    const next = shuffle(before)
    expect(next.questionIds.slice(0, 5)).toEqual(before.questionIds.slice(0, 5))
    expect(next.questionIds.slice(5)).not.toEqual(before.questionIds.slice(5))
  })
  it("keeps the selected question stable and updates its native index", () => {
    const before = fixture(2)
    const next = shuffle(before)
    expect(next.selectedTimelineId).toBe(before.selectedTimelineId)
    expect(next.currentIndex).toBe(1)
    expect(next.questionIds[next.currentIndex]).toBe(
      before.questionIds[before.currentIndex],
    )
  })
  it("preserves selected scenes and the remembered question behind that scene", () => {
    const before = fixture(4)
    const intro = scene(before, 0)
    before.selectedTimelineId = intro.id
    before.currentIndex = 2
    const next = shuffle(before)
    expect(next.selectedTimelineId).toBe(intro.id)
    expect(next.questionIds[next.currentIndex]).toBe(before.questionIds[2])
  })
  it("records one native history transaction with exact undo and redo", () => {
    const before = fixture(12)
    scene(before, 6)
    const next = shuffle(before)
    const history = recordStudioEdit(createStudioHistory(), before, next)
    expect(history.past).toHaveLength(1)
    const undone = moveStudioHistory(history, next, "undo")!
    expect(undone.snapshot).toEqual(before)
    const redone = moveStudioHistory(undone.history, undone.snapshot, "redo")!
    expect(redone.snapshot).toEqual(next)
  })
  it("retains the chosen order across a serialized document roundtrip without drawing randomness", () => {
    const before = fixture(20)
    const next = shuffle(before)
    const reopened = JSON.parse(JSON.stringify(next)) as StudioSnapshot
    expect(isStudioSnapshot(reopened)).toBe(true)
    expect(reopened.questionIds).toEqual(next.questionIds)
    expect(planQuestionShuffle(reopened).movableCount).toBe(20)
    expect(reopened.questionIds).toEqual(next.questionIds)
  })
  it("handles a long show without losing or duplicating identities", () => {
    const before = fixture(1000)
    for (let at = 950; at > 0; at -= 50) {
      scene(before, at)
    }
    const next = shuffle(before)
    assertAuthoredDataPreserved(before, next)
    expect(next.questionIds).not.toEqual(before.questionIds)
  })
  it.each([Number.NaN, -0.1, 1, Infinity])(
    "commits nothing for an invalid random value %s",
    (value) => {
      const before = fixture()
      expect(shuffleStudioQuestions(before, () => value)).toBeNull()
    },
  )
  it("bounds retries for a degenerate identity-only random source", () => {
    const before = fixture()
    let draws = 0
    expect(
      shuffleStudioQuestions(before, () => {
        draws += 1

        return 0.999
      }),
    ).toBeNull()
    expect(draws).toBe(32 * 5)
  })
  it("rejects incoherent question/timeline identity arrays without mutation", () => {
    const before = fixture()
    before.questionIds.reverse()
    // The fixture shares IDs with extras, while timeline remains in old order.
    const saved = structuredClone(before)
    expect(shuffleStudioQuestions(before)).toBeNull()
    expect(before).toEqual(saved)
  })
})
