import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { MAX_POINTS } from "@razzia/common/constants"
import { isMultiOptions } from "@razzia/common/questions/options"
import { advancedEditorPreference } from "./simple-studio-model"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { Settings2 } from "lucide-react"
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react"
import { useTranslation } from "react-i18next"

interface EditorEditingMode {
  advanced: boolean
  setAdvanced: (advanced: boolean) => void
}

// Keep older consumers outside Studio fully functional.
const EditorEditingModeContext = createContext<EditorEditingMode>({
  advanced: true,
  setAdvanced: () => undefined,
})

/** Presentation state only: switching modes never changes the saved game. */
export function EditorEditingModeProvider({ children }: PropsWithChildren) {
  const [advanced, setAdvancedState] = useState(() => {
    try {
      return advancedEditorPreference(
        window.localStorage.getItem("tadazz.studio.editor-mode:v5"),
      )
    } catch {
      return false
    }
  })
  const setAdvanced = useCallback((next: boolean) => {
    setAdvancedState(next)

    try {
      window.localStorage.setItem(
        "tadazz.studio.editor-mode:v5",
        next ? "advanced" : "simple",
      )
    } catch {
      // Optional view preference; the shared document is never changed.
    }
  }, [])
  const value = useMemo(
    () => ({ advanced, setAdvanced }),
    [advanced, setAdvanced],
  )

  return (
    <EditorEditingModeContext.Provider value={value}>
      {children}
    </EditorEditingModeContext.Provider>
  )
}

export function useEditorEditingMode() {
  return useContext(EditorEditingModeContext)
}

function hasConfiguredValue(value: unknown): boolean {
  if (value === undefined || value === null) {
    return false
  }

  if (typeof value === "object") {
    return Object.values(value).some(hasConfiguredValue)
  }

  return value !== ""
}

function useHasQuestionCustomSettings() {
  const { currentQuestion, currentQuestionId, extras } = useQuizzEditor()
  const perQuestion = currentQuestionId
    ? extras?.perQuestion[currentQuestionId]
    : undefined
  const defaults = QUESTION_REGISTRY[currentQuestion.type].defaultOptions
  const customScoring =
    isMultiOptions(currentQuestion.options) &&
    isMultiOptions(defaults) &&
    currentQuestion.options.scoringMode !== defaults.scoringMode

  return (
    (currentQuestion.maxPoints ?? MAX_POINTS) !== MAX_POINTS ||
    (currentQuestion.penalty ?? 0) > 0 ||
    customScoring ||
    Object.entries(perQuestion ?? {}).some(
      ([key, value]) => key !== "answerVisuals" && hasConfiguredValue(value),
    )
  )
}

export function QuestionCustomSettingsNotice() {
  const { t } = useTranslation()
  const hasCustomSettings = useHasQuestionCustomSettings()

  if (!hasCustomSettings) {
    return null
  }

  return (
    <div
      data-testid="editor-custom-settings-notice"
      className="border-primary/20 bg-primary/5 rounded-lg border px-3 py-2 text-xs"
    >
      <p className="text-foreground flex items-center gap-1.5 font-semibold">
        <Settings2 aria-hidden="true" className="size-3.5 shrink-0" />
        {t("extensions:studio.editing.customSettings")}
      </p>
    </div>
  )
}

/** Both editors remain available in the same navigation position for every card. */
export function EditorEditingModeControl() {
  const { advanced, setAdvanced } = useEditorEditingMode()
  const { t, i18n } = useTranslation()

  return (
    <div
      data-testid="editor-editing-mode"
      data-mode={advanced ? "advanced" : "simple"}
      className="studio-editor-mode-control"
      role="group"
      aria-label={t("extensions:studio.editing.modeLabel")}
      dir={i18n.dir()}
    >
      {(["simple", "advanced"] as const).map((mode) => (
        <TadazzButton
          variant="unstyled"
          classNameContent="contents"
          key={mode}
          type="button"
          data-testid={`studio-mode-${mode}`}
          aria-pressed={(mode === "advanced") === advanced}
          aria-controls="studio-content"
          onClick={() => setAdvanced(mode === "advanced")}
        >
          {t(`extensions:studio.editing.${mode}`)}
        </TadazzButton>
      ))}
    </div>
  )
}

export function QuestionEditingGuide() {
  const { advanced } = useEditorEditingMode()
  const { t } = useTranslation()

  return (
    <section
      data-testid="editor-question-guide"
      className="border-border/60 flex flex-col gap-2 rounded-lg border p-3"
    >
      <p className="text-muted-foreground text-xs leading-relaxed">
        {t(
          advanced
            ? "extensions:studio.editing.advancedHint"
            : "extensions:studio.editing.simpleHint",
        )}
      </p>
      {!advanced && <QuestionCustomSettingsNotice />}
    </section>
  )
}
