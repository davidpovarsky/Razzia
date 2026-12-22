import type { Question } from "@razzia/common/types/game"
import { sceneConfigSchema } from "@razzia/extensions/core"
import { describe, expect, it } from "vitest"
import {
  buildStudioScenePreviewContext,
  holdsFinishedTransition,
} from "./studio-scene-preview-model"

const quizId = "00000000-0000-4000-8000-000000000001"
const pollId = "00000000-0000-4000-8000-000000000002"
const laterId = "00000000-0000-4000-8000-000000000003"
const sceneId = "00000000-0000-4000-8000-000000000004"
const question = (text: string, playMode: "quiz" | "survey"): Question => ({
  type: "single",
  question: text,
  playMode,
  answers: ["First choice", "Second choice"],
  solutions: playMode === "quiz" ? [1] : [],
  cooldown: 2,
  time: 20,
})

function fixture(
  kind: "interimResults" | "answerRecap",
): Parameters<typeof buildStudioScenePreviewContext>[0] {
  return {
    scene: sceneConfigSchema.parse({
      id: sceneId,
      kind,
      title: "Authored scene",
      ...(kind === "answerRecap"
        ? { startQuestionId: quizId, mode: "correctAnswer" }
        : {}),
    }),
    timeline: [
      { id: "quiz-card", kind: "question", questionId: quizId },
      { id: "between", kind: "transition", sceneId: "transition" },
      { id: "poll-card", kind: "question", questionId: pollId },
      { id: "current", kind, sceneId },
      { id: "later-card", kind: "question", questionId: laterId },
    ],
    selectedTimelineIndex: 3,
    questions: [
      question("Actual quiz question", "quiz"),
      question("Actual poll question", "survey"),
      question("Future question must not appear", "quiz"),
    ],
    questionIds: [quizId, pollId, laterId],
    extras: {
      perQuestion: {
        [quizId]: {
          answerVisuals: [
            {
              answerIndex: 1,
              display: "both",
              url: "/media/native-answer.png",
              alt: "Authored answer image",
            },
          ],
        },
      },
    },
    gameMode: "quiz",
    questionLabel: (number) => `Question ${number}`,
  }
}

describe("Shared native scene preview data", () => {
  it("uses the last preceding real question and its answers for interim results without invented responses", () => {
    const input = fixture("interimResults")
    const before = structuredClone({ ...input, questionLabel: undefined })
    const result = buildStudioScenePreviewContext(input)
    expect(result.scenePreviewData.interimResults).toEqual({
      sourceQuestionId: pollId,
      questionText: "Actual poll question",
      totalResponders: 0,
      options: [
        { answerIndex: 0, label: "First choice", count: 0, percentage: 0 },
        { answerIndex: 1, label: "Second choice", count: 0, percentage: 0 },
      ],
    })
    expect({ ...input, questionLabel: undefined }).toEqual(before)
  })

  it("shows authored recap questions and quiz answer media while preserving poll semantics", () => {
    const result = buildStudioScenePreviewContext(fixture("answerRecap"))
    const recap = result.scenePreviewData.answerRecap
    expect(recap?.items.map((item) => item.questionText)).toEqual([
      "Actual quiz question",
      "Actual poll question",
    ])
    expect(recap?.items[0].correctOptions[0]).toMatchObject({
      answerIndex: 1,
      label: "Second choice",
      imageUrl: "/media/native-answer.png",
      alt: "Authored answer image",
      isCorrect: true,
    })
    expect(recap?.items[1]).toMatchObject({
      playMode: "survey",
      badgeType: "noResponses",
      correctOptions: [],
      winningOptions: [],
      totalResponders: 0,
    })
    expect(recap?.completedQuestionsCount).toBe(0)
  })

  it("honors the authored recap start reference and excludes later questions", () => {
    const input = fixture("answerRecap")
    input.scene = sceneConfigSchema.parse({
      ...input.scene,
      startQuestionId: pollId,
    })
    const result = buildStudioScenePreviewContext(input)
    expect(result.recapQuestionRange.map((item) => item.questionId)).toEqual([
      pollId,
    ])
    expect(result.scenePreviewData.answerRecap?.totalQuestionsInRange).toBe(1)
  })

  it("keeps missing preceding data empty rather than substituting demo results", () => {
    const input = fixture("interimResults")
    input.selectedTimelineIndex = 0
    expect(
      buildStudioScenePreviewContext(input).scenePreviewData.interimResults,
    ).toBeUndefined()
    const recap = fixture("answerRecap")
    recap.selectedTimelineIndex = 0
    expect(
      buildStudioScenePreviewContext(recap).scenePreviewData.answerRecap?.items,
    ).toEqual([])
  })
})

it("holds a finished transition instead of freezing its entrance", () => {
  expect(holdsFinishedTransition("transition", 1000, 1000)).toBe(true)
  // A pause before the end still keeps the exact frame.
  expect(holdsFinishedTransition("transition", 400, 1000)).toBe(false)
  expect(holdsFinishedTransition("opening", 1000, 1000)).toBe(false)
})
