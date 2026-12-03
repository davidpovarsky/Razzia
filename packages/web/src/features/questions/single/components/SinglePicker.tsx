import { ANSWERS_LABELS } from "@razzia/web/features/game/utils/answer-style"
import type { SolutionPickerProps } from "@razzia/web/features/questions/types"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { Check } from "lucide-react"
import { useTranslation } from "react-i18next"

const SingleSolutionPicker = ({
  index,
  isSelected,
  label,
}: SolutionPickerProps) => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation()

  const handleToggle = () => {
    const current = currentQuestion.solutions ?? []

    if (current.includes(index)) {
      const next = current.filter((s) => s !== index)

      updateQuestion(currentIndex, {
        solutions: next.length > 0 ? next : [index],
      })

      return
    }

    updateQuestion(currentIndex, { solutions: [...current, index] })
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={t("quizz:markCorrect", { label: ANSWERS_LABELS[index] })}
      aria-pressed={isSelected}
      className="studio-answer-correct-button"
    >
      <span className="studio-answer-checkmark" aria-hidden="true">
        {isSelected && <Check size={17} strokeWidth={3} />}
      </span>
      <span className="studio-answer-correct-label">{label}</span>
    </button>
  )
}

export default SingleSolutionPicker
