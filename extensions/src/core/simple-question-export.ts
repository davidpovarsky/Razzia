import { QUESTION_LEAD_IN_SECONDS } from "@razzia/common/constants"
import {
  authoredQuizCardSchema,
  authoredSurveyCardSchema,
  type AuthoredQuizCard,
  type AuthoredSurveyCard,
} from "./show-authoring-schema"

export type SimpleQuestionCard = AuthoredQuizCard | AuthoredSurveyCard

export type SimpleQuestionExportIssue =
  "media" | "settings" | "type" | "invalid"

/** The simple Questions worksheet must not silently discard authored content. */
export function getSimpleQuestionExportIssue(
  input: unknown,
): SimpleQuestionExportIssue | undefined {
  const parsed =
    typeof input === "object" &&
    input !== null &&
    "kind" in input &&
    input.kind === "quiz"
      ? authoredQuizCardSchema.safeParse(input)
      : authoredSurveyCardSchema.safeParse(input)

  if (!parsed.success) {
    return "invalid"
  }

  const card = parsed.data

  if (
    card.kind === "quiz" &&
    new Set(card.correctAnswers).size !== card.correctAnswers.length
  ) {
    return "invalid"
  }

  if (
    card.media ||
    card.interlude ||
    card.answers.some(
      (answer) =>
        answer.imageUrl ||
        answer.imageTreatment ||
        answer.alt ||
        answer.display !== "text",
    )
  ) {
    return "media"
  }

  const inferredType =
    card.kind === "quiz" && card.correctAnswers.length > 1 ? "multi" : "single"

  if (card.questionType !== inferredType) {
    return "type"
  }

  if (
    !Number.isSafeInteger(card.timeSeconds) ||
    (card.timeSeconds !== -1 && card.timeSeconds < 1) ||
    card.cooldownSeconds !== QUESTION_LEAD_IN_SECONDS ||
    card.maxPoints !== (card.kind === "quiz" ? 1000 : 0) ||
    card.penalty !== 0 ||
    card.options !== undefined ||
    [
      card.category,
      card.note,
      card.reveal,
      card.questionEntrance,
      card.background,
      card.audioCues,
      card.stageAnimations,
      card.themeOverrides,
      card.themeAssignment,
      card.questionDecoration,
      card.extraJson,
    ].some((value) => value !== undefined && value !== "")
  ) {
    return "settings"
  }

  const text = [card.question, ...card.answers.map((answer) => answer.text)]

  if (
    text.some(
      (value) =>
        value !== value.trim() ||
        Array.from(value).some((character) => {
          const code = character.charCodeAt(0)

          return code < 32 && code !== 9 && code !== 10 && code !== 13
        }) ||
        (/^[=+\-@\t\r]/u.test(value) && !/^[+-]?\d+(\.\d+)?$/u.test(value)),
    )
  ) {
    return "invalid"
  }

  return undefined
}

/** Only fields that the existing simple parser can represent exactly. */
export function simpleQuestionExportContent(card: SimpleQuestionCard) {
  return {
    kind: card.kind,
    questionType: card.questionType,
    question: card.question,
    answers: card.answers.map((answer) => answer.text),
    correctAnswers: card.kind === "quiz" ? card.correctAnswers : [],
    timeSeconds: card.timeSeconds,
    cooldownSeconds: card.cooldownSeconds,
    maxPoints: card.maxPoints,
    penalty: card.penalty,
  }
}
