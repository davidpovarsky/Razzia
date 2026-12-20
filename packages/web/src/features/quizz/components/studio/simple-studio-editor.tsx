import { supportsSceneSubtitle } from "./studio-element-model"
import { ThroughTheYearsSceneFields } from "./through-the-years-scene-fields"
import { PerfectPairSceneFields } from "./perfect-pair-scene-fields"
import { BirthdaySceneFields } from "./birthday-scene-fields"
import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { NO_TIME_LIMIT } from "@razzia/common/constants"
import type { UploadedMedia } from "@razzia/common/types/game"
import type { SceneConfig, TimelineItemKind } from "@razzia/extensions/core"
import { getTimelineKindOptions } from "@razzia/extensions/editor"
import AlertDialog from "@razzia/web/components/AlertDialog"
import { QUESTION_REGISTRY } from "@razzia/web/features/questions"
import QuestionEditorAnswers from "../QuestionEditor/QuestionEditorAnswers"
import QuestionEditorMedia from "../QuestionEditor/QuestionEditorMedia"
import QuestionEditorTitle from "../QuestionEditor/QuestionEditorTitle"
import MediaLibrary from "../QuestionEditor/MediaLibrary"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useUploadMedia } from "@razzia/web/features/quizz/hooks/useUploadMedia"
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Eye,
  GripVertical,
  ImagePlus,
  Images,
  Library,
  Plus,
  Trash2,
  Upload,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { StudioCardKindBar } from "./header-controls"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"
import { isOfficeRoundTransition } from "./studio-element-model"
import { StudioQuestionShuffleControls } from "./studio-question-shuffle-controls"
import { useStudioNextUi } from "./studio-next-ui"
import { useStudioPreviewSource } from "./studio-preview-source"
import { StudioThemeThumbnail } from "./studio-theme-thumbnail"
import { buildStudioScenePreviewContext } from "./studio-scene-preview-model"
import {
  describeSimpleStudioCards,
  normalizeSimpleNumber,
  simpleSceneDurationLimits,
  type SimpleStudioCard,
} from "./simple-studio-model"
import "./simple-studio-editor.css"

function useSimpleLabels() {
  const { t, i18n } = useTranslation()
  const hebrew = i18n.language.split("-")[0] === "he"

  return {
    t,
    i18n,
    label: (english: string, hebrewText: string) =>
      hebrew ? hebrewText : english,
  }
}

function SimpleNumberInput({
  value,
  min,
  max,
  step = 1,
  label,
  testId,
  onChange,
}: {
  value: number
  min: number
  max: number
  step?: number
  label: string
  testId: string
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Undo and remote refresh update the shared value outside this input.
    setDraft(String(value))
  }, [value])

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={label}
      data-testid={testId}
      onChange={(event) => {
        const raw = event.currentTarget.value
        setDraft(raw)
        const next = event.currentTarget.valueAsNumber

        if (raw !== "" && Number.isFinite(next) && next >= min && next <= max) {
          onChange(normalizeSimpleNumber(next, { min, max, step }))
        }
      }}
      onBlur={() => {
        const parsed = Number(draft)
        const next =
          draft.trim() && Number.isFinite(parsed)
            ? normalizeSimpleNumber(parsed, { min, max, step })
            : value
        setDraft(String(next))

        if (next !== value) {
          onChange(next)
        }
      }}
    />
  )
}

