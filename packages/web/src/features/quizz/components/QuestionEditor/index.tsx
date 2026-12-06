import { useStudioPreviewSource } from "../studio/studio-preview-source"
import { StudioElementInspector } from "../studio/studio-element-inspector"
import { EditorStageFitNotice } from "./extension-adornments"
import { lazy, Suspense } from "react"
import { NO_TIME_LIMIT } from "@razzia/common/constants"
import ConfigNumberInput from "./QuestionEditorConfig/ConfigNumberInput"
import CardAudioConfig from "./QuestionEditorConfig/CardAudioConfig"
import { StudioWorkspaceContent } from "../studio/studio-persistent-workspace"
import { ImagePlus, SlidersHorizontal } from "lucide-react"
import { useTranslation } from "react-i18next"
import { StudioCardKindBar } from "../studio/header-controls"
import QuestionEditorAnswers from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig"
import QuestionEditorMedia from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorMedia"
import QuestionEditorNote from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorNote"
import QuestionEditorTitle from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"

const QuestionLivePreview = lazy(async () => ({
  default: (await import("./QuestionLivePreview")).QuestionLivePreview,
}))

const QuestionEditor = () => {
  const {
    currentQuestion,
    currentQuestionId,
    isRemoving,
    hasCurrentQuestion,
    currentIndex,
    updateQuestion,
  } = useQuizzEditor()
  const { t } = useTranslation()
  const preview = useStudioPreviewSource()

  if (isRemoving || !hasCurrentQuestion) {
    return null
  }

  const AnswersEditor =
    QUESTION_REGISTRY[currentQuestion.type].AnswersEditor ??
    QuestionEditorAnswers

  return (
    <StudioWorkspaceContent
      inspector={
        <StudioElementInspector
          editableElements={
            preview.appearance?.document.editableElements ??
            (preview.source?.defaults?.showComposition &&
            preview.admission.status !== "ready"
              ? []
              : undefined)
          }
        >
          <div className="native-editor-fields" data-studio-help="question">
            <StudioCardKindBar embedded />
            <EditorStageFitNotice question={currentQuestion} />
            <div data-studio-edit-target="title">
              <QuestionEditorTitle />
            </div>
            <AnswersEditor key={currentQuestionId} />
            <div className="ux-question-timer" data-studio-edit-target="timer">
              <label className="flex items-center justify-between gap-2 text-sm font-semibold">
                {t("quizz:question.config.answerTime")}
                <input
                  type="checkbox"
                  checked={currentQuestion.time !== NO_TIME_LIMIT}
                  onChange={(e) =>
                    updateQuestion(currentIndex, {
                      time: e.target.checked ? 20 : NO_TIME_LIMIT,
                    })
                  }
                />
              </label>
              {currentQuestion.time !== NO_TIME_LIMIT && (
                <div className="flex items-center gap-2">
                  <ConfigNumberInput
                    key={currentQuestionId}
                    name="time"
                    label={t("quizz:question.config.answerTime")}
                    min={5}
                  />
                  <span className="text-xs">{t("common:seconds")}</span>
                </div>
              )}
            </div>
            <details
              key={`${currentQuestionId}-media`}
              data-studio-edit-target="media"
              className="ux-advanced-options"
            >
              <summary>
                <ImagePlus size={16} aria-hidden="true" />
                {t("Add media", { ns: "tadazzSite" })}
              </summary>
              <QuestionEditorMedia />
            </details>
            <CardAudioConfig kind="question" />
            <details
              key={`${currentQuestionId}-advanced`}
              className="ux-advanced-options"
            >
              <summary>
                <SlidersHorizontal size={16} aria-hidden="true" />
                {t("Advanced options", { ns: "tadazzSite" })}
              </summary>
              <div className="ux-advanced-content">
                <QuestionEditorNote />
                <QuestionEditorConfig />
              </div>
            </details>
          </div>
        </StudioElementInspector>
      }
    >
      <Suspense fallback={null}>
        <QuestionLivePreview key={currentQuestionId} workspace />
      </Suspense>
    </StudioWorkspaceContent>
  )
}

export default QuestionEditor
