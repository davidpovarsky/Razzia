import { QUESTION_LEAD_IN_SECONDS } from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import { quizzValidator } from "@razzia/common/validators/quizz"
import {
  isQuizExtrasV2,
  type PerQuestionItem,
  type ShowPreflightResult,
  type QuizExtrasV2,
  type TimelineItem,
} from "@razzia/extensions/core"
import { isStudioSnapshot, type StudioSnapshot } from "./studio-snapshot"

export interface ImportedQuestion {
  question: Question
  extras?: PerQuestionItem
}

export type QuestionInsertion = "append" | "after-selected" | "replace"

/** Shared file admission for the existing-game Excel import control. */
export function isQuestionWorkbookFile(name: string, size: number): boolean {
  return (
    name.toLowerCase().endsWith(".xlsx") &&
    Number.isSafeInteger(size) &&
    size > 0 &&
    size <= 5 * 1024 * 1024
  )
}

const lastQuestionIndex = (items: readonly TimelineItem[]) =>
  items.reduce(
    (last, item, index) => (item.kind === "question" ? index : last),
    -1,
  )

/** Only a new game with one untouched blank scaffold may replace it on an add. */
export function hasEmptyQuestionScaffold(
  snapshot: StudioSnapshot,
  quizzId: string | null,
) {
  if (
    quizzId !== null ||
    !isQuizExtrasV2(snapshot.extras) ||
    snapshot.questionIds.length !== 1 ||
    snapshot.extras.timeline.length !== 1 ||
    Object.keys(snapshot.extras.perQuestion).length ||
    !canReplaceImportedQuestions(snapshot.extras)
  ) {
    return false
  }

  const question = snapshot.values.questions.at(0)

  if (!question) {
    return false
  }

  return (
    question.type === "single" &&
    question.question === "" &&
    question.answers.length === 2 &&
    question.answers.every((answer) => answer === "") &&
    question.solutions?.length === 1 &&
    question.solutions[0] === 0 &&
    question.time === 20 &&
    question.cooldown === QUESTION_LEAD_IN_SECONDS &&
    !question.media &&
    // Mounted form controls register optional keys without authoring a value.
    Object.entries(question).every(
      ([key, value]) =>
        value === undefined ||
        [
          "type",
          "question",
          "answers",
          "solutions",
          "time",
          "cooldown",
        ].includes(key),
    )
  )
}

// Reuse the existing canonical parser and conversion, never import a second game.
// Reject complete shows rather than silently dropping authored scenes or settings.
export function questionsFromPreflight(
  result: ShowPreflightResult,
): ImportedQuestion[] | null {
  if (!result.ok || result.issues.some((issue) => issue.severity === "error")) {
    return null
  }

  const bundle = result.normalizedBundleDraft

  if (!bundle || !isQuizExtrasV2(bundle.extras)) {
    return null
  }

  const { extras } = bundle
  const parsed = quizzValidator.safeParse(bundle.quizz)

  if (
    !parsed.success ||
    extras.timeline.some((item) => item.kind !== "question") ||
    extras.questionIds.length !== parsed.data.questions.length ||
    extras.defaults.showComposition ||
    extras.defaults.showCompositionScopeAliases
  ) {
    return null
  }

  return parsed.data.questions.map((question, index) => ({
    question,
    extras: extras.perQuestion[extras.questionIds[index]],
  }))
}

// Replacement is deliberately unavailable when old questions are referenced
// by authored recaps, scheduled leaderboards or a pinned composition.
// Appending is safe in those shows and never removes the linked identities.
export function canReplaceImportedQuestions(extras: QuizExtrasV2) {
  return (
    !extras.defaults.showComposition &&
    !extras.defaults.showCompositionScopeAliases &&
    !extras.leaderboard?.afterQuestionIds?.length &&
    !Object.values(extras.scenes).some(
      (scene) =>
        (scene.kind === "answerRecap" && scene.startQuestionId) ||
        scene.kind === "media" ||
        scene.kind === "animation",
    ) &&
    !extras.timeline
      .slice(
        extras.timeline.findIndex((item) => item.kind === "question"),
        lastQuestionIndex(extras.timeline) + 1,
      )
      .some((item) => item.kind !== "question")
  )
}