function SimpleQuestionFields() {
  const {
    currentQuestion,
    currentIndex,
    currentQuestionId,
    updateQuestion,
    isRemoving,
    hasCurrentQuestion,
  } = useQuizzEditor()
  const { t, label } = useSimpleLabels()

  if (isRemoving || !hasCurrentQuestion) {
    return null
  }

  const AnswersEditor =
    QUESTION_REGISTRY[currentQuestion.type].AnswersEditor ??
    QuestionEditorAnswers

  return (
    <div className="studio-simple-fields">
      <QuestionEditorTitle />
      <AnswersEditor key={currentQuestionId} />
      <div className="studio-simple-timer">
        <label className="studio-simple-checkbox">
          <input
            type="checkbox"
            data-testid="simple-question-timed"
            checked={currentQuestion.time !== NO_TIME_LIMIT}
            onChange={(event) =>
              updateQuestion(currentIndex, {
                time: event.target.checked ? 20 : NO_TIME_LIMIT,
              })
            }
          />
          {t("quizz:question.config.answerTime")}
        </label>
        {currentQuestion.time !== NO_TIME_LIMIT && (
          <label className="studio-simple-number">
            <SimpleNumberInput
              min={5}
              max={3600}
              step={1}
              label={t("quizz:question.config.answerTime")}
              testId="simple-question-time"
              value={currentQuestion.time}
              onChange={(time) => updateQuestion(currentIndex, { time })}
            />
            <span>{t("common:seconds")}</span>
          </label>
        )}
      </div>
      <details
        className="studio-simple-disclosure"
        key={`media-${currentQuestionId}`}
      >
        <summary>
          <ImagePlus size={16} aria-hidden="true" />
          {label("Question image or video", "תמונה או וידאו לשאלה")}
        </summary>
        <QuestionEditorMedia />
      </details>
    </div>
  )
}

