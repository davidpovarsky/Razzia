import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ChangeEvent,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"
import { Layers, RotateCcw, X } from "lucide-react"
import { isQuizExtrasV2, type ThemeElementStyle } from "@razzia/extensions/core"
import { useStudioEditor } from "./studio-editor-context"
import {
  applyStudioElementStyle,
  selectedStudioCard,
  setStudioElementValue,
  studioElementField,
  studioElementLabel,
  studioElementStyle,
  type StudioStyleScope,
} from "./studio-element-model"
import "./studio-authoring.css"

function DraftField({
  value,
  onCommit,
  multiline,
  label,
  ...attributes
}: {
  value: string | number
  onCommit: (value: string) => unknown
  multiline?: boolean
  label: string
  type?: string
  min?: number
  max?: number
  step?: number
  maxLength?: number
  placeholder?: string
}) {
  const [draft, setDraft] = useState(String(value))
  const [error, setError] = useState(false)
  const skipBlur = useRef(false)
  const [initialValue, setInitialValue] = useState(value)

  if (value !== initialValue) {
    setInitialValue(value)
    setDraft(String(value))
    setError(false)
  }

  const commit = () => {
    if (skipBlur.current) {
      skipBlur.current = false

      return
    }

    if (draft === String(value)) {
      return
    }

    const valid = onCommit(draft) !== false
    setError(!valid)
  }
  const props = {
    ...attributes,
    value: draft,
    "aria-label": label,
    "aria-invalid": error || undefined,
    "data-history-key": label,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.target.value)
      setError(false)
    },
    onBlur: commit,
    onKeyDown: (
      event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      if (event.nativeEvent.isComposing) {
        return
      }

      if (event.key === "Escape") {
        event.stopPropagation()
        skipBlur.current = true
        setDraft(String(value))
        setError(false)
        event.currentTarget.blur()
      }

      if (
        event.key === "Enter" &&
        (!multiline || event.ctrlKey || event.metaKey)
      ) {
        event.preventDefault()
        commit()
      }
    },
  }

  return (
    <label className="studio-property-field">
      <span>{label}</span>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
      {error && (
        <span role="alert" className="studio-property-error">
          {attributes.type === "number"
            ? `${attributes.min ?? 0} – ${attributes.max ?? "∞"}`
            : "Please check this value / יש לבדוק את הערך"}
        </span>
      )}
    </label>
  )
}

