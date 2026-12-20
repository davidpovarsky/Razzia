import { useAnswerVisualEditor } from "./use-answer-visual-editor"
import { AnswerVisualControls } from "./AnswerVisualControls"
import { resolveQuestionPlayMode } from "@razzia/extensions/core"
import { MAX_ANSWERS, MIN_ANSWERS } from "@razzia/common/constants"
import FieldError from "@razzia/web/components/forms/FieldError"
import { ANSWERS_LABELS } from "@razzia/web/features/game/utils/constants"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Plus, X } from "lucide-react"
import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ComponentProps,
} from "react"
import { useStudioEditor } from "../studio/studio-editor-context"
import { removeStudioAnswer } from "../studio/studio-element-model"
import { Controller, useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

function GrowingAnswer({
  ref: fieldRef,
  onInput,
  ...props
}: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const attach = useCallback(
    (node: HTMLTextAreaElement | null) => {
      ref.current = node

      if (typeof fieldRef === "function") {
        fieldRef(node)
      } else if (fieldRef) {
        fieldRef.current = node
      }
    },
    [fieldRef],
  )
  const fit = useCallback(() => {
    const node = ref.current

    if (!node?.clientWidth) {
      return
    }

    // Measure the wrapped text independently of the previously assigned height.
    node.style.height = "0px"
    const border = node.offsetHeight - node.clientHeight
    node.style.height = `${Math.max(44, node.scrollHeight + border)}px`
  }, [])
  useLayoutEffect(() => {
    fit()
  }, [props.value, fit])
  useLayoutEffect(() => {
    const node = ref.current

    if (!node) {
      return
    }

    let width = -1
    let frame = 0
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width

      if (next === width) {
        return
      }

      width = next
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(node)

    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [fit])

  return (
    <textarea
      {...props}
      ref={attach}
      rows={1}
      onInput={(event) => {
        fit()
        onInput?.(event)
      }}
    />
  )
}

const QuestionEditorAnswers = () => {
  const {
    currentQuestion,
    currentIndex,
    gameMode,
    updateQuestion,
    questionPath,
  } = useQuizzEditor()
  const { control } = useFormContext<QuizzFormValues>()
  const { t, i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  const { editStudioContent, selectedElement, selectElement } =
    useStudioEditor()
  const isSurvey =
    resolveQuestionPlayMode(currentQuestion, gameMode) === "survey"

  const questionType = currentQuestion.type
  const { SolutionPicker } = QUESTION_REGISTRY[questionType]
  const { answers } = currentQuestion
  const deleteTitle = he ? "מחיקת תשובה" : "Delete answer"
  const minAnswerTitle = he
    ? `נדרשות לפחות ${MIN_ANSWERS} תשובות`
    : `At least ${MIN_ANSWERS} answers are required`

  const {
    pickingAnswerIdx,
    openAnswerMedia,
    closeAnswerMedia,
    getVisualForAnswer,
    handleSelectAnswerMedia,
    handleDisplayModeChange,
    handleRemoveAnswerImage,
    handleAltChange,
    remapPendingAnswerVisuals,
  } = useAnswerVisualEditor()

  const addAnswer = () => {
    if (answers.length >= MAX_ANSWERS) {
      return
    }

    updateQuestion(currentIndex, { answers: [...answers, ""] })
  }

  const removeAnswer = (index: number) => {
    const result = { removed: false }
    editStudioContent((draft) => {
      result.removed = removeStudioAnswer(draft, index)
    })

    if (!result.removed) {
      return
    }

    remapPendingAnswerVisuals(index)
    const match = /^(answer|answer-badge):(\d+)$/u.exec(selectedElement ?? "")

    if (match) {
      const selectedIndex = Number(match[2])

      if (selectedIndex === index) {
        selectElement(null)
      } else if (selectedIndex > index) {
        selectElement(`${match[1]}:${selectedIndex - 1}`)
      }
    }
  }

  return (
    <div className="z-10 flex flex-col gap-3" data-studio-edit-target="answers">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">
          {t("Answers", { ns: "tadazzSite" })}
        </h3>
        {isSurvey && (
          <span className="studio-answer-poll-note">
            {he ? "סקר — ללא תשובה נכונה" : "Poll — no correct answer"}
          </span>
        )}
      </div>
      <div className="studio-answer-list grid grid-cols-1 gap-3 sm:grid-cols-2">
        {answers.map((_, i) => {
          const isSelected =
            !isSurvey && (currentQuestion.solutions?.includes(i) ?? false)
          const visual = getVisualForAnswer(i)
          const optionLabel = t("extensions:visuals.optionLabel", {
            index: i + 1,
          })
          const captionLabel = t("extensions:visuals.caption")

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
                    data-studio-edit-target={`answer:${i}`}
                    data-correct={isSelected}
                    data-stage-selected={
                      selectedElement === `answer:${i}` ||
                      selectedElement === `answer-badge:${i}`
                    }
                    className={clsx(
                      "studio-answer-card flex flex-col gap-2.5",
                      fieldState.invalid && "ring-2 ring-red-500",
                    )}
                  >
                    <div className="studio-answer-heading">
                      <span className="studio-answer-number">
                        {ANSWERS_LABELS[i]}
                      </span>
                      {!isSurvey && SolutionPicker && (
                        <div className="studio-answer-correct">
                          <SolutionPicker
                            index={i}
                            isSelected={isSelected}
                            label={he ? "תשובה נכונה" : "Correct answer"}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        className="studio-answer-delete"
                        data-testid={`answer-delete-${i}`}
                        aria-label={
                          he ? `מחיקת תשובה ${i + 1}` : `Delete answer ${i + 1}`
                        }
                        title={
                          answers.length <= MIN_ANSWERS
                            ? minAnswerTitle
                            : deleteTitle
                        }
                        disabled={answers.length <= MIN_ANSWERS}
                        onClick={() => removeAnswer(i)}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                    {visual?.display === "both" && (
                      <label
                        htmlFor={field.name}
                        className="text-xs font-semibold"
                      >
                        {captionLabel}
                      </label>
                    )}
                    <GrowingAnswer
                      id={field.name}
                      {...field}
                      dir="auto"
                      aria-label={
                        visual?.display === "both"
                          ? [captionLabel, optionLabel].join(" ")
                          : optionLabel
                      }
                      data-testid={`answer-text-${i}`}
                      aria-invalid={fieldState.invalid}
                      aria-describedby={
                        fieldState.invalid ? `${field.name}-error` : undefined
                      }
                      className="studio-answer-input"
                      placeholder={t("quizz:addAnswerPlaceholder")}
                    />

                    <AnswerVisualControls
                      i={i}
                      visual={visual}
                      fallbackAlt={answers[i]?.trim() || optionLabel}
                      handleDisplayModeChange={handleDisplayModeChange}
                      openAnswerMedia={openAnswerMedia}
                      handleRemoveAnswerImage={handleRemoveAnswerImage}
                      handleAltChange={handleAltChange}
                    />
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
      </div>
      {!isSurvey && !currentQuestion.solutions?.length && (
        <p role="status" className="text-sm font-semibold text-red-700">
          {t("errors:quizz.noSolution")}
        </p>
      )}
      <MediaLibrary
        open={pickingAnswerIdx !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            closeAnswerMedia()
          }
        }}
        onSelect={handleSelectAnswerMedia}
        acceptType="image"
      />
    </div>
  )
}

export default QuestionEditorAnswers
