import {
  getTimelineKindOptions,
  TimelineSceneCard,
} from "@razzia/extensions/editor"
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
import { Check, Plus } from "lucide-react"
import { Select as RadixSelect } from "radix-ui"
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@razzia/web/components/Select"
import { useStudioNextUi } from "./studio-next-ui"
import { StudioQuestionImportControls } from "./studio-question-import-controls"
import {
  useStudioPreviewSource,
  useStudioCatalogueSource,
} from "./studio-preview-source"
import { StudioThemeThumbnail } from "./studio-theme-thumbnail"
import { useEffect, useState, type ComponentType, type ReactNode } from "react"

function DeferredOptionThumbnail({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 120)

    return () => window.clearTimeout(timer)
  }, [])

  return ready ? children : null
}
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

export interface SortableItemProps {
  id: string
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

interface SortableSceneItemProps {
  id: string
  kind: string
  scene?: SceneConfig
  preview?: ReactNode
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
  preview,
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
        // Nested native controls own Enter/Space; only the sortable wrapper
        // may start keyboard dragging or select the card from its own focus.
        if (event.target !== event.currentTarget) {
          return
        }

        if (event.key === "Enter" && !isDragging) {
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
        preview={preview}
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
  const { addKind, setAddKind, setCatalogueOpen } = useStudioNextUi()
  const previewSource = useStudioPreviewSource()
  const catalogueSource = useStudioCatalogueSource()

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

  const selectedAddLabel =
    timelineKinds.find((item) => item.value === addKind)?.label ??
    timelineKinds[0].label
  const kindIcons = getTimelineKindOptions(t)
  const thumbnail = (index: number, kind: TimelineItemKind, title?: string) =>
    previewSource.keys[index] ? (
      <StudioThemeThumbnail
        source={previewSource.source}
        authoredKey={previewSource.keys[index]}
        kind={kind}
        locale={previewSource.locale}
        timeline={previewSource.timeline}
        themeRegistry={previewSource.themeRegistry}
        appearance={previewSource.appearance}
        appearances={previewSource.appearances}
        packageContext={previewSource.packageContext}
        admission={previewSource.admission}
        title={title}
      />
    ) : undefined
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
                preview={thumbnail(
                  index,
                  question.playMode === "survey" ? "survey" : "quiz",
                  question.question,
                )}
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
              preview={thumbnail(index, item.kind, scene?.title)}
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
    <div
      className="ux-add-screen studio-next-add-screen"
      data-testid="studio-add-controls"
      data-studio-help="add"
    >
      <div
        className="studio-next-add-group"
        role="group"
        aria-label={t("Add screen", { ns: "tadazzSite" })}
      >
        <Select
          value={addKind}
          onValueChange={(kind) => {
            if (kind === "browse-catalogue") {
              setCatalogueOpen(true)
            } else {
              setAddKind(kind as TimelineItemKind)
            }
          }}
        >
          <SelectTrigger
            data-testid="studio-add-kind-select"
            className="studio-next-add-select"
            aria-label={t("Screen type", { ns: "tadazzSite" })}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            className="studio-next-select-menu"
            collisionPadding={12}
          >
            {timelineKinds.map((item) => {
              const Icon = kindIcons.find(
                (option) => option.value === item.value,
              )?.icon

              return (
                <RadixSelect.Item
                  key={item.value}
                  value={item.value}
                  textValue={item.label}
                  data-testid={`studio-add-kind-${item.value}`}
                  className="studio-next-add-option"
                >
                  <div
                    className="studio-next-add-option-preview"
                    aria-hidden="true"
                    inert
                  >
                    <DeferredOptionThumbnail>
                      <StudioThemeThumbnail
                        source={catalogueSource.source}
                        authoredKey={
                          catalogueSource.source.cards.find(
                            (card) => card.kind === item.value,
                          )?.key ?? ""
                        }
                        kind={item.value}
                        locale={catalogueSource.locale}
                        themeRegistry={catalogueSource.themeRegistry}
                        appearance={catalogueSource.appearance}
                        appearances={catalogueSource.appearances}
                        packageContext={catalogueSource.packageContext}
                        admission={catalogueSource.admission}
                        title={item.label}
                      />
                    </DeferredOptionThumbnail>
                  </div>
                  <span className="studio-next-select-item-label">
                    {Icon && <Icon size={16} aria-hidden="true" />}
                    <RadixSelect.ItemText>{item.label}</RadixSelect.ItemText>
                  </span>
                  <RadixSelect.ItemIndicator>
                    <Check size={16} aria-hidden="true" />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              )
            })}
            <RadixSelect.Item
              value="browse-catalogue"
              className="studio-next-add-option studio-browse-catalogue"
            >
              <RadixSelect.ItemText>
                {t(
                  "extensions:studio.editing.moreCardTypes",
                  "More card types",
                )}
              </RadixSelect.ItemText>
            </RadixSelect.Item>
          </SelectContent>
        </Select>
        <Button
          type="button"
          data-testid="studio-add-card-btn"
          className="ux-editor-primary studio-next-add-button"
          aria-label={`${t("Add screen", { ns: "tadazzSite" })}: ${selectedAddLabel}`}
          title={`${t("Add screen", { ns: "tadazzSite" })}: ${selectedAddLabel}`}
          onClick={() => addTimelineCard(addKind)}
        >
          <Plus size={20} aria-hidden="true" />
        </Button>
      </div>
      <StudioQuestionImportControls />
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
