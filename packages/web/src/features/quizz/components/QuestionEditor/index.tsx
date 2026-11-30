import { StudioElementInspector } from "../studio/studio-element-inspector"
import { useStudioEditor } from "../studio/studio-editor-context"
import { EditorStageFitNotice } from "./extension-adornments"
import { lazy, Suspense, useEffect } from "react"
import { NO_TIME_LIMIT } from "@razzia/common/constants"
import ConfigNumberInput from "./QuestionEditorConfig/ConfigNumberInput"
import { EditorWorkspace } from "@razzia/extensions/presentation"
import { List, Pencil } from "lucide-react"
import { useTranslation } from "react-i18next"
import QuizzEditorSidebar from "../QuizzEditorSidebar"
import { StudioCardKindBar } from "../studio/header-controls"
import { useEditorEditingMode } from "../studio/editor-editing-mode"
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
  const { inspectorRequest } = useStudioEditor()
  const { setAdvanced } = useEditorEditingMode()
  useEffect(() => {
    setAdvanced(false)
    return () => setAdvanced(false)
  }, [currentQuestionId, setAdvanced])

  if (isRemoving || !hasCurrentQuestion) {
    return null
  }

  const AnswersEditor =
    QUESTION_REGISTRY[currentQuestion.type].AnswersEditor ??
    QuestionEditorAnswers

  return (
    <EditorWorkspace
      className="native-editor-workspace"
      ariaLabel={t("extensions:studio.tabs.questions", "Questions")}
      closeLabel={t("common:close", "Close")}
      panelRequest={inspectorRequest}
      panels={[
        {
          id: "timeline",
          label: t("extensions:studio.tabs.questions", "Questions"),
          icon: <List size={19} />,
          side: "left",
          dock: true,
          content: <QuizzEditorSidebar />,
        },
        {
          id: "edit",
          label: t("common:edit", "Edit"),
          icon: <Pencil size={19} />,
          side: "right",
          dock: true,
          content: (
            <StudioElementInspector>
              <div className="native-editor-fields">
                <StudioCardKindBar embedded />
                <EditorStageFitNotice question={currentQuestion} />
                <QuestionEditorTitle />
                <AnswersEditor key={currentQuestionId} />
                <div className="ux-question-timer">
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
                  key={currentQuestionId + "-media"}
                  className="ux-advanced-options"
                >
                  <summary>{t("Add media", { ns: "tadazzSite" })}</summary>
                  <QuestionEditorMedia />
                </details>
                <details
                  key={currentQuestionId + "-advanced"}
                  className="ux-advanced-options"
                  onToggle={(e) => setAdvanced(e.currentTarget.open)}
                >
                  <summary>
                    {t("Advanced options", { ns: "tadazzSite" })}
                  </summary>
                  <div className="ux-advanced-content">
                    <QuestionEditorNote />
                    <QuestionEditorConfig />
                  </div>
                </details>
              </div>
            </StudioElementInspector>
          ),
        },
      ]}
    >
      <Suspense fallback={null}>
        <QuestionLivePreview key={currentQuestionId} workspace />
      </Suspense>
    </EditorWorkspace>
  )
}

export default QuestionEditor
