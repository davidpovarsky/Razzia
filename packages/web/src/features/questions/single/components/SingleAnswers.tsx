import { useOptionalShowTheme } from "@razzia/extensions/presentation/show-themes/context"
import { useStageFit } from "@razzia/extensions/presentation/stage-fit"
import { RAZZIA_THEME_ID } from "@razzia/extensions/core"
import AnswerButton from "@razzia/web/features/game/components/AnswerButton"
import PhotoCardGrid from "@razzia/web/features/game/components/PhotoCardGrid"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzia/web/features/game/utils/answer-style"
import type { AnswerComponentProps } from "@razzia/web/features/questions/types"
import clsx from "clsx"

const SingleAnswers = ({
  answers,
  onSubmit,
  readOnly,
  fill,
  visuals,
  stageAnimations,
  animationEpochKey,
}: AnswerComponentProps) => {
  const theme = useOptionalShowTheme()
  const { isUltraCompact } = useStageFit()
  const handleSubmit = (key: number) => onSubmit([key])

  const hasVisuals = Boolean(
    visuals && visuals.length > 0 && visuals.some((v) => Boolean(v.url)),
  )

  if (hasVisuals && theme?.definition.id !== RAZZIA_THEME_ID) {
    return (
      <div
        data-studio-element="answers"
        className={clsx(
          "flex w-full flex-1 flex-col justify-center overflow-hidden",
          isUltraCompact ? "min-h-max shrink-0" : "min-h-0",
        )}
      >
        <PhotoCardGrid
          answers={answers}
          visuals={visuals}
          onSubmit={handleSubmit}
          readOnly={readOnly}
          stageAnimations={stageAnimations}
          animationEpochKey={animationEpochKey}
        />
      </div>
    )
  }

  return (
    <div
      data-studio-element="answers"
      className={clsx(
        "mx-auto mb-2 grid w-full max-w-7xl gap-1.5 px-2 text-base font-bold text-white sm:mb-4 sm:gap-2 sm:text-lg md:text-xl",
        fill ? "flex-1 auto-rows-fr grid-cols-1 sm:grid-cols-2" : "grid-cols-2",
      )}
    >
      {answers.map((answer, key) => (
        <AnswerButton
          key={`${animationEpochKey ?? "static"}-${key}`}
          visual={visuals?.find((item) => item.answerIndex === key)}
          answerIndex={key}
          cardEntrance={stageAnimations?.answerEntrance}
          badgeEntrance={stageAnimations?.answerBadgeEntrance}
          animationEpochKey={animationEpochKey}
          className={clsx(
            ANSWERS_COLORS[key],
            answers.length === 5 &&
              key === 4 &&
              (fill ? "sm:col-span-2" : "col-span-2"),
          )}
          label={ANSWERS_LABELS[key]}
          onClick={() => handleSubmit(key)}
          disabled={readOnly}
          large={fill}
        >
          {answer}
        </AnswerButton>
      ))}
    </div>
  )
}

export default SingleAnswers