function SimpleSceneFields({ scene }: { scene: SceneConfig }) {
  const { updateSceneConfig } = useStudioEditor()
  const activeTheme = useActiveStudioTheme()
  const officeRound = isOfficeRoundTransition(scene, activeTheme?.id)
  const { t, label } = useSimpleLabels()
  const [mediaOpen, setMediaOpen] = useState(false)
  const hasMedia =
    scene.kind === "media" ||
    scene.kind === "opening" ||
    scene.kind === "closing"
  const configuredMediaType =
    "mediaType" in scene &&
    (scene.mediaType === "video" || scene.mediaType === "audio")
      ? scene.mediaType
      : "image"
  const [mediaType, setMediaType] = useState<"image" | "video" | "audio">(
    configuredMediaType,
  )
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Reflect restored media kind after shared undo/redo.
    setMediaType(configuredMediaType)
  }, [configuredMediaType])
  const mediaUrl = "mediaUrl" in scene ? (scene.mediaUrl ?? "") : ""
  const selectMedia = (item: UploadedMedia) => {
    setMediaType(item.type)
    updateSceneConfig(scene.id, { mediaUrl: item.url, mediaType: item.type })
    setMediaOpen(false)
  }
  const { upload, pendingCount } = useUploadMedia(selectMedia, mediaType)
  const duration =
    scene.kind === "countdown" ? scene.durationSeconds : scene.durationMs / 1000
  const durationLimits = simpleSceneDurationLimits(scene.kind)
  const setDuration = (value: number) => {
    if (!Number.isFinite(value)) {
      return
    }

    const seconds = Math.max(
      durationLimits.min,
      Math.min(durationLimits.max, value),
    )
    updateSceneConfig(
      scene.id,
      scene.kind === "countdown"
        ? { durationSeconds: Math.round(seconds) }
        : { durationMs: Math.round(seconds * 1000) },
    )
  }

  return (
    <div className="studio-simple-fields" data-testid="simple-scene-fields">
      <label className="studio-simple-field">
        <span>{label("Title", "כותרת")}</span>
        <input
          maxLength={120}
          data-testid="simple-scene-title"
          data-simple-first-field
          dir="auto"
          value={scene.title ?? ""}
          onChange={(event) =>
            updateSceneConfig(scene.id, { title: event.target.value })
          }
        />
      </label>
      {supportsSceneSubtitle(scene) && (
        <label className="studio-simple-field">
          <span>{label("Subtitle", "כותרת משנה")}</span>
          <textarea
            dir="auto"
            rows={2}
            maxLength={scene.kind === "answerRecap" ? 300 : 200}
            data-testid="simple-scene-subtitle"
            value={scene.subtitle ?? ""}
            onChange={(event) =>
              updateSceneConfig(scene.id, { subtitle: event.target.value })
            }
          />
        </label>
      )}
      {scene.kind === "transition" && (
        <label className="studio-simple-field">
          <span>
            {officeRound
              ? t(
                  "extensions:studio.scene.officeRoundSubtitle",
                  "Round subtitle (pink brushstroke)",
                )
              : scene.birthday?.kind === "round"
                ? t("extensions:studio.scene.subtitleLabel", "Subtitle")
                : scene.birthday?.kind === "tribute"
                  ? t(
                      "extensions:studio.scene.birthdayTributeMessage",
                      "Birthday message",
                    )
                  : label("Text", "טקסט")}
          </span>
          <textarea
            dir="auto"
            rows={2}
            maxLength={500}
            data-testid="simple-scene-description"
            value={scene.description ?? ""}
            onChange={(event) =>
              updateSceneConfig(scene.id, { description: event.target.value })
            }
          />
        </label>
      )}
      <BirthdaySceneFields key={scene.id} scene={scene} />
      <PerfectPairSceneFields key={`perfect-pair:${scene.id}`} scene={scene} />
      <ThroughTheYearsSceneFields key={scene.id} scene={scene} />
      <label className="studio-simple-field studio-simple-duration">
        <span>{label("Duration", "משך")}</span>
        <span className="studio-simple-number">
          <SimpleNumberInput
            {...durationLimits}
            label={label("Duration", "משך")}
            testId="simple-scene-duration"
            value={duration}
            onChange={setDuration}
          />
          <span>{t("common:seconds")}</span>
        </span>
      </label>
      {hasMedia && (
        <div className="studio-simple-scene-media">
          <div className="studio-simple-media-actions">
            <label className="studio-simple-field">
              <span>{label("Media", "מדיה")}</span>
              <select
                aria-label={label("Media type", "סוג מדיה")}
                value={mediaType}
                onChange={(event) => {
                  const next =
                    event.target.value === "video" ||
                    event.target.value === "audio"
                      ? event.target.value
                      : "image"
                  setMediaType(next)

                  if (mediaUrl) {
                    updateSceneConfig(scene.id, { mediaType: next })
                  }
                }}
              >
                <option value="image">{label("Image", "תמונה")}</option>
                <option value="video">{label("Video", "וידאו")}</option>
                <option value="audio">{label("Audio", "שמע")}</option>
              </select>
            </label>
            <label className="studio-simple-action studio-simple-upload">
              <Upload size={17} aria-hidden="true" />
              <span>
                {pendingCount ? t("common:loading") : t("quizz:media.upload")}
              </span>
              <input
                type="file"
                className="sr-only"
                aria-label={t("quizz:media.upload")}
                accept={`${mediaType}/*`}
                disabled={pendingCount > 0}
                onChange={(event) => {
                  upload(Array.from(event.target.files ?? []))
                  event.target.value = ""
                }}
              />
            </label>
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              className="studio-simple-action"
              onClick={() => setMediaOpen(true)}
            >
              <Library size={17} aria-hidden="true" />
              {t("quizz:media.library")}
            </TadazzButton>
          </div>
          <label className="studio-simple-field">
            <span>{label("Media URL", "קישור למדיה")}</span>
            <input
              type="url"
              dir="ltr"
              data-testid="simple-scene-media-url"
              value={mediaUrl}
              onChange={(event) =>
                updateSceneConfig(scene.id, {
                  mediaUrl: event.target.value,
                  mediaType,
                })
              }
            />
          </label>
          {mediaUrl && (
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              className="studio-simple-action studio-simple-remove-media"
              onClick={() => updateSceneConfig(scene.id, { mediaUrl: "" })}
            >
              <Trash2 size={16} aria-hidden="true" />
              {label("Remove media", "הסרת מדיה")}
            </TadazzButton>
          )}
          <MediaLibrary
            open={mediaOpen}
            onOpenChange={setMediaOpen}
            onSelect={selectMedia}
            acceptType={mediaType}
          />
        </div>
      )}
    </div>
  )
}

