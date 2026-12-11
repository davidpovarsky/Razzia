import { QUESTION_TYPES } from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import {
  isQuizExtrasV2,
  perQuestionItemSchema,
  resolveSequenceAppearance,
  timelineQuestionItemSchema,
} from "@razzia/extensions/core"
import { isStudioSnapshot, type StudioSnapshot } from "./studio-snapshot"

export interface QuestionShufflePlan {
  blocks: number[][]
  movableCount: number
  protectedCount: number
}

const QUESTION_FIELDS = new Set<keyof Question>([
  "type",
  "playMode",
  "question",
  "category",
  "note",
  "media",
  "answers",
  "solutions",
  "cooldown",
  "time",
  "maxPoints",
  "penalty",
  "options",
])
const QUESTION_KINDS = new Set<string>(Object.values(QUESTION_TYPES))

function knownQuestion(question: Question) {
  return (
    QUESTION_KINDS.has(question.type) &&
    Object.entries(question).every(
      ([key, value]) =>
        value === undefined || QUESTION_FIELDS.has(key as keyof Question),
    )
  )
}

/**
 * Every non-question screen is a fixed boundary. Without a persisted dependency
 * graph, an entire run adjoining media/animation (or containing an interlude or
 * unknown metadata) remains fixed: a later memory question may depend on it too.
 * Independent inline question/answer media travel with their stable question ID.
 */
export function planQuestionShuffle(
  snapshot: StudioSnapshot | null,
): QuestionShufflePlan {
  const plan: QuestionShufflePlan = {
    blocks: [],
    movableCount: 0,
    protectedCount: 0,
  }

  if (
    !snapshot ||
    !isStudioSnapshot(snapshot) ||
    !isQuizExtrasV2(snapshot.extras)
  ) {
    return plan
  }

  const { extras } = snapshot
  const { timeline } = extras
  const questionById = new Map(
    snapshot.questionIds.map((id, index) => [
      id,
      snapshot.values.questions[index],
    ]),
  )
  const extraById = new Map(Object.entries(extras.perQuestion))
  const checkpoints = new Set(extras.leaderboard?.afterQuestionIds ?? [])
  for (const scene of Object.values(extras.scenes)) {
    if (scene.kind === "answerRecap" && scene.startQuestionId) {
      checkpoints.add(scene.startQuestionId)
    }
  }
  const everyN =
    extras.leaderboard?.mode === "everyN"
      ? extras.leaderboard.everyN
      : undefined
  let questionNumber = 0

  for (let start = 0; start < timeline.length;) {
    if (timeline[start].kind !== "question") {
      start += 1

      continue
    }

    let end = start

    while (end < timeline.length && timeline[end].kind === "question") {
      end += 1
    }

    const indices = Array.from(
      { length: end - start },
      (_, index) => start + index,
    )
    const adjacent = [timeline[start - 1]?.kind, timeline[end]?.kind]
    const dependent =
      extras.defaults.showComposition !== undefined ||
      extras.defaults.showCompositionScopeAliases !== undefined ||
      adjacent.some((kind) => kind === "media" || kind === "animation") ||
      indices.some((index) => {
        const item = timeline[index]

        if (item.kind !== "question") {
          return true
        }

        const question = questionById.get(item.questionId)
        const extra = extraById.get(item.questionId)

        return (
          !question ||
          !knownQuestion(question) ||
          !timelineQuestionItemSchema.safeParse(item).success ||
          (extra !== undefined &&
            !perQuestionItemSchema.safeParse(extra).success) ||
          extra?.interlude !== undefined
        )
      })
    let block: number[] = []
    let appearance: ReturnType<typeof resolveSequenceAppearance> | undefined =
      undefined
    const flush = () => {
      if (block.length > 1) {
        plan.blocks.push(block)
        plan.movableCount += block.length
      }

      block = []
    }
    let previousCategory: string | undefined = undefined
    for (const index of indices) {
      const item = timeline[index]

      if (item.kind !== "question") {
        continue
      }

      questionNumber += 1
      const category = questionById.get(item.questionId)?.category ?? ""

      if (previousCategory !== undefined && category !== previousCategory) {
        flush()
      }

      previousCategory = category
      // Round pins change inheritance for following cards. Card pins and
      // scheduled checkpoints are deliberately fixed, never moved across.
      const pinned =
        item.themeAssignment?.round !== undefined ||
        item.themeAssignment?.card !== undefined ||
        checkpoints.has(item.questionId)

      if (item.themeAssignment?.round !== undefined) {
        appearance = undefined
      }

      if (dependent || pinned) {
        flush()
        plan.protectedCount += 1
      } else {
        appearance ??= resolveSequenceAppearance(
          extras.defaults,
          timeline,
          index,
        )

        if (
          appearance.composition ||
          appearance.selection?.id === "story-builder"
        ) {
          flush()
          plan.protectedCount += 1
        } else {
          block.push(index)
        }
      }

      if (everyN && questionNumber % everyN === 0) {
        flush()
      }
    }
    flush()
    start = end
  }

  return plan
}

// Uniform Fisher–Yates, conditioned on a changed order. Bounded retries avoid
// hanging if an injected/random source is broken; a failed draw commits nothing.
//
function changedOrder<T>(
  items: readonly T[],
  random: () => number,
): T[] | null {
  if (items.length === 2) {
    return [items[1], items[0]]
  }

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const shuffled = [...items]
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const value = random()

      if (!Number.isFinite(value) || value < 0 || value >= 1) {
        return null
      }

      const target = Math.floor(value * (index + 1))
      ;[shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]]
    }

    if (shuffled.some((item, index) => item !== items[index])) {
      return shuffled
    }
  }

  return null
}

// Reorder only the authoritative three arrays. All IDs and authored payloads
// are retained; callers commit once through the existing Studio mutation path.
//
export function shuffleStudioQuestions(
  snapshot: StudioSnapshot | null,
  random: () => number = Math.random,
): StudioSnapshot | null {
  const plan = planQuestionShuffle(snapshot)

  if (!snapshot || !isQuizExtrasV2(snapshot.extras) || !plan.blocks.length) {
    return null
  }

  const timeline = [...snapshot.extras.timeline]
  for (const indices of plan.blocks) {
    const shuffled = changedOrder(
      indices.map((index) => timeline[index]),
      random,
    )

    if (!shuffled) {
      return null
    }

    indices.forEach((index, offset) => {
      timeline[index] = shuffled[offset]
    })
  }
  const questionById = new Map(
    snapshot.questionIds.map((id, index) => [
      id,
      snapshot.values.questions[index],
    ]),
  )
  const questionIds = timeline.flatMap((item) =>
    item.kind === "question" ? [item.questionId] : [],
  )
  const currentId =
    snapshot.currentIndex < 0
      ? undefined
      : snapshot.questionIds.at(snapshot.currentIndex)
  const questions = questionIds.flatMap((questionId) => {
    const question = questionById.get(questionId)

    return question ? [question] : []
  })

  if (questions.length !== questionIds.length) {
    return null
  }

  const next: StudioSnapshot = {
    ...snapshot,
    values: {
      ...snapshot.values,
      questions,
    },
    questionIds,
    extras: { ...snapshot.extras, questionIds, timeline },
    currentIndex:
      currentId === undefined
        ? snapshot.currentIndex
        : questionIds.indexOf(currentId),
  }

  return isStudioSnapshot(next) ? next : null
}