/** One atomic, undoable Studio snapshot edit; no account or server data is changed. */
export function mergeImportedQuestions(
  snapshot: StudioSnapshot,
  questions: readonly ImportedQuestion[],
  {
    insertion: requestedInsertion,
    quizzId,
    makeId = () => crypto.randomUUID(),
  }: {
    insertion: QuestionInsertion
    quizzId: string | null
    makeId?: () => string
  },
): StudioSnapshot | null {
  if (
    !questions.length ||
    !isStudioSnapshot(snapshot) ||
    !isQuizExtrasV2(snapshot.extras)
  ) {
    return null
  }

  const insertion =
    requestedInsertion === "append" &&
    hasEmptyQuestionScaffold(snapshot, quizzId)
      ? "replace"
      : requestedInsertion

  if (
    insertion === "replace" &&
    !canReplaceImportedQuestions(snapshot.extras)
  ) {
    return null
  }

  const next = structuredClone(snapshot)

  if (!isQuizExtrasV2(next.extras)) {
    return null
  }

  const { extras } = next
  const used = new Set([
    ...next.questionIds,
    ...extras.timeline.map((item) => item.id),
    ...Object.keys(extras.scenes),
  ])
  const freshId = () => {
    const id = makeId()

    if (used.has(id)) {
      throw new Error("Duplicate import identity")
    }

    used.add(id)

    return id
  }
  const ids = questions.map(freshId)
  const cards: TimelineItem[] = ids.map((questionId) => ({
    id: freshId(),
    kind: "question",
    questionId,
  }))
  const oldTimeline = extras.timeline
  const lastQuestion = lastQuestionIndex(oldTimeline)
  const selected = oldTimeline.findIndex(
    (item) => item.id === next.selectedTimelineId,
  )
  // Default append follows the last existing question, before any closing,
  // final leaderboard or tribute; all existing non-question cards stay intact.

  if (
    insertion === "after-selected" &&
    (selected < 0 ||
      oldTimeline[selected].kind !== "question" ||
      oldTimeline[selected + 1]?.kind === "media")
  ) {
    return null
  }

  let appendAt = lastQuestion + 1

  while (oldTimeline[appendAt]?.kind === "media") {
    appendAt += 1
  }

  const at = insertion === "after-selected" ? selected + 1 : appendAt
  let timeline: TimelineItem[] = []

  if (insertion === "replace") {
    const first = oldTimeline.findIndex((item) => item.kind === "question")
    // Distribute the new cards across existing question slots so round
    // transitions and leaderboards retain their relative positions.
    let consumed = 0
    timeline = oldTimeline.flatMap((item, index) => {
      if (item.kind !== "question") {
        return [item]
      }

      if (index === lastQuestion) {
        return cards.slice(consumed)
      }

      const replacement = cards.at(consumed)
      consumed += 1

      return replacement ? [replacement] : []
    })

    if (first < 0) {
      return null
    }

    extras.perQuestion = {}
  } else {
    timeline = [...oldTimeline.slice(0, at), ...cards, ...oldTimeline.slice(at)]
  }

  const source = new Map(
    next.questionIds.map((id, index) => [id, next.values.questions[index]]),
  )
  questions.forEach((item, index) => {
    source.set(ids[index], structuredClone(item.question))

    if (item.extras) {
      extras.perQuestion[ids[index]] = structuredClone(item.extras)
    }
  })
  const ordered = timeline.flatMap((item) =>
    item.kind === "question" ? [item.questionId] : [],
  )
  next.values.questions = ordered.map((id) => {
    const question = source.get(id)

    if (!question) {
      throw new Error("Missing question identity")
    }

    return question
  })
  next.questionIds = ordered
  extras.questionIds = ordered
  extras.timeline = timeline

  if (insertion === "replace") {
    next.selectedTimelineId = cards[0].id
    next.currentIndex = 0
  } else {
    const selectedId = snapshot.questionIds[snapshot.currentIndex]
    next.currentIndex = Math.max(0, ordered.indexOf(selectedId))
  }

  return isStudioSnapshot(next) ? next : null
}

export function countImportedDuplicates(
  existing: readonly Question[],
  imported: readonly ImportedQuestion[],
) {
  const key = (text: string) =>
    text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase()
  const seen = new Set(
    existing.map((question) => key(question.question)).filter(Boolean),
  )
  let duplicates = 0
  for (const item of imported) {
    const value = key(item.question.question)

    if (seen.has(value)) {
      duplicates += 1
    }

    seen.add(value)
  }

  return duplicates
}
