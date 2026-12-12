import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  resolveSequenceTheme,
} from "@qa/source/extensions/src/core"
import { shuffleStudioQuestions } from "@qa/source/packages/web/src/features/quizz/components/studio/studio-question-shuffle"

export const values = {
  subject: "QA synthetic toolbar fixture",
  gameMode: "quiz" as const,
  questions: [1, 2].map((n) => ({
    type: "single" as const,
    question: `QA synthetic question ${n}`,
    answers: ["QA answer A", "QA answer B"],
    solutions: [0],
    cooldown: 2,
    time: 20,
  })),
}

const ids = [1, 2].map(
  (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
)
const extras = createDefaultQuizExtrasV2(
  "qa-toolbar-memory-only",
  ids,
  computeCanonicalBaseDigest(values),
)
extras.timeline.forEach((item, index) => {
  item.id = `00000000-0000-4000-8000-${String(1001 + index).padStart(12, "0")}`
})
let current = {
  values,
  extras,
  questionIds: ids,
  selectedTimelineId: extras.timeline[0]?.id ?? null,
  currentIndex: 0,
}
let writes = 0,
  shuffles = 0

export const fixtureStatus = () => ({
  writes,
  shuffles,
  questionIds: [...current.questionIds],
  customerData: false,
})

export const useQuizzEditor = () => ({
  extrasStatus: "ready",
  quizzId: "qa-toolbar-memory-only",
  questions: current.values.questions,
})

export const useStudioEditor = () => ({
  captureStudioSnapshot: () => structuredClone(current),
  editStudioContent: () => {
    writes += 1
    throw new Error("Import writes denied in toolbar visual fixture")
  },
  shuffleQuestions: () => {
    const before = structuredClone(current),
      next = shuffleStudioQuestions(current, () => 0.1)

    if (!next) {
      return null
    }

    current = next as typeof current
    shuffles += 1

    return {
      undo: () => {
        current = before
      },
    }
  },
  pendingDraft: null,
  draftConflict: null,
  pendingConversion: null,
})

export const useActiveStudioTheme = () =>
  resolveSequenceTheme(
    current.extras.defaults,
    current.extras.timeline,
    current.currentIndex,
  )
