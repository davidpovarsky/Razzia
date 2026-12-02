import { NO_TIME_LIMIT } from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import {
  sceneConfigSchema,
  type SceneConfig,
  type TimelineItem,
} from "@razzia/extensions/core"
import { describe, expect, it } from "vitest"
import {
  advancedEditorPreference,
  describeSimpleStudioCards,
  normalizeSimpleNumber,
  simpleSceneDurationLimits,
} from "./simple-studio-model"

const question = (title: string, playMode?: "quiz" | "survey"): Question => ({
  type: "single",
  ...(playMode ? { playMode } : {}),
  question: title,
  answers: ["One", "Two"],
  solutions: [1],
  cooldown: 2,
  time: 20,
})

describe("Simple Studio shared-document projection", () => {
  it("preserves all eleven screen identities, authored order and advanced settings", () => {
    const sceneKinds = [
      "opening",
      "closing",
      "media",
      "animation",
      "transition",
      "countdown",
      "leaderboard",
      "interimResults",
      "answerRecap",
    ] as const
    const scenes: Record<string, SceneConfig> = Object.fromEntries(
      sceneKinds.map((kind, index) => [
        kind,
        sceneConfigSchema.parse({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          kind,
          title: `${kind} title`,
          ...(kind === "countdown"
            ? { durationSeconds: 9 }
            : { durationMs: 5500 }),
          themeOverrides: {
            themeId: "royal-quiz",
            themeVersion: "1.0.0",
            overrides: { elements: { title: { fontSize: 32 } } },
          },
        }),
      ]),
    )
    const timeline: TimelineItem[] = [
      { id: "quiz-card", kind: "question", questionId: "quiz" },
      { id: "survey-card", kind: "question", questionId: "survey" },
      ...sceneKinds.map((kind) => ({
        id: `${kind}-card`,
        kind,
        sceneId: kind,
      })),
    ]
    const input = {
      timeline,
      scenes,
      questions: [question("Quiz", "quiz"), question("Poll", "survey")],
      questionIds: ["quiz", "survey"],
      gameMode: "quiz" as const,
    }
    const before = structuredClone(input)
    const cards = describeSimpleStudioCards(input)
    expect(cards.map((card) => card.id)).toEqual(
      timeline.map((item) => item.id),
    )
    expect(cards.map((card) => card.kind)).toEqual([
      "quiz",
      "survey",
      ...sceneKinds,
    ])
    expect(
      cards.find((card) => card.kind === "countdown")?.durationSeconds,
    ).toBe(9)
    expect(cards.find((card) => card.kind === "opening")?.durationSeconds).toBe(
      5.5,
    )
    expect(input).toEqual(before)
  })

  it("resolves migrated native question order without creating new IDs or counting scenes as questions", () => {
    const cards = describeSimpleStudioCards({
      timeline: [
        { id: "opening-card", kind: "opening", sceneId: "opening" },
        { id: "old-first-card", kind: "question", questionId: "old-first" },
        { id: "transition-card", kind: "transition", sceneId: "transition" },
        { id: "old-second-card", kind: "question", questionId: "old-second" },
      ],
      scenes: {},
      questionIds: ["new-first", "new-second"],
      questions: [question("First"), question("Second")],
      gameMode: "quiz",
    })
    expect(
      cards
        .filter((card) => card.questionIndex !== null)
        .map((card) => [card.id, card.questionIndex, card.title]),
    ).toEqual([
      ["old-first-card", 0, "First"],
      ["old-second-card", 1, "Second"],
    ])
  })

  it("uses stable question IDs after reorder and respects mixed quiz/survey modes", () => {
    const cards = describeSimpleStudioCards({
      timeline: [
        { id: "second", kind: "question", questionId: "b" },
        { id: "first", kind: "question", questionId: "a" },
      ],
      questions: [
        { ...question("Legacy survey"), time: NO_TIME_LIMIT },
        question("Explicit quiz", "quiz"),
      ],
      questionIds: ["a", "b"],
      scenes: {},
      gameMode: "survey",
    })
    expect(
      cards.map((card) => [
        card.kind,
        card.questionIndex,
        card.durationSeconds,
      ]),
    ).toEqual([
      ["quiz", 1, 20],
      ["survey", 0, null],
    ])
  })

  it("keeps 100 cards lightweight and reads missing legacy data without inventing question content", () => {
    const timeline: TimelineItem[] = Array.from({ length: 100 }, (_, i) => ({
      id: `card-${i}`,
      kind: "question",
      questionId: `q-${i}`,
    }))
    const cards = describeSimpleStudioCards({
      timeline,
      questionIds: [],
      questions: [],
      scenes: {},
      gameMode: "quiz",
    })
    expect(cards).toHaveLength(100)
    expect(
      cards.every((card) => card.questionIndex === null && card.title === ""),
    ).toBe(true)
    expect(new Set(cards.map((card) => card.id)).size).toBe(100)
  })
})

describe("Studio mode is a UI preference", () => {
  it.each([null, "", "simple", "true", "advanced-legacy"])(
    "starts in Simple for %s",
    (value) => {
      expect(advancedEditorPreference(value)).toBe(false)
    },
  )
  it("restores only an explicit Advanced preference", () => {
    expect(advancedEditorPreference("advanced")).toBe(true)
  })
})

describe("Simple scene duration contracts", () => {
  it.each([
    "opening",
    "closing",
    "media",
    "animation",
    "transition",
    "countdown",
    "leaderboard",
    "interimResults",
    "answerRecap",
  ] as const)("keeps %s duration controls within the native schema", (kind) => {
    const limits = simpleSceneDurationLimits(kind)
    const base = {
      id: "ea40b1bd-e56f-4680-8e8e-d33bdcd8f8ab",
      kind,
      title: "A complete scene",
      advance: "auto",
    }
    const parse = (seconds: number) =>
      sceneConfigSchema.safeParse({
        ...base,
        ...(kind === "countdown"
          ? { durationSeconds: seconds }
          : { durationMs: Math.round(seconds * 1000) }),
      }).success
    expect(parse(limits.min)).toBe(true)
    expect(parse(limits.max)).toBe(true)
    expect(parse(limits.max + limits.step)).toBe(false)
  })
})

describe("Simple numeric draft normalization", () => {
  it.each([
    [12.5, 13],
    [12.2, 12],
    [4.5, 5],
    [3600.5, 3600],
  ])("keeps question time %s an integer in bounds", (entered, expected) => {
    const committed = normalizeSimpleNumber(entered, {
      min: 5,
      max: 3600,
      step: 1,
    })
    expect(committed).toBe(expected)
    expect(Number.isInteger(committed)).toBe(true)
  })
  it("preserves valid half-second scene durations while normalizing off-step drafts", () => {
    const limits = simpleSceneDurationLimits("opening")
    expect(normalizeSimpleNumber(12.5, limits)).toBe(12.5)
    expect(normalizeSimpleNumber(12.2, limits)).toBe(12)
  })
})