export function StudioElementInspector({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  const say = (hebrew: string, english: string) => (he ? hebrew : english)
  const {
    selectedElement: id,
    inspectorRequest,
    selectElement,
    canvasElements,
    captureStudioSnapshot,
    editStudioContent,
    timeline,
    selectedTimelineId,
  } = useStudioEditor()
  const [tab, setTab] = useState<"content" | "design">("content")
  const [scope, setScope] = useState<StudioStyleScope>("card")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const inspectorRef = useRef<HTMLDivElement>(null)
  const layerPick = useRef(false)
  const snapshot = useMemo(
    () => captureStudioSnapshot(),
    [captureStudioSnapshot],
  )
  const inspectorSequence = inspectorRequest?.sequence
  const editableContent =
    Boolean(snapshot && id && studioElementField(snapshot, id)) ||
    id === "answers" ||
    id === "timer"
  const selectionKey = JSON.stringify([id, selectedTimelineId, editableContent])
  const [previousSelection, setPreviousSelection] = useState(selectionKey)

  if (selectionKey !== previousSelection) {
    setPreviousSelection(selectionKey)
    setTab(editableContent ? "content" : "design")
  }

  // An explicit stage/layer selection (including repeated clicks on the same
  // element) reveals its actual form control. Do not scroll on value changes.
  useLayoutEffect(() => {
    if (!id || inspectorSequence === undefined) {
      return
    }

    let frame = 0
    let attempts = 0
    const reveal = () => {
      const el = inspectorRef.current
      const scroller = el?.closest<HTMLElement>(".editor-workspace-panel-body")

      if (
        !el ||
        !scroller?.getBoundingClientRect().height ||
        el.closest("[inert]")
      ) {
        attempts += 1

        if (attempts < 30) {
          frame = requestAnimationFrame(reveal)
        }

        return
      }

      const targetId = id.replace(/^answer-badge:/u, "answer:")
      const target = Array.from(
        el.querySelectorAll<HTMLElement>("[data-studio-edit-target]"),
      ).find((node) => node.dataset.studioEditTarget === targetId)

      if (target) {
        if (target instanceof HTMLDetailsElement) {
          target.open = true
        }

        let parent: HTMLElement | null = target.parentElement

        while (parent && parent !== el) {
          if (parent instanceof HTMLDetailsElement) {
            parent.open = true
          }

          parent = parent.parentElement
        }
      }

      const destination =
        target ?? el.querySelector<HTMLElement>(".studio-inspector-heading")

      if (destination) {
        const viewport = scroller.getBoundingClientRect()
        const bounds = destination.getBoundingClientRect()
        scroller.scrollTop += bounds.top - viewport.top - 12
      }

      if (layerPick.current) {
        el.querySelector<HTMLElement>(".studio-inspector-heading h3")?.focus({
          preventScroll: true,
        })
        layerPick.current = false
      }
    }
    frame = requestAnimationFrame(reveal)

    return () => cancelAnimationFrame(frame)
  }, [id, selectedTimelineId, inspectorSequence])

  if (!snapshot || !isQuizExtrasV2(snapshot.extras)) {
    return <>{children}</>
  }

  const { question, scene } = selectedStudioCard(snapshot)
  const field = id ? studioElementField(snapshot, id) : null
  const style = id ? studioElementStyle(snapshot, id) : {}
  const candidates = Array.from(
    new Set([
      "title",
      "background",
      ...(question
        ? [
            "answers",
            ...question.answers.map((_, i) => `answer:${i}`),
            "timer",
            "results",
            ...(question.media ? ["media"] : []),
          ]
        : []),
      ...(scene && "subtitle" in scene ? ["subtitle"] : []),
      ...(scene && "description" in scene ? ["subtitle"] : []),
      ...(scene && (scene.kind === "countdown" || "durationMs" in scene)
        ? ["timer"]
        : []),
      ...(scene && "mediaUrl" in scene ? ["media"] : []),
      ...canvasElements,
    ]),
  )
  const save = (value: string) => {
    if (!id) {
      return false
    }

    const probe = structuredClone(snapshot)

    if (!setStudioElementValue(probe, id, value)) {
      return false
    }

    editStudioContent((draft) => {
      setStudioElementValue(draft, id, value)
    })

    return true
  }
  const appearance = (patch: Partial<ThemeElementStyle> | null) => {
    if (!id) {
      return
    }

    editStudioContent((draft) =>
      applyStudioElementStyle(draft, { id, patch, scope, selectedIds }),
    )
  }
  const numberStyle = ({
    name,
    label,
    min,
    max,
    step = 1,
  }: {
    name: "fontSize" | "borderRadius" | "opacity"
    label: string
    min: number
    max: number
    step?: number
  }) => (
    <DraftField
      key={`${id}:${name}`}
      label={label}
      type="number"
      value={style[name] ?? ""}
      placeholder={say("מהערכה", "Theme default")}
      min={min}
      max={max}
      step={step}
      onCommit={(value) => {
        const number = Number(value)

        if (
          !value.trim() ||
          !Number.isFinite(number) ||
          number < min ||
          number > max
        ) {
          return false
        }

        appearance({ [name]: number })

        return true
      }}
    />
  )
  const label = id
    ? studioElementLabel(id, he)
    : say("הגדרות המסך", "Screen settings")

  return (
    <div
      ref={inspectorRef}
      className="studio-element-inspector"
      data-testid="studio-element-inspector"
      data-studio-help="question"
      data-selected-element={id ?? ""}
    >
      {id && (
        <div className="studio-inspector-heading">
          <h3 tabIndex={-1}>{label}</h3>
          <button
            type="button"
            aria-label={say("ביטול בחירה", "Clear selection")}
            onClick={() => selectElement(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {id && (
        <>
          <div
            className="studio-property-tabs"
            data-studio-segments="true"
            role="tablist"
            aria-label={say("מאפייני הרכיב", "Element properties")}
          >
            {(
              [
                ["content", say("תוכן", "Content")],
                ["design", say("עיצוב", "Design")],
              ] as const
            )
              .filter(([key]) => key !== "content" || editableContent)
              .map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  data-studio-help-inspector-tab={key}
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                >
                  {text}
                </button>
              ))}
          </div>
          <section
            className="studio-property-section"
            data-studio-help={tab === "design" ? "appearance" : "question"}
            role="tabpanel"
            aria-label={label}
          >
            {tab === "content" && (
              <>
                {field && !(id === "timer" && Number(field.value) < 0) && (
                  <DraftField
                    key={`${selectedTimelineId}:${id}`}
                    label={
                      id === "timer"
                        ? say(
                            "משך מוגדר בשניות",
                            "Configured duration in seconds",
                          )
                        : say("תוכן הרכיב", "Element content")
                    }
                    type={field.type}
                    multiline={field.type === "text"}
                    value={field.value}
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    maxLength={field.maxLength}
                    onCommit={save}
                  />
                )}
                {id === "timer" && question && (
                  <label className="studio-property-toggle">
                    <input
                      type="checkbox"
                      checked={question.time > 0}
                      onChange={(event) =>
                        editStudioContent((draft) => {
                          const value = selectedStudioCard(draft).question

                          if (value) {
                            value.time = event.target.checked ? 20 : -1
                          }
                        })
                      }
                    />
                    {say("הגבלת זמן לתשובה", "Limit answer time")}
                  </label>
                )}
                {question &&
                  /^answer(?:-badge)?:\d+$/u.test(id) &&
                  question.playMode !== "survey" &&
                  snapshot.values.gameMode !== "survey" && (
                    <label className="studio-property-toggle">
                      <input
                        type="checkbox"
                        checked={
                          question.solutions?.includes(
                            Number(id.split(":")[1]),
                          ) ?? false
                        }
                        onChange={(event) =>
                          editStudioContent((draft) => {
                            const q = selectedStudioCard(draft).question

                            if (!q) {
                              return
                            }

                            const index = Number(id.split(":")[1])
                            const { checked } = event.target

                            if (q.type === "multi") {
                              const remaining = (q.solutions ?? []).filter(
                                (solution) => solution !== index,
                              )

                              q.solutions = checked
                                ? [...remaining, index]
                                : remaining
                            } else {
                              q.solutions = checked ? [index] : []
                            }
                          })
                        }
                      />
                      {say("תשובה נכונה", "Correct answer")}
                    </label>
                  )}
                {id === "answers" &&
                  question &&
                  question.answers.map((answer, index) => (
                    <DraftField
                      key={`${selectedTimelineId}:${index}`}
                      label={studioElementLabel(`answer:${index}`, he)}
                      value={answer}
                      onCommit={(value) =>
                        editStudioContent((draft) => {
                          setStudioElementValue(draft, `answer:${index}`, value)
                        })
                      }
                    />
                  ))}
              </>
            )}
            {tab !== "content" && (
              <>
                <label className="studio-property-field">
                  <span>{say("החלת העיצוב", "Apply design to")}</span>
                  <select
                    aria-label={say("החלת העיצוב", "Apply design to")}
                    value={scope}
                    onChange={(event) =>
                      setScope(event.target.value as StudioStyleScope)
                    }
                  >
                    <option value="card">
                      {say("המסך הזה", "This screen")}
                    </option>
                    <option value="type">
                      {say("מסכים מאותו סוג", "Screens of this type")}
                    </option>
                    <option value="selected">
                      {say("מסכים שאבחר", "Selected screens")}
                    </option>
                    <option value="game">
                      {say("כל המופע", "The whole show")}
                    </option>
                  </select>
                </label>
                {scope === "selected" && (
                  <div className="studio-scope-picker">
                    {timeline.map((item, index) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(item.id)}
                          onChange={(event) =>
                            setSelectedIds((previous) =>
                              event.target.checked
                                ? [...previous, item.id]
                                : previous.filter((value) => value !== item.id),
                            )
                          }
                        />
                        {say("מסך", "Screen")} {index + 1}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {tab === "design" && (
              <>
                <div className="studio-property-grid">
                  <DraftField
                    label={say("צבע טקסט", "Text color")}
                    type="color"
                    value={style.color ?? "#ffffff"}
                    onCommit={(value) => appearance({ color: value })}
                  />
                  <DraftField
                    label={say("צבע משטח", "Surface color")}
                    type="color"
                    value={style.backgroundColor ?? "#30244a"}
                    onCommit={(value) => appearance({ backgroundColor: value })}
                  />
                </div>
                <div className="studio-property-grid">
                  {numberStyle({
                    name: "fontSize",
                    label: say("גודל טקסט", "Font size"),
                    min: 10,
                    max: 180,
                  })}
                  {numberStyle({
                    name: "borderRadius",
                    label: say("עיגול פינות", "Corner radius"),
                    min: 0,
                    max: 80,
                  })}
                </div>
                <div className="studio-property-grid">
                  <label className="studio-property-field">
                    <span>{say("משקל", "Weight")}</span>
                    <select
                      aria-label={say("משקל", "Weight")}
                      value={style.fontWeight ?? ""}
                      onChange={(event) =>
                        appearance({
                          fontWeight: event.target
                            .value as ThemeElementStyle["fontWeight"],
                        })
                      }
                    >
                      <option value="" disabled>
                        {say("מהערכה", "Theme default")}
                      </option>
                      {["400", "500", "600", "700", "800", "900"].map(
                        (value) => (
                          <option key={value}>{value}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="studio-property-field">
                    <span>{say("יישור", "Alignment")}</span>
                    <select
                      aria-label={say("יישור", "Alignment")}
                      value={style.textAlign ?? ""}
                      onChange={(event) =>
                        appearance({
                          textAlign: event.target
                            .value as ThemeElementStyle["textAlign"],
                        })
                      }
                    >
                      <option value="" disabled>
                        {say("מהערכה", "Theme default")}
                      </option>
                      <option value="start">{say("התחלה", "Start")}</option>
                      <option value="center">{say("מרכז", "Center")}</option>
                      <option value="end">{say("סוף", "End")}</option>
                    </select>
                  </label>
                </div>
                {numberStyle({
                  name: "opacity",
                  label: say("אטימות", "Opacity"),
                  min: 0.1,
                  max: 1,
                  step: 0.05,
                })}
              </>
            )}
            {tab !== "content" && (
              <button
                type="button"
                className="studio-reset-element"
                onClick={() => appearance(null)}
              >
                <RotateCcw size={14} />
                {say("איפוס לערכת הנושא", "Reset to theme defaults")}
              </button>
            )}
          </section>
        </>
      )}
      <div className="studio-screen-form" data-testid="studio-screen-form">
        {id && (
          <h3 className="studio-screen-form-title">
            {say("הגדרות המסך", "Screen settings")}
          </h3>
        )}
        {children}
      </div>
      <details className="studio-layer-list" data-studio-help="layers">
        <summary>
          <Layers size={16} />
          {say("שכבות", "Layers")}
        </summary>
        <div role="list" aria-label={say("רכיבי המסך", "Screen elements")}>
          {candidates.map((element) => (
            <button
              key={element}
              type="button"
              aria-pressed={id === element}
              onClick={(event) => {
                layerPick.current = id !== element
                const details = event.currentTarget.closest("details")

                if (details) {
                  details.open = false
                }

                selectElement(element)
              }}
            >
              {studioElementLabel(element, he)}
            </button>
          ))}
        </div>
      </details>
    </div>
  )
}
