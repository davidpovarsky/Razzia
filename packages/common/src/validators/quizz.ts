import {
  MAX_MEDIA_SIZE,
  MEDIA_TYPES,
  MEDIA_URL_PREFIX,
  QUESTION_LEAD_IN_SECONDS,
  QUESTION_TYPES,
  QUIZZ_MODES,
  SCORING_MODES,
} from "@razzia/common/constants"
import { QUESTION_REFINEMENTS } from "@razzia/common/validators/questions"
import { multiOptionsValidator } from "@razzia/common/validators/questions/choice"
import { estimationOptionsValidator } from "@razzia/common/validators/questions/estimation"
import { z } from "zod"

/** Bundled first-party show media has the same origin as uploaded /media files. */
function isBundledQuestionMedia(url: string): boolean {
  if (!url.startsWith("/tadazz-show/") || /[\\?#%]/u.test(url)) {
    return false
  }

  try {
    const path = decodeURIComponent(url)

    return (
      !/[\\?#]/u.test(path) &&
      !path.split("/").some((part) => part === "." || part === "..")
    )
  } catch {
    return false
  }
}

export const questionMediaValidator = z.object({
  type: z
    .enum([MEDIA_TYPES.IMAGE, MEDIA_TYPES.VIDEO, MEDIA_TYPES.AUDIO])
    .optional(),
  url: z
    .string("errors:quizz.invalidMediaUrl")
    .refine(
      (url) =>
        url.startsWith(MEDIA_URL_PREFIX) ||
        isBundledQuestionMedia(url) ||
        z.url().safeParse(url).success,
      "errors:quizz.invalidMediaUrl",
    ),
})

export const mediaUploadValidator = z.object({
  file: z
    .file("errors:media.missingFile")
    .max(MAX_MEDIA_SIZE, "errors:media.tooLarge"),
})

const questionSchema = z.object({
  type: z.enum(QUESTION_TYPES),
  playMode: z.enum(["quiz", "survey"]).optional(),
  question: z.string().min(1, "errors:quizz.questionEmpty"),
  category: z.string().optional(),
  note: z.string().optional(),
  media: questionMediaValidator.optional(),
  answers: z.array(z.string().min(1, "errors:quizz.answerEmpty")),
  solutions: z.array(z.number()).optional(),
  cooldown: z
    .number()
    .int()
    .min(QUESTION_LEAD_IN_SECONDS, "errors:quizz.cooldownTooShort")
    .max(15, "errors:quizz.cooldownTooLong"),
  time: z.number().int().min(-1),
  maxPoints: z
    .number()
    .int()
    .min(0, "errors:quizz.maxPointsNegative")
    .optional(),
  penalty: z.number().int().min(0, "errors:quizz.penaltyNegative").optional(),
  options: z
    .union([multiOptionsValidator, estimationOptionsValidator])
    .optional(),
})

const questionValidator = questionSchema.superRefine((question, ctx) => {
  QUESTION_REFINEMENTS[question.type](question, (path, message) =>
    ctx.addIssue({ code: "custom", path, message }),
  )
})

export const quizzValidator = z
  .object({
    gameMode: z.enum(QUIZZ_MODES),
    subject: z.string().min(1, "errors:quizz.subjectEmpty"),
    questions: z.array(questionValidator).min(1, "errors:quizz.noQuestions"),
  })
  .superRefine((quizz, ctx) => {
    quizz.questions.forEach((question, index) => {
      const effectiveMode =
        question.playMode ??
        (quizz.gameMode === QUIZZ_MODES.SURVEY ? "survey" : "quiz")

      if (effectiveMode !== "quiz") {
        return
      }

      if (question.solutions && question.solutions.length > 0) {
        return
      }

      ctx.addIssue({
        code: "custom",
        path: ["questions", index, "solutions"],
        message: "errors:quizz.noSolution",
      })
    })
  })

export type QuizzValidated = z.infer<typeof quizzValidator>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

/**
 * Upgrades quizz files written by older versions: quizzes without a `gameMode`,
 * questions without a `type`, a scalar `solutions`, or options without a
 * `scoringMode`.
 */
export const normalizeLegacyQuizz = (data: unknown): unknown => {
  if (!isRecord(data) || !Array.isArray(data.questions)) {
    return data
  }

  return {
    ...data,
    gameMode: data.gameMode ?? QUIZZ_MODES.QUIZ,
    questions: data.questions.map((question: unknown) => {
      if (!isRecord(question)) {
        return question
      }

      return {
        ...question,
        type: question.type ?? QUESTION_TYPES.SINGLE,
        solutions:
          question.solutions === undefined || Array.isArray(question.solutions)
            ? question.solutions
            : [question.solutions],
        ...(isRecord(question.options) &&
        question.type !== QUESTION_TYPES.ESTIMATION
          ? {
              options: {
                scoringMode: SCORING_MODES.BALANCED,
                ...question.options,
              },
            }
          : {}),
      }
    }),
  }
}
