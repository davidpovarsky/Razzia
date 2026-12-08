import { MAX_ANSWERS, MIN_ANSWERS, SCORING_MODES } from "../../constants"
import type { QuestionRefinement } from "./index"
import { z } from "zod"

export const multiOptionsValidator = z.object({
  scoringMode: z.enum(SCORING_MODES),
})

export const refineChoiceQuestion: QuestionRefinement = (
  { answers, solutions },
  addIssue,
) => {
  if (answers.length < MIN_ANSWERS) {
    addIssue(["answers"], "errors:quizz.tooFewAnswers")
  }

  if (answers.length > MAX_ANSWERS) {
    addIssue(["answers"], "errors:quizz.tooManyAnswers")
  }

  const hasInvalidSolution = solutions?.some(
    (solution) => !Number.isInteger(solution) || solution < 0,
  )

  if (hasInvalidSolution) {
    addIssue(["solutions"], "errors:quizz.noSolution")
  }
}
