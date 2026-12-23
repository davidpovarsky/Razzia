// oxlint-disable typescript/no-unnecessary-condition -- Native legacy question and per-question maps may have missing indexed values.
import type { Question, QuizzMode } from "@razzia/common/types/game"
import type {
  AnyQuizExtras,
  SceneConfig,
  TimelineItem,
} from "@razzia/extensions/core"

/** The native editor's unsent scene data, shared by both real stage renderers. */
export function buildStudioScenePreviewContext({
  scene,
  timeline,
  selectedTimelineIndex,
  questions,
  questionIds,
  extras,
  gameMode,
  questionLabel,
}: {
  scene: SceneConfig
  timeline: readonly TimelineItem[]
  selectedTimelineIndex: number
  questions: readonly Question[]
  questionIds: readonly string[]
  extras: Pick<AnyQuizExtras, "perQuestion"> | null
  gameMode: QuizzMode
  questionLabel: (number: number) => string
}) {
  // Preceding questions for answerRecap
  const precedingQuestions: Array<{
    questionId: string
    questionNumber: number
    title: string
  }> = []

  {
    let qCounter = 0
    for (let i = 0; i < timeline.length; i += 1) {
      if (i >= selectedTimelineIndex && selectedTimelineIndex >= 0) {
        break
      }

      const item = timeline[i]

      if (item.kind === "question") {
        qCounter += 1
        const qIdx = questionIds.indexOf(item.questionId)
        const qObj = qIdx >= 0 ? questions[qIdx] : undefined
        precedingQuestions.push({
          questionId: item.questionId,
          questionNumber: qCounter,
          title: qObj?.question?.trim() || questionLabel(qCounter),
        })
      }
    }
  }

  const selectedStartQuestionIndex =
    scene.kind === "answerRecap"
      ? precedingQuestions.findIndex(
          (q) => q.questionId === scene.startQuestionId,
        )
      : -1
  const recapQuestionRange = (() => {
    if (scene.kind === "answerRecap") {
      if (selectedStartQuestionIndex >= 0) {
        return precedingQuestions.slice(selectedStartQuestionIndex)
      }

      return precedingQuestions
    }

    return []
  })()
  const previewRecapItems = recapQuestionRange.map((item) => {
    const question = questions[questionIds.indexOf(item.questionId)]
    const perQuestion = extras?.perQuestion[item.questionId]
    const playMode = question?.playMode ?? gameMode
    const correct =
      scene.kind === "answerRecap" &&
      scene.mode === "correctAnswer" &&
      playMode === "quiz"
    const correctOptions =
      correct && question?.type !== "estimation"
        ? (question?.solutions ?? []).map((index) => {
            const visual = perQuestion?.answerVisuals?.find(
              (answerVisual) =>
                answerVisual.answerIndex === index &&
                answerVisual.display !== "text",
            )

            return {
              answerIndex: index,
              label: question?.answers[index] ?? "",
              count: 0,
              percentage: 0,
              imageUrl: visual?.url,
              alt: visual?.alt,
              ...(visual?.imageTreatment
                ? { imageTreatment: visual.imageTreatment }
                : {}),
              isCorrect: true,
            }
          })
        : []

    return {
      questionId: item.questionId,
      questionNumber: item.questionNumber,
      questionText: item.title,
      questionType: question?.type,
      playMode,
      totalResponders: 0,
      badgeType: correct
        ? ("correctAnswer" as const)
        : ("noResponses" as const),
      winningOptions: correctOptions,
      correctOptions,
    }
  })
  const lastQuestionId = precedingQuestions.at(-1)?.questionId
  const lastQuestion = lastQuestionId
    ? questions[questionIds.indexOf(lastQuestionId)]
    : undefined
  const scenePreviewData = {
    ...(scene.kind === "answerRecap"
      ? {
          answerRecap: {
            title: scene.title,
            subtitle: scene.subtitle,
            totalQuestionsInRange: previewRecapItems.length,
            completedQuestionsCount: 0,
            mode: scene.mode,
            maxItemsPerPage: scene.maxItemsPerPage ?? 4,
            showCounts: scene.showCounts ?? true,
            showPercentages: scene.showPercentages ?? true,
            items: previewRecapItems,
          },
        }
      : {}),
    ...(scene.kind === "interimResults" && lastQuestion
      ? {
          interimResults: {
            sourceQuestionId: lastQuestionId ?? null,
            questionText: lastQuestion.question,
            totalResponders: 0,
            options: lastQuestion.answers.map((label, answerIndex) => ({
              answerIndex,
              label,
              count: 0,
              percentage: 0,
            })),
          },
        }
      : {}),
  }

  return { precedingQuestions, recapQuestionRange, scenePreviewData }
}

/**
 * A transition that ran to its end is held on screen, as in a live game, not
 * paused. Pausing it would freeze entrances that outlast a short slide: the
 * one-second Office rounds stopped before their subtitle text appeared.
 */
export function holdsFinishedTransition(
  kind: string,
  elapsedMs: number,
  durationMs: number,
) {
  return kind === "transition" && elapsedMs >= durationMs
}
