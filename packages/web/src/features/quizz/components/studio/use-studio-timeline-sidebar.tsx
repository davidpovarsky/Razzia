import { TimelineSceneCard } from "@razzia/extensions/editor"
import type { Question } from "@razzia/common/types/game"
import type { SceneConfig, TimelineItemKind } from "@razzia/extensions/core"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useStudioEditor } from "./studio-editor-context"
import AlertDialog from "@razzia/web/components/AlertDialog"
import Button from "@razzia/web/components/Button"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Plus } from "lucide-react"
import { useState, type ComponentType } from "react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

export interface SortableItemProps {
  id: string
  question: Question
  index: number
  isActive: boolean
  isInvalid: boolean
  canDelete: boolean
  onClick: () => void
  onDelete: () => void
  onDuplicate?: () => void
}

interface SortableSceneItemProps {
  id: string
  kind: string
  scene?: SceneConfig
  title?: string
  durationText: string
  isActive: boolean
  onClick: () => void
  onDelete: () => void
  onDuplicate: () => void
}

const SortableSceneItem = ({
  id,
  kind,
  scene,
  title,
  durationText,
  isActive,
  onClick,
  onDelete,
  onDuplicate,
}: SortableSceneItemProps) => {
  const { t } = useTranslation()
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onKeyDown={(event) => {
        if (
          event.target === event.currentTarget &&
          event.key === "Enter" &&
          !isDragging
        ) {
          event.preventDefault()
          onClick()
        } else {
          listeners?.onKeyDown(event)
        }
      }}
      className={clsx(isDragging && "shadow-lg")}
    >
      <TimelineSceneCard
        DeleteConfirmation={AlertDialog}
        t={(key, fallback) =>
          fallback === undefined ? t(key) : t(key, fallback)
        }
        kind={kind}
        scene={scene}
        title={title}
        durationText={durationText}
        isActive={isActive}
        onClick={onClick}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
      />
    </div>
  )
}

