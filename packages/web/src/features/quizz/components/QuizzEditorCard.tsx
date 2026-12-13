import Tooltip from "@razzia/web/components/Tooltip"
import { getErrorMessages } from "@razzia/web/features/quizz/utils/errors"
import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { resolveQuestionPlayMode } from "@razzia/extensions/core"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { QuestionCardActions } from "./studio/QuestionCardActions"
import { MEDIA_TYPES, QUESTION_TYPES } from "@razzia/common/constants"
import type { Question, QuestionMedia } from "@razzia/common/types/game"
import clsx from "clsx"
import { CircleAlert, Music, Video } from "lucide-react"
import { useTranslation } from "react-i18next"
import { twMerge } from "tailwind-merge"
import type { ReactNode } from "react"

const SlideMedia = ({ media }: { media?: QuestionMedia }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        alt=""
        src={media.url}
        className="mx-auto max-h-14 w-auto rounded-md"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return <Video className="text-muted-foreground mx-auto size-10" />
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return <Music className="text-muted-foreground mx-auto size-10" />
  }

  return null
}

interface Props {
  question: Question
  preview?: ReactNode
  index: number
  isActive: boolean
  isInvalid: boolean
  issues?: unknown
  canDelete: boolean
  onClick: () => void
  onDelete: () => void
  onDuplicate?: () => void
}

const QuizzEditorCard = ({
  question,
  preview,
  index,
  isActive,
  isInvalid,
  issues,
  canDelete,
  onClick,
  onDelete,
  onDuplicate,
}: Props) => {
  const { t } = useTranslation()
  const { gameMode } = useQuizzEditor()
  const messages = isInvalid ? getErrorMessages(issues, t) : []

  return (
    <div
      data-testid={`editor-question-card-${index}`}
      data-editor-selected={isActive}
      data-editor-invalid={isInvalid}
      data-has-live-preview={Boolean(preview)}
      className={twMerge(
        clsx(
          "group border-accent bg-background relative flex h-36 cursor-pointer flex-col justify-between gap-1 rounded-lg border-2 px-6 py-2",
          preview && "studio-next-timeline-card",
          {
            "border-primary": isActive,
            "border-red-500": isInvalid,
          },
        ),
      )}
    >
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        type="button"
        data-testid="editor-question-select"
        aria-label={question.question || t("quizz:noQuestionYet")}
        aria-pressed={isActive}
        onClick={onClick}
        className="studio-next-card-hitarea absolute inset-0 z-2 h-full w-full cursor-pointer rounded-[inherit] border-0 bg-transparent p-0 text-inherit focus-visible:outline-2 focus-visible:outline-offset-[-3px]"
      >
        <span className="sr-only">
          {question.question || t("quizz:noQuestionYet")}
        </span>
      </TadazzButton>
      <div className="pointer-events-none absolute start-2 top-2 flex items-center gap-1">
        <span className="text-muted-foreground text-xs font-semibold">
          {index + 1}
        </span>

        {isInvalid && (
          <Tooltip side="right" content={messages.length ?
            <ul>{messages.map((message) => <li key={message}>{message}</li>)}</ul> :
            t("quizz:questionHasErrors")}>
            <span tabIndex={0} className="pointer-events-auto relative z-10" onClick={onClick}>
          <CircleAlert
            aria-label={t("quizz:questionHasErrors")}
            className="size-3.5 text-red-500"
          />
            </span>
          </Tooltip>
        )}
      </div>
      {preview ? (
        <>
          <div
            className="studio-next-timeline-preview"
            aria-hidden="true"
            inert
          >
            {preview}
          </div>
          <div className="studio-next-card-caption">
            <p dir="auto">{question.question || t("quizz:noQuestionYet")}</p>
            <span>
              {resolveQuestionPlayMode(question, gameMode) === "survey"
                ? t("Poll", { ns: "tadazzSite" })
                : t("Quiz question", { ns: "tadazzSite" })}
            </span>
          </div>
        </>
      ) : (
        <>
          <p className="text-foreground truncate px-3 text-center text-xs font-semibold">
            {question.question || t("quizz:noQuestionYet")}
          </p>

          <SlideMedia media={question.media} />

          {question.type === QUESTION_TYPES.ESTIMATION ? (
            <div className="border-accent flex h-4 items-center rounded-md border px-1.5">
              <div className="bg-accent relative h-1 w-full rounded-full">
                <div className="bg-correct absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1">
              {question.answers.map((_, i) => (
                <div
                  key={i}
                  className="border-accent flex h-4 flex-1 items-center rounded-md border px-0.5"
                >
                  {resolveQuestionPlayMode(question, gameMode) !== "survey" &&
                    question.solutions?.includes(i) && (
                      <div className="bg-correct ms-auto size-1.5 rounded-full" />
                    )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <QuestionCardActions
        canDelete={canDelete}
        isActive={isActive}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
      />
    </div>
  )
}

export default QuizzEditorCard
