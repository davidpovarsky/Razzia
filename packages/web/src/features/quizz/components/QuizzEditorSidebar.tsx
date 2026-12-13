import {
  useStudioTimelineSidebar,
  type SortableItemProps,
} from "./studio/use-studio-timeline-sidebar"
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Announcements,
} from "@dnd-kit/core"
import {
  restrictToFirstScrollableAncestor,
  restrictToVerticalAxis,
} from "@dnd-kit/modifiers"
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import QuizzEditorCard from "@razzia/web/features/quizz/components/QuizzEditorCard"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { useLayoutEffect, useRef } from "react"
import { useStudioEditor } from "./studio/studio-editor-context"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

const SortableItem = ({
  id,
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
}: SortableItemProps) => {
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
      <QuizzEditorCard
        question={question}
        preview={preview}
        index={index}
        isActive={isActive}
        isInvalid={isInvalid}
        issues={issues}
        canDelete={canDelete}
        onClick={onClick}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
      />
    </div>
  )
}

const QuizzEditorSidebar = () => {
  const { t } = useTranslation()
  const {
    questions,
    questionIds,
    currentIndex,
    setCurrentIndex,
    removeQuestion,
    reorderQuestions,
    duplicateQuestion,
  } = useQuizzEditor()

  const {
    formState: { errors },
  } = useFormContext<QuizzFormValues>()

  const { timelineScroll } = useStudioEditor()
  const timelineScroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = timelineScroller.current

    if (!element) {
      return
    }

    const restore = () => {
      if (element.clientHeight > 0) {
        element.scrollTop = timelineScroll.current
      }
    }
    restore()
    // A compact drawer or desktop docking can initially mount hidden.
    const observer = new ResizeObserver(restore)
    observer.observe(element)

    return () => observer.disconnect()
  }, [timelineScroll])
  const isDragging = useRef(false)
  const timelineControls = useStudioTimelineSidebar({
    isDragging,
    QuestionItem: SortableItem,
  })

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const handleDragEnd = (event: DragEndEvent) => {
    isDragging.current = false
    const { active, over } = event

    if (!over || active.id === over.id) {
      return
    }

    if (timelineControls.reorder(active.id, over.id)) {
      return
    }

    const from = questionIds.findIndex((id) => id === active.id)
    const to = questionIds.findIndex((id) => id === over.id)
    reorderQuestions(from, to)
  }

  const sortableIds = timelineControls.ids ?? questionIds

  return (
    <aside
      data-testid="editor-timeline"
      data-studio-help="timeline"
      className="bg-background z-10 m-2 flex max-h-56 w-[calc(100%-1rem)] shrink-0 flex-col gap-2 overflow-y-auto rounded-xl p-2.5 shadow-sm lg:m-3 lg:max-h-none lg:w-64 lg:p-3 xl:w-72"
    >
      {timelineControls.addControls}
      <div
        ref={timelineScroller}
        onScroll={(event) => {
          if (event.currentTarget.clientHeight > 0) {
            timelineScroll.current = event.currentTarget.scrollTop
          }
        }}
        className="studio-next-timeline-scroll flex min-h-0 flex-1 flex-col"
      >
        <DndContext
          accessibility={{
            screenReaderInstructions: {
              draggable: t("extensions:studio.accessibility.dragInstructions"),
            },
            announcements: {
              onDragStart: ({ active }) =>
                t("extensions:studio.accessibility.dragStart", {
                  position: sortableIds.indexOf(String(active.id)) + 1,
                }),
              onDragOver: ({ over }) =>
                over
                  ? t("extensions:studio.accessibility.dragOver", {
                      position: sortableIds.indexOf(String(over.id)) + 1,
                    })
                  : undefined,
              onDragEnd: ({ over }) =>
                over
                  ? t("extensions:studio.accessibility.dragEnd", {
                      position: sortableIds.indexOf(String(over.id)) + 1,
                    })
                  : t("extensions:studio.accessibility.dragCancel"),
              onDragCancel: () =>
                t("extensions:studio.accessibility.dragCancel"),
            } satisfies Announcements,
          }}
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[
            restrictToVerticalAxis,
            restrictToFirstScrollableAncestor,
          ]}
          onDragStart={() => {
            isDragging.current = true
          }}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            isDragging.current = false
          }}
        >
          <SortableContext
            items={sortableIds}
            strategy={verticalListSortingStrategy}
          >
            <div className="flex flex-col gap-2">
              {timelineControls.items ??
                questions.map((question, index) => (
                  <SortableItem
                    key={questionIds[index]}
                    id={questionIds[index]}
                    question={question}
                    index={index}
                    isActive={currentIndex === index}
                    isInvalid={Boolean(errors.questions?.[index])}
                    issues={errors.questions?.[index]}
                    canDelete={questions.length > 1}
                    onClick={() => {
                      if (!isDragging.current) {
                        setCurrentIndex(index)
                      }
                    }}
                    onDelete={() => removeQuestion(index)}
                    onDuplicate={
                      duplicateQuestion
                        ? () => duplicateQuestion(index)
                        : undefined
                    }
                  />
                ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </aside>
  )
}

export default QuizzEditorSidebar