export function useStudioTimelineSidebar({
  isDragging,
  QuestionItem,
}: {
  isDragging: { current: boolean }
  QuestionItem: ComponentType<SortableItemProps>
}) {
  const { questions, questionIds } = useQuizzEditor()
  const {
    timeline,
    selectedTimelineId,
    selectTimelineItem,
    addTimelineCard,
    removeTimelineCard,
    duplicateTimelineCard,
    reorderTimelineCards,
    scenes,
  } = useStudioEditor()

  const {
    formState: { errors },
  } = useFormContext<QuizzFormValues>()
  const { t } = useTranslation()
  const [addOpen, setAddOpen] = useState(false)

  const timelineKinds: Array<{ value: TimelineItemKind; label: string }> = [
    { value: "quiz", label: t("Quiz question", { ns: "tadazzSite" }) },
    { value: "survey", label: t("Poll", { ns: "tadazzSite" }) },
    { value: "media", label: t("extensions:timeline.media", "Media") },
    {
      value: "animation",
      label: t("extensions:timeline.animation", "Animation"),
    },
    {
      value: "transition",
      label: t("extensions:timeline.transition", "Transition"),
    },
    { value: "opening", label: t("extensions:timeline.opening", "Opening") },
    { value: "closing", label: t("extensions:timeline.closing", "Closing") },
    {
      value: "countdown",
      label: t("extensions:timeline.countdown", "Countdown"),
    },
    {
      value: "leaderboard",
      label: t("extensions:timeline.leaderboard", "Leaderboard"),
    },
    {
      value: "interimResults",
      label: t("extensions:timeline.interimResults", "Interim Results"),
    },
    {
      value: "answerRecap",
      label: t("extensions:timeline.answerRecap", "Answer Recap"),
    },
  ]

  const basicKinds = timelineKinds.filter((item) =>
    ["quiz", "survey", "opening", "leaderboard", "closing"].includes(
      item.value,
    ),
  )
  const moreKinds = timelineKinds.filter((item) => !basicKinds.includes(item))
  const add = (kind: TimelineItemKind) => {
    addTimelineCard(kind)
    setAddOpen(false)
  }
  const items =
    timeline.length > 0
      ? timeline.map((item, index) => {
          if (item.kind === "question") {
            let qIndex = questionIds.findIndex((id) => id === item.questionId)

            if (qIndex < 0) {
              const questionOrdinal =
                timeline
                  .slice(0, index + 1)
                  .filter((tlItem) => tlItem.kind === "question").length - 1

              if (questionOrdinal >= 0 && questionOrdinal < questions.length) {
                qIndex = questionOrdinal
              }
            }

            if (qIndex < 0 || qIndex >= questions.length) {
              return null
            }

            const question = questions[qIndex]

            const questionOrdinal = timeline
              .slice(0, index + 1)
              .filter((tlItem) => tlItem.kind === "question").length

            return (
              <QuestionItem
                key={item.id}
                id={item.id}
                question={question}
                index={questionOrdinal - 1}
                isActive={selectedTimelineId === item.id}
                isInvalid={Boolean(errors.questions?.[qIndex])}
                canDelete={questions.length > 1}
                onClick={() => {
                  if (!isDragging.current) {
                    selectTimelineItem(item.id)
                  }
                }}
                onDelete={() => removeTimelineCard(index)}
                onDuplicate={() => duplicateTimelineCard(index)}
              />
            )
          }

          const scene = scenes[item.sceneId] as SceneConfig | undefined

          let durationText = `5 ${t("common:seconds")}`

          if (scene?.kind === "countdown") {
            durationText = `${scene.durationSeconds} ${t("common:seconds")}`
          } else if (scene?.durationMs) {
            durationText = `${Math.round(scene.durationMs / 1000)} ${t("common:seconds")}`
          }

          return (
            <SortableSceneItem
              key={item.id}
              id={item.id}
              kind={item.kind}
              scene={scene}
              title={scene?.title}
              durationText={durationText}
              isActive={selectedTimelineId === item.id}
              onClick={() => {
                if (!isDragging.current) {
                  selectTimelineItem(item.id)
                }
              }}
              onDelete={() => removeTimelineCard(index)}
              onDuplicate={() => duplicateTimelineCard(index)}
            />
          )
        })
      : null
  const addControls = (
    <div className="ux-add-screen flex flex-col gap-2 pb-2">
      <Button
        type="button"
        data-testid="studio-add-card-btn"
        aria-expanded={addOpen}
        onClick={() => setAddOpen(!addOpen)}
        className="ux-editor-primary w-full justify-center gap-2"
      >
        <Plus className="size-4" />
        {t("Add screen", { ns: "tadazzSite" })}
      </Button>
      {addOpen && (
        <div className="ux-screen-menu">
          {basicKinds.map((item) => (
            <Button
              key={item.value}
              type="button"
              className="ux-editor-menu-item"
              data-testid={`studio-add-kind-${item.value}`}
              onClick={() => add(item.value)}
            >
              {item.label}
            </Button>
          ))}
          {
            <details>
              <summary>{t("More screen types", { ns: "tadazzSite" })}</summary>
              {moreKinds.map((item) => (
                <Button
                  key={item.value}
                  type="button"
                  className="ux-editor-menu-item"
                  data-testid={`studio-add-kind-${item.value}`}
                  onClick={() => add(item.value)}
                >
                  {item.label}
                </Button>
              ))}
            </details>
          }
        </div>
      )}
    </div>
  )

  return {
    ids: timeline.length > 0 ? timeline.map((item) => item.id) : null,
    items,
    addControls,
    reorder(activeId: string | number, overId: string | number): boolean {
      if (timeline.length === 0) {
        return false
      }

      const from = timeline.findIndex((item) => item.id === activeId)
      const to = timeline.findIndex((item) => item.id === overId)

      if (from >= 0 && to >= 0) {
        reorderTimelineCards(from, to)
      }

      return true
    },
  }
}
