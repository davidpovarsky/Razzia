import { QUESTION_TYPES } from "../../constants"
import type { Question, QuestionType } from "../../types/game/index"
import { refineChoiceQuestion } from "./choice"
import { refineEstimationQuestion } from "./estimation"

export type AddIssue = (_path: Array<string | number>, _message: string) => void

export type QuestionRefinement = (
  _question: Question,
  _addIssue: AddIssue,
) => void

export const QUESTION_REFINEMENTS: Record<QuestionType, QuestionRefinement> = {
  [QUESTION_TYPES.SINGLE]: refineChoiceQuestion,
  [QUESTION_TYPES.MULTI]: refineChoiceQuestion,
  [QUESTION_TYPES.ESTIMATION]: refineEstimationQuestion,
}