function SelectedCardPreview({ card }: { card: SimpleStudioCard }) {
  const [open, setOpen] = useState(false)
  const preview = useStudioPreviewSource()
  const { scenes } = useStudioEditor()
  const { questions, questionIds, extras, gameMode } = useQuizzEditor()
  const { t, label } = useSimpleLabels()
  const item = preview.timeline[card.index]
  const scene = item.kind === "question" ? undefined : scenes[item.sceneId]
  const scenePreview = useMemo(
    () =>
      scene
        ? buildStudioScenePreviewContext({
            scene,
            timeline: preview.timeline,
            selectedTimelineIndex: card.index,
            questions,
            questionIds,
            extras,
            gameMode,
            questionLabel: (num) =>
              t("extensions:studio.scene.questionLabel", {
                num,
                defaultValue: `Question ${num}`,
              }),
          })
        : undefined,
    [
      scene,
      preview.timeline,
      card.index,
      questions,
      questionIds,
      extras,
      gameMode,
      t,
    ],
  )

  return (
    <details
      className="studio-simple-disclosure studio-simple-preview"
      data-testid="simple-card-preview"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <Eye size={16} aria-hidden="true" />
        {label("Preview", "תצוגה מקדימה")}
      </summary>
      {open && preview.keys[card.index] && (
        <div className="studio-simple-preview-stage">
          <StudioThemeThumbnail
            source={preview.source}
            authoredKey={preview.keys[card.index]}
            kind={card.kind}
            locale={preview.locale}
            timeline={preview.timeline}
            activeSceneData={scenePreview?.scenePreviewData}
            themeRegistry={preview.themeRegistry}
            appearance={preview.appearance}
            appearances={preview.appearances}
            packageContext={preview.packageContext}
            admission={preview.admission}
            title={card.title}
          />
        </div>
      )}
    </details>
  )
}

