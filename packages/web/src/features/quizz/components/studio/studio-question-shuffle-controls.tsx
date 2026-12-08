import { useId } from "react"
import { useTranslation } from "react-i18next"
import { useFormContext } from "react-hook-form"
import { MoreHorizontal, Shuffle } from "lucide-react"
import toast from "react-hot-toast"
import { Button, Menu, MenuItem, Tooltip } from "@razzia/extensions/platform-ui"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useStudioEditor } from "./studio-editor-context"
import { planQuestionShuffle } from "./studio-question-shuffle"
import "./studio-question-shuffle.css"

export function StudioQuestionShuffleControls({
  compact = false,
  disabled: busy = false,
}: {
  compact?: boolean
  disabled?: boolean
}) {
  const { t, i18n } = useTranslation()
  const label = (key: string) => t(`extensions:studio.questionShuffle.${key}`)
  const { extrasStatus } = useQuizzEditor()
  const {
    formState: { isSubmitting },
  } = useFormContext()
  const {
    captureStudioSnapshot,
    shuffleQuestions,
    pendingDraft,
    draftConflict,
    pendingConversion,
  } = useStudioEditor()
  const plan = planQuestionShuffle(captureStudioSnapshot())
  const unavailable = Boolean(
    busy ||
    isSubmitting ||
    extrasStatus !== "ready" ||
    pendingDraft ||
    draftConflict ||
    pendingConversion,
  )
  const disabled = unavailable || plan.movableCount < 2
  const explanationId = useId()
  let reason = label("tooltip")

  if (unavailable) {
    reason = label("unavailable")
  } else if (plan.movableCount < 2) {
    reason = label("minimum")
  }

  const explanation =
    plan.protectedCount > 0 ? `${reason} ${label("protected")}` : reason

  const shuffle = () => {
    if (disabled) {
      return
    }

    const action = shuffleQuestions()

    if (!action) {
      return
    }

    toast(
      (notification) => (
        <div className="studio-question-shuffle-toast" dir={i18n.dir()}>
          <span>{label("success")}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              action.undo()
              toast.dismiss(notification.id)
            }}
          >
            {label("undo")}
          </Button>
        </div>
      ),
      { id: "studio-question-shuffle", duration: 6000 },
    )
  }

  return (
    <div
      className="studio-question-shuffle-controls"
      data-compact={compact}
      dir={i18n.dir()}
    >
      <span id={explanationId} className="sr-only">
        {explanation}
      </span>
      <Tooltip content={explanation}>
        <span
          className="studio-question-shuffle-trigger"
          tabIndex={disabled ? 0 : undefined}
          aria-label={disabled ? label("label") : undefined}
          aria-describedby={explanationId}
        >
          <Button
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-next-question-import-action studio-question-shuffle-button"
            data-testid="studio-question-shuffle-button"
            aria-label={label("label")}
            aria-describedby={explanationId}
            disabled={disabled}
            onClick={shuffle}
          >
            <Shuffle size={15} aria-hidden="true" />
            <span className="studio-question-shuffle-label">
              {label("label")}
            </span>
          </Button>
        </span>
      </Tooltip>
      {compact && (
        <Menu
          trigger={
            <Button
              variant="unstyled"
              classNameContent="contents"
              type="button"
              className="studio-next-question-import-action studio-question-shuffle-overflow"
              aria-label={label("moreActions")}
              data-testid="studio-question-more-actions"
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </Button>
          }
        >
          <MenuItem
            disabled={disabled}
            onSelect={shuffle}
            aria-describedby={explanationId}
            textValue={label("label")}
            dir={i18n.dir()}
            data-testid="studio-question-shuffle-menu-item"
          >
            <Shuffle size={15} aria-hidden="true" />
            {label("label")}
          </MenuItem>
        </Menu>
      )}
    </div>
  )
}
