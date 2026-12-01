import { NO_TIME_LIMIT } from "@razzia/common/constants"
import type { Question, QuizzMode } from "@razzia/common/types/game"
import {
  resolveQuestionPlayMode,
  type SceneConfig,
  type TimelineItem,
  type TimelineItemKind,
} from "@razzia/extensions/core"

export interface SimpleStudioCard {
  id: string
  kind: TimelineItemKind
  index: number
  title: string
  questionIndex: number | null
  answerCount: number | null
  durationSeconds: number | null
}

/** A read-only projection of the shared document, including legacy question IDs. */
export function describeSimpleStudioCards({
  timeline,
  questions,
  questionIds,
  scenes,
  gameMode,
}: {
  timeline: readonly TimelineItem[]
  questions: readonly Question[]
  questionIds: readonly string[]
  scenes: Readonly<Partial<Record<string, SceneConfig>>>
  gameMode: QuizzMode
}): SimpleStudioCard[] {
  let ordinal = -1

  return timeline.map((item, index) => {
    if (item.kind === "question") {
      ordinal += 1
      const identityIndex = questionIds.indexOf(item.questionId)
      const questionIndex = identityIndex >= 0 ? identityIndex : ordinal
      const question = questions.at(questionIndex)

      return {
        id: item.id,
        index,
        kind: question ? resolveQuestionPlayMode(question, gameMode) : "quiz",
        title: question?.question ?? "",
        questionIndex: question ? questionIndex : null,
        answerCount: question?.answers.length ?? 0,
        durationSeconds:
          question && question.time !== NO_TIME_LIMIT ? question.time : null,
      }
    }

    const scene = scenes[item.sceneId]
    let durationSeconds: number | null = null

    if (scene) {
      durationSeconds =
        scene.kind === "countdown"
          ? scene.durationSeconds
          : scene.durationMs / 1000
    }

    return {
      id: item.id,
      index,
      kind: item.kind,
      title: scene?.title ?? "",
      questionIndex: null,
      answerCount: null,
      durationSeconds,
    }
  })
}

/** Unrecognized or older preferences always open the content-first editor. */
export function advancedEditorPreference(value: string | null): boolean {
  return value === "advanced"
}

/** Native scene validation limits, in the units displayed by the form. */
export function simpleSceneDurationLimits(kind: SceneConfig["kind"]) {
  if (kind === "countdown") {
    return { min: 3, max: 120, step: 1 }
  }

  let max = 60

  if (["opening", "closing", "media"].includes(kind)) {
    max = 300
  } else if (kind === "answerRecap") {
    max = 120
  }

  return { min: 0.5, max, step: 0.5 }
}

/** Match committed numeric values and their visible drafts to the input step. */
export function normalizeSimpleNumber(
  value: number,
  { min, max, step }: { min: number; max: number; step: number },
): number {
  const bounded = Math.max(min, Math.min(max, value))

  return Math.max(
    min,
    Math.min(max, min + Math.round((bounded - min) / step) * step),
  )
}
