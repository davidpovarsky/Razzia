import { useEditorEditingMode } from "../studio/editor-editing-mode"
import { useAnswerVisualEditor } from "./use-answer-visual-editor"
import { AnswerVisualControls } from "./AnswerVisualControls"
import { resolveQuestionPlayMode } from "@razzia/extensions/core"
import { MAX_ANSWERS, MIN_ANSWERS } from "@razzia/common/constants"
import FieldError from "@razzia/web/components/forms/FieldError"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzia/web/features/game/utils/constants"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Minus, Plus } from "lucide-react"
import { Controller, useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

const QuestionEditorAnswers = () => {
  const {
    currentQuestion,
    currentIndex,
    gameMode,
    updateQuestion,
    questionPath,
  } = useQuizzEditor()
  const { control } = useFormContext<QuizzFormValues>()
  const { t } = useTranslation()
  const { advanced } = useEditorEditingMode()

  const questionType = currentQuestion.type
  const { SolutionPicker } = QUESTION_REGISTRY[questionType]
  const { answers } = currentQuestion

  const {
    pickingAnswerIdx,
    setPickingAnswerIdx,
    getVisualForAnswer,
    handleSelectAnswerMedia,
    handleDisplayModeChange,
    handleRemoveAnswerImage,
    handleAltChange,
    trimAnswerVisuals,
  } = useAnswerVisualEditor()

  const addAnswer = () => {
    if (answers.length >= MAX_ANSWERS) {
      return
    }

    updateQuestion(currentIndex, { answers: [...answers, ""] })
  }

  const removeAnswer = () => {
    if (answers.length <= MIN_ANSWERS) {
      return
    }

    const next = answers.slice(0, -1)
    const maxIndex = next.length - 1
    const nextSolution = (currentQuestion.solutions ?? []).filter(
      (s) => s <= maxIndex,
    )

    updateQuestion(currentIndex, {
      answers: next,
      solutions:
        resolveQuestionPlayMode(currentQuestion, gameMode) === "survey"
          ? []
          : nextSolution.length > 0
            ? nextSolution
            : [0],
    })

    trimAnswerVisuals(maxIndex)
  }

  return (
    <div className="z-10 flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">
          {t("Answers", { ns: "tadazzSite" })}
        </h3>
        {resolveQuestionPlayMode(currentQuestion, gameMode) !== "survey" && (
          <p className="text-muted-foreground text-xs">
            {t(
              currentQuestion.type === "multi"
                ? "Select the correct answers."
                : "Select the correct answer.",
              { ns: "tadazzSite" },
            )}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {answers.map((_, i) => {
          const isSelected = currentQuestion.solutions?.includes(i) ?? false
          const visual = getVisualForAnswer(i)

          return (
            <Controller
              key={i}
              control={control}
              name={questionPath(`answers.${i}`)}
              render={({ field, fieldState }) => (
                <div className="flex flex-col gap-1">
                  <div
                    data-answer-display={visual?.display ?? "text"}
                    data-answer-index={i}
                    style={{ color: `var(--color-answer-${i + 1}-foreground)` }}
                    className={clsx(
                      "flex flex-col gap-2.5 rounded-2xl px-4 py-4",
                      ANSWERS_COLORS[i],
                      fieldState.invalid && "ring-2 ring-red-500",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-black/10 text-sm font-bold text-inherit md:size-8 md:text-base">
                        {ANSWERS_LABELS[i]}
                      </span>
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5">
                        <input
                          {...field}
                          dir="auto"
                          aria-label={t("extensions:visuals.optionLabel", {
                            index: i + 1,
                          })}
                          data-testid={`answer-text-${i}`}
                          style={{
                            color: `var(--color-answer-${i + 1}-foreground)`,
                          }}
                          aria-invalid={fieldState.invalid}
                          aria-describedby={
                            fieldState.invalid
                              ? `${field.name}-error`
                              : undefined
                          }
                          className="min-w-0 flex-1 bg-transparent font-semibold text-inherit outline-none placeholder:text-current placeholder:opacity-100"
                          placeholder={t("quizz:addAnswerPlaceholder")}
                        />
                        {resolveQuestionPlayMode(currentQuestion, gameMode) !==
                          "survey" &&
                          SolutionPicker && (
                            <SolutionPicker index={i} isSelected={isSelected} />
                          )}
                      </div>
                    </div>

                    {(advanced || Boolean(visual?.url)) && (
                      <AnswerVisualControls
                        i={i}
                        visual={visual}
                        handleDisplayModeChange={handleDisplayModeChange}
                        setPickingAnswerIdx={setPickingAnswerIdx}
                        handleRemoveAnswerImage={handleRemoveAnswerImage}
                        handleAltChange={handleAltChange}
                      />
                    )}
                  </div>
                  <FieldError
                    id={`${field.name}-error`}
                    errors={[fieldState.error]}
                    pill
                  />
                </div>
              )}
            />
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={addAnswer}
          disabled={answers.length >= MAX_ANSWERS}
          className="ux-editor-primary flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-40"
        >
          <Plus className="size-4" />
          {t("quizz:addAnswer")}
        </button>
        {answers.length > MIN_ANSWERS && (
          <button
            type="button"
            onClick={removeAnswer}
            className="border-accent flex items-center gap-1 rounded-full border px-3 py-2 text-xs"
          >
            <Minus className="size-4" />
            {t("Remove last answer", { ns: "tadazzSite" })}
          </button>
        )}
      </div>
      <MediaLibrary
        open={pickingAnswerIdx !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPickingAnswerIdx(null)
          }
        }}
        onSelect={handleSelectAnswerMedia}
        acceptType="image"
      />
    </div>
  )
}

export default QuestionEditorAnswers
