import { describe, expect, it } from "vitest"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  generateSimpleShowWorkbookTemplate,
  preflightShowImport,
  type QuizExtrasV2,
} from "@razzia/extensions/core"
import {
  canReplaceImportedQuestions,
  countImportedDuplicates,
  isQuestionWorkbookFile,
  mergeImportedQuestions,
  questionsFromPreflight,
} from "./studio-question-import"
import {
  createStudioHistory,
  moveStudioHistory,
  recordStudioEdit,
  type StudioSnapshot,
} from "./studio-snapshot"

function fixture(): StudioSnapshot & { extras: QuizExtrasV2 } {
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const values = {
    subject: "Keep this game",
    gameMode: "quiz" as const,
    questions: ids.map((_, index) => ({
      type: "single" as const,
      question: "Original " + index,
      answers: ["Yes", "No"],
      solutions: [0],
      cooldown: 2,
      time: 20,
    })),
  }
  const extras = createDefaultQuizExtrasV2(
    "existing-game",
    ids,
    computeCanonicalBaseDigest(values),
  )
  extras.perQuestion[ids[0]] = {
    answerVisuals: [
      {
        answerIndex: 0,
        display: "image",
        url: "/media/original.png",
        alt: "Original",
      },
    ],
  }
  return {
    values,
    extras,
    questionIds: ids,
    selectedTimelineId: extras.timeline[0].id,
    currentIndex: 0,
  }
}
const imported = () => {
  const result = preflightShowImport(
    generateSimpleShowWorkbookTemplate("en"),
    "test.xlsx",
  )
  expect(result.ok).toBe(true)
  const questions = questionsFromPreflight(result)
  expect(questions?.length).toBe(3)
  return questions!
}

describe("in-editor question import", () => {
  it.each([
    ["questions.xlsx", 10050, true],
    ["Tadazz_Simple_Example.xlsx", 10050, true],
    ["שאלות.XLSX", 10050, true],
    ["questions.xlsx", 5 * 1024 * 1024, true],
    ["questions.xlsx", 5 * 1024 * 1024 + 1, false],
    ["questions.xlsx.exe", 10050, false],
    ["questions.xls", 10050, false],
    ["questionsxlsx", 10050, false],
    ["questions.xlsx", 0, false],
    ["questions.xlsx", -1, false],
  ] as const)("admits %s (%s bytes) only when valid", (name, size, valid) => {
    expect(isQuestionWorkbookFile(name, size)).toBe(valid)
  })

  it("appends real Excel questions without overwriting the current game, and undo/redo restores it", () => {
    const before = fixture()
    const original = structuredClone(before)
    const questions = imported()
    const next = mergeImportedQuestions(before, questions, "append")!
    expect(next).not.toBeNull()
    expect(before).toEqual(original)
    expect(next.values.questions.slice(0, 2)).toEqual(before.values.questions)
    expect(next.values.questions.slice(2)).toEqual(
      questions.map((item) => item.question),
    )
    expect(next.questionIds.slice(0, 2)).toEqual(before.questionIds)
    expect(next.values.subject).toBe(before.values.subject)
    expect(next.extras).toMatchObject({
      quizId: before.extras.quizId,
      defaults: before.extras.defaults,
      audio: before.extras.audio,
      teams: before.extras.teams,
      perQuestion: before.extras.perQuestion,
    })
    const history = recordStudioEdit(createStudioHistory(), before, next)
    const undone = moveStudioHistory(history, next, "undo")!
    expect(undone.snapshot).toEqual(before)
    expect(
      moveStudioHistory(undone.history, undone.snapshot, "redo")?.snapshot,
    ).toEqual(next)
  })
  it("inserts after the selected question and keeps remaining identities", () => {
    const before = fixture()
    const next = mergeImportedQuestions(before, imported(), "after-selected")!
    expect(next.questionIds[0]).toBe(before.questionIds[0])
    expect(next.questionIds.at(-1)).toBe(before.questionIds[1])
    expect(next.selectedTimelineId).toBe(before.selectedTimelineId)
  })
  it("allows explicit replacement only when it does not break linked scenes", () => {
    const before = fixture()
    expect(canReplaceImportedQuestions(before.extras)).toBe(true)
    const next = mergeImportedQuestions(before, imported(), "replace")!
    expect(next.values.questions).toHaveLength(3)
    expect(next.questionIds.some((id) => before.questionIds.includes(id))).toBe(
      false,
    )
    const sceneId = crypto.randomUUID()
    before.extras.timeline.push({ id: sceneId, kind: "answerRecap", sceneId })
    before.extras.scenes[sceneId] = {
      id: sceneId,
      kind: "answerRecap",
      startQuestionId: before.questionIds[0],
      title: "Recap",
      mode: "mostSelected",
      maxItemsPerPage: 4,
      showCounts: true,
      showPercentages: true,
      durationMs: 8000,
      advance: "auto",
    }
    expect(mergeImportedQuestions(before, imported(), "replace")).toBeNull()
    const appended = mergeImportedQuestions(before, imported(), "append")!
    expect(appended.extras).toMatchObject({ scenes: before.extras.scenes })
    expect((appended.extras as QuizExtrasV2).timeline.at(-1)?.id).toBe(sceneId)
  })
  it("replaces only an untouched blank scaffold, not a question containing authored text", () => {
    const before = fixture()
    before.questionIds = before.questionIds.slice(0, 1)
    before.extras.questionIds = [...before.questionIds]
    before.extras.timeline = before.extras.timeline.slice(0, 1)
    before.extras.perQuestion = {}
    before.values.questions = [
      {
        type: "single",
        question: "",
        answers: ["", ""],
        solutions: [0],
        cooldown: 2,
        time: 20,
      },
    ]
    const next = mergeImportedQuestions(before, imported(), "append")!
    expect(next.values.questions).toHaveLength(3)
    before.values.questions[0].question = "My draft"
    expect(
      mergeImportedQuestions(before, imported(), "append")?.values.questions,
    ).toHaveLength(4)
  })
  it("counts normalized duplicates without removing them silently", () => {
    const before = fixture()
    const question = {
      ...before.values.questions[0],
      question: " ORIGINAL   0 ",
    }
    expect(
      countImportedDuplicates(before.values.questions, [
        { question },
        { question },
      ]),
    ).toBe(2)
  })
})
