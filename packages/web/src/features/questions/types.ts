import type { QuestionOptions } from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import type {
  AnswerVisual,
  ResolvedCardStageAnimations,
} from "@razzia/extensions/core"

export interface AnswerComponentProps {
  answers: string[]
  options?: QuestionOptions
  onSubmit: (_answerKeys: number[]) => void
  readOnly?: boolean
  fill?: boolean
  visuals?: AnswerVisual[]
  stageAnimations?: ResolvedCardStageAnimations
  animationEpochKey?: string
}

export interface SolutionPickerProps {
  index: number
  isSelected: boolean
  label: string
}

export interface PreparedComponentProps {
  totalAnswers: number
}

export interface ResponsesComponentProps {
  data: ManagerStatusDataMap["SHOW_RESPONSES"]
}