function SimpleCard({
  card,
  kindLabel,
  expanded,
  canDelete,
  count,
  onOpen,
  onDelete,
  onDuplicate,
  onMove,
  children,
}: {
  card: SimpleStudioCard
  kindLabel: string
  expanded: boolean
  canDelete: boolean
  count: number
  onOpen: () => void
  onDelete: () => void
  onDuplicate: () => void
  onMove: (index: number) => void
  children: ReactNode
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id })
  const { t, label } = useSimpleLabels()
  const fieldsId = `simple-fields-${card.id}`

  return (
    <li
      ref={setNodeRef}
      data-testid="simple-card"
      data-screen-id={card.id}
      data-screen-kind={card.kind}
      data-expanded={expanded}
      className={`studio-simple-card${isDragging ? "is-dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="studio-simple-card-header">
        <TadazzButton
          variant="unstyled"
          classNameContent="contents"
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className="studio-simple-icon studio-simple-drag"
          aria-label={`${label("Move screen", "הזזת מסך")} ${card.index + 1}`}
          data-testid="simple-card-drag"
        >
          <GripVertical size={18} aria-hidden="true" />
        </TadazzButton>
        <TadazzButton
          variant="unstyled"
          classNameContent="contents"
          type="button"
          className="studio-simple-card-open"
          data-testid="simple-card-open"
          aria-expanded={expanded}
          aria-controls={expanded ? fieldsId : undefined}
          onClick={onOpen}
        >
          <span className="studio-simple-card-number" aria-hidden="true">
            {card.index + 1}
          </span>
          <span className="studio-simple-card-summary">
            <strong dir="auto">{card.title.trim() || kindLabel}</strong>
            <span className="studio-simple-card-meta">
              <span>{kindLabel}</span>
              {card.answerCount !== null && (
                <span>
                  {card.answerCount} {label("answers", "תשובות")}
                </span>
              )}
              {card.durationSeconds !== null && (
                <span>
                  {card.durationSeconds} {t("common:seconds")}
                </span>
              )}
            </span>
          </span>
          <ChevronDown
            className={expanded ? "is-open" : undefined}
            size={19}
            aria-hidden="true"
          />
        </TadazzButton>
        <div className="studio-simple-card-actions">
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-icon"
            data-testid="simple-card-move-up"
            disabled={card.index === 0}
            aria-label={label("Move screen up", "הזזת המסך למעלה")}
            title={label("Move screen up", "הזזת המסך למעלה")}
            onClick={() => onMove(card.index - 1)}
          >
            <ArrowUp size={17} aria-hidden="true" />
          </TadazzButton>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-icon"
            data-testid="simple-card-move-down"
            disabled={card.index === count - 1}
            aria-label={label("Move screen down", "הזזת המסך למטה")}
            title={label("Move screen down", "הזזת המסך למטה")}
            onClick={() => onMove(card.index + 1)}
          >
            <ArrowDown size={17} aria-hidden="true" />
          </TadazzButton>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-icon"
            data-testid="simple-card-duplicate"
            aria-label={label("Duplicate screen", "שכפול המסך")}
            title={label("Duplicate screen", "שכפול המסך")}
            onClick={onDuplicate}
          >
            <Copy size={17} aria-hidden="true" />
          </TadazzButton>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-icon"
            data-testid="simple-card-delete"
            disabled={!canDelete}
            aria-label={label("Delete screen", "מחיקת המסך")}
            title={label("Delete screen", "מחיקת המסך")}
            onClick={onDelete}
          >
            <Trash2 size={17} aria-hidden="true" />
          </TadazzButton>
        </div>
      </div>
      {expanded && (
        <div
          id={fieldsId}
          className="studio-simple-card-body"
          data-testid="simple-card-fields"
        >
          {children}
        </div>
      )}
    </li>
  )
}

/** The simple view owns presentation only; all edits use the Studio document. */
export function SimpleStudioEditor() {
  const {
    timeline,
    scenes,
    selectedTimelineId,
    selectTimelineItem,
    addTimelineCard,
    removeTimelineCard,
    duplicateTimelineCard,
    reorderTimelineCards,
  } = useStudioEditor()
  const { questions, questionIds, gameMode } = useQuizzEditor()
  const { addKind, setAddKind, setCatalogueOpen } = useStudioNextUi()
  const { t, label } = useSimpleLabels()
  const [collapsedId, setCollapsedId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const deleteFocus = useRef<{ id: string; confirmed: boolean } | null>(null)
  const deleteFocusFrame = useRef<number | null>(null)
  const deleteFocusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const initializedIds = useRef(timeline.length > 0)
  const previousIds = useRef(new Set(timeline.map((item) => item.id)))
  const pendingFocusIds = useRef(new Set<string>())

  useEffect(
    () => () => {
      if (deleteFocusFrame.current !== null) {
        cancelAnimationFrame(deleteFocusFrame.current)
      }

      if (deleteFocusTimer.current !== null) {
        clearTimeout(deleteFocusTimer.current)
      }
    },
    [],
  )

  const cards = useMemo(
    () =>
      describeSimpleStudioCards({
        timeline,
        scenes,
        questions,
        questionIds,
        gameMode,
      }),
    [timeline, scenes, questions, questionIds, gameMode],
  )
  const kinds = getTimelineKindOptions(t).map((item) => {
    if (item.value === "quiz") {
      return { ...item, label: t("Quiz question", { ns: "tadazzSite" }) }
    }

    if (item.value === "survey") {
      return { ...item, label: t("Poll", { ns: "tadazzSite" }) }
    }

    return item
  })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )
  const ids = timeline.map((item) => item.id)

  useEffect(() => {
    if (!initializedIds.current && timeline.length > 0) {
      initializedIds.current = true
      previousIds.current = new Set(timeline.map((item) => item.id))

      return
    }

    for (const item of timeline) {
      if (!previousIds.current.has(item.id)) {
        pendingFocusIds.current.add(item.id)
      }
    }
    previousIds.current = new Set(timeline.map((item) => item.id))

    if (
      !selectedTimelineId ||
      !pendingFocusIds.current.has(selectedTimelineId)
    ) {
      return
    }

    const frame = requestAnimationFrame(() => {
      const card = Array.from(
        container.current?.querySelectorAll<HTMLElement>("[data-screen-id]") ??
          [],
      ).find((element) => element.dataset.screenId === selectedTimelineId)

      if (card?.contains(document.activeElement)) {
        pendingFocusIds.current.delete(selectedTimelineId)

        return
      }

      const field = card?.querySelector<HTMLElement>(
        "#editor-question-text, [data-simple-first-field]",
      )
      card?.scrollIntoView({ block: "nearest" })
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: "nearest" })

      if (field) {
        pendingFocusIds.current.delete(selectedTimelineId)
      }
    })

    return () => cancelAnimationFrame(frame)
  }, [timeline, selectedTimelineId])

  const finishDrag = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) {
      return
    }

    const from = ids.indexOf(String(active.id))
    const to = ids.indexOf(String(over.id))

    if (from >= 0 && to >= 0) {
      reorderTimelineCards(from, to)
    }
  }

  return (
    <div
      ref={container}
      data-testid="simple-editor"
      className="studio-simple-editor"
    >
      <div className="studio-simple-inner">
        <div
          className="studio-simple-toolbar"
          data-testid="studio-add-controls"
        >
          <label className="studio-simple-add-kind">
            <span className="sr-only">{label("Screen type", "סוג מסך")}</span>
            <select
              data-testid="studio-add-kind-select"
              value={addKind}
              onChange={(event) =>
                setAddKind(event.target.value as TimelineItemKind)
              }
            >
              {kinds.map((kind) => (
                <option key={kind.value} value={kind.value}>
                  {kind.label}
                </option>
              ))}
            </select>
          </label>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-add-button"
            data-testid="studio-add-card-btn"
            aria-label={`${label("Add screen", "הוספת מסך")}: ${kinds.find((kind) => kind.value === addKind)?.label ?? addKind}`}
            onClick={() => addTimelineCard(addKind)}
          >
            <Plus size={20} aria-hidden="true" />
          </TadazzButton>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            className="studio-simple-action studio-simple-catalogue"
            data-testid="simple-open-catalogue"
            aria-label={label("Screen library", "מאגר מסכים")}
            onClick={() => setCatalogueOpen(true)}
          >
            <Images size={18} aria-hidden="true" />
            <span>{label("Library", "מאגר")}</span>
          </TadazzButton>
          <span className="studio-simple-count">
            {cards.length} {label("screens", "מסכים")}
          </span>
        </div>
        <div className="studio-simple-question-actions">
          <StudioQuestionShuffleControls />
        </div>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[
            restrictToVerticalAxis,
            restrictToFirstScrollableAncestor,
          ]}
          onDragEnd={finishDrag}
          accessibility={{
            screenReaderInstructions: {
              draggable: t("extensions:studio.accessibility.dragInstructions"),
            },
            announcements: {
              onDragStart: ({ active }) =>
                t("extensions:studio.accessibility.dragStart", {
                  position: ids.indexOf(String(active.id)) + 1,
                }),
              onDragOver: ({ over }) =>
                over
                  ? t("extensions:studio.accessibility.dragOver", {
                      position: ids.indexOf(String(over.id)) + 1,
                    })
                  : undefined,
              onDragEnd: ({ over }) =>
                over
                  ? t("extensions:studio.accessibility.dragEnd", {
                      position: ids.indexOf(String(over.id)) + 1,
                    })
                  : t("extensions:studio.accessibility.dragCancel"),
              onDragCancel: () =>
                t("extensions:studio.accessibility.dragCancel"),
            } satisfies Announcements,
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol className="studio-simple-cards">
              {cards.map((card) => {
                const item = timeline[card.index]
                const scene =
                  item.kind !== "question" ? scenes[item.sceneId] : undefined
                const expanded =
                  selectedTimelineId === card.id && collapsedId !== card.id

                return (
                  <SimpleCard
                    key={card.id}
                    card={card}
                    kindLabel={
                      kinds.find((kind) => kind.value === card.kind)?.label ??
                      card.kind
                    }
                    expanded={expanded}
                    count={cards.length}
                    canDelete={item.kind !== "question" || questions.length > 1}
                    onOpen={() => {
                      if (expanded) {
                        setCollapsedId(card.id)
                      } else {
                        setCollapsedId(null)
                        selectTimelineItem(card.id)
                      }
                    }}
                    onDelete={() => {
                      if (deleteFocusFrame.current !== null) {
                        cancelAnimationFrame(deleteFocusFrame.current)
                        deleteFocusFrame.current = null
                      }

                      if (deleteFocusTimer.current !== null) {
                        clearTimeout(deleteFocusTimer.current)
                        deleteFocusTimer.current = null
                      }

                      deleteFocus.current = { id: card.id, confirmed: false }
                      setDeleteId(card.id)
                    }}
                    onDuplicate={() => duplicateTimelineCard(card.index)}
                    onMove={(to) => reorderTimelineCards(card.index, to)}
                  >
                    <StudioCardKindBar embedded />
                    {item.kind === "question" && (
                      <SimpleQuestionFields key={item.questionId} />
                    )}
                    {item.kind !== "question" && scene && (
                      <SimpleSceneFields key={scene.id} scene={scene} />
                    )}
                    <SelectedCardPreview
                      key={`preview-${card.id}`}
                      card={card}
                    />
                  </SimpleCard>
                )
              })}
            </ol>
          </SortableContext>
        </DndContext>
        <AlertDialog
          open={deleteId !== null}
          onOpenChange={(open) => {
            if (!open) {
              setDeleteId(null)
            }
          }}
          onCloseAutoFocus={(event) => {
            const restore = deleteFocus.current
            deleteFocus.current = null

            if (!restore) {
              return
            }

            event.preventDefault()

            if (deleteFocusFrame.current !== null) {
              cancelAnimationFrame(deleteFocusFrame.current)
            }

            if (deleteFocusTimer.current !== null) {
              clearTimeout(deleteFocusTimer.current)
            }

            const restoreNow = () => {
              const preferredId = restore.confirmed
                ? selectedTimelineId
                : restore.id
              const preferredCard = Array.from(
                container.current?.querySelectorAll<HTMLElement>(
                  "[data-screen-id]",
                ) ?? [],
              ).find((element) => element.dataset.screenId === preferredId)
              const target =
                preferredCard?.querySelector<HTMLElement>(
                  restore.confirmed
                    ? '[data-testid="simple-card-open"]'
                    : '[data-testid="simple-card-delete"]',
                ) ??
                container.current?.querySelector<HTMLElement>(
                  '[data-expanded="true"] [data-testid="simple-card-open"]',
                ) ??
                container.current?.querySelector<HTMLElement>(
                  '[data-testid="simple-card-open"]',
                )

              if (!target?.isConnected) {
                return false
              }

              if (typeof window !== "undefined" && !document.hasFocus()) {
                window.focus()
              }

              target.focus({ preventScroll: true })

              const restored = document.activeElement === target

              if (restored) {
                target.scrollIntoView({ block: "nearest" })
              }

              return restored
            }

            // A busy tab or WebKit FocusScope macrotask unmount may run after rAF.
            const restored = restoreNow()
            const activeAfterRestore = document.activeElement
            const ensureRestored = () => {
              const active = document.activeElement

              if (
                active === document.body ||
                !document.hasFocus() ||
                (!restored && active === activeAfterRestore)
              ) {
                restoreNow()
              }
            }
            deleteFocusFrame.current = requestAnimationFrame(() => {
              deleteFocusFrame.current = null
              ensureRestored()
            })
            deleteFocusTimer.current = setTimeout(() => {
              deleteFocusTimer.current = null
              ensureRestored()
            }, 0)
          }}
          title={label("Delete this screen?", "למחוק את המסך?")}
          description={label(
            "The screen will be removed from this game. You can restore it with Undo.",
            "המסך יוסר מהמשחק. אפשר לשחזר אותו באמצעות ביטול הפעולה.",
          )}
          confirmLabel={t("common:delete")}
          confirmTestId="simple-card-delete-confirm"
          onConfirm={() => {
            const index = timeline.findIndex((item) => item.id === deleteId)

            if (index >= 0) {
              deleteFocus.current = { id: timeline[index].id, confirmed: true }
              removeTimelineCard(index)
            }

            setDeleteId(null)
          }}
        />
      </div>
    </div>
  )
}
