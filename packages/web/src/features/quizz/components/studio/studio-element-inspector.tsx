import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ChangeEvent,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"
import { Layers, MousePointer2, RotateCcw, X, Settings2 } from "lucide-react"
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
  hint,
  ...attributes
}: {
  value: string | number
  onCommit: (value: string) => boolean | void
  multiline?: boolean
  label: string
  type?: string
  min?: number
  max?: number
  step?: number
  maxLength?: number
  placeholder?: string
  hint?: string
}) {
  const [draft, setDraft] = useState(String(value))
  const [error, setError] = useState(false)
  const skipBlur = useRef(false)
  useEffect(() => {
    setDraft(String(value))
    setError(false)
  }, [value])
  const commit = () => {
    if (skipBlur.current) {
      skipBlur.current = false
      return
    }
    if (draft === String(value)) return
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
      if (event.nativeEvent.isComposing) return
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
      {hint && <small className="studio-property-hint">{hint}</small>}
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
    selectElement,
    canvasElements,
    captureStudioSnapshot,
    editStudioContent,
    timeline,
    selectedTimelineId,
  } = useStudioEditor()
  const [tab, setTab] = useState<"content" | "design" | "layout">("content")
  const [scope, setScope] = useState<StudioStyleScope>("card")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  useEffect(() => {
    setTab("content")
  }, [id, selectedTimelineId])
  const snapshot = useMemo(captureStudioSnapshot, [captureStudioSnapshot])
  if (!snapshot || !isQuizExtrasV2(snapshot.extras)) return <>{children}</>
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
    if (!id) return false
    const probe = structuredClone(snapshot)
    if (!setStudioElementValue(probe, id, value)) return false
    editStudioContent((draft) => {
      setStudioElementValue(draft, id, value)
    })
    return true
  }
  const appearance = (patch: Partial<ThemeElementStyle> | null) => {
    if (!id) return
    editStudioContent((draft) =>
      applyStudioElementStyle(draft, id, patch, scope, selectedIds),
    )
  }
  const numberStyle = (
    name: keyof ThemeElementStyle,
    label: string,
    fallback: number,
    min: number,
    max: number,
    step = 1,
  ) => (
    <DraftField
      key={`${id}:${name}`}
      label={label}
      type="number"
      value={typeof style[name] === "number" ? Number(style[name]) : ""}
      placeholder={
        name === "offsetX" || name === "offsetY"
          ? String(fallback)
          : say("מהערכה", "Theme default")
      }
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
        )
          return false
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
      className="studio-element-inspector"
      data-testid="studio-element-inspector"
      data-selected-element={id ?? ""}
    >
      <div className="studio-inspector-heading">
        <div>
          <span className="studio-eyebrow">
            {say("עריכה על הבמה", "Edit on stage")}
          </span>
          <h3>{label}</h3>
        </div>
        {id && (
          <button
            type="button"
            aria-label={say("ביטול בחירה", "Clear selection")}
            onClick={() => selectElement(null)}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {!id && (
        <p className="studio-inspector-help">
          <MousePointer2 size={17} />
          {say(
            "בחרו רכיב בבמה כדי לערוך אותו. לחיצה כפולה או Enter לעריכת טקסט ומספרים.",
            "Select an element on stage. Double-click or Enter to edit text and numbers.",
          )}
        </p>
      )}
      {id && (
        <>
          <div
            className="studio-property-tabs"
            role="tablist"
            aria-label={say("מאפייני הרכיב", "Element properties")}
          >
            {(
              [
                ["content", say("תוכן", "Content")],
                ["design", say("עיצוב", "Design")],
                ["layout", say("מיקום", "Layout")],
              ] as const
            ).map(([key, text]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {text}
              </button>
            ))}
          </div>
          <section
            className="studio-property-section"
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
                    type={
                      field.type === "url"
                        ? "url"
                        : field.type === "number"
                          ? "number"
                          : "text"
                    }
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
                          if (value) value.time = event.target.checked ? 20 : -1
                        })
                      }
                    />
                    {say("הגבלת זמן לתשובה", "Limit answer time")}
                  </label>
                )}
                {id === "timer" && (
                  <p className="studio-inspector-note">
                    {say(
                      "זהו משך הזמן שיישמר במשחק. הזמן הנותר בזמן משחק מחושב אוטומטית.",
                      "This duration is saved with the game. Remaining play time is calculated automatically.",
                    )}
                  </p>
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
                            if (!q) return
                            const index = Number(id.split(":")[1])
                            q.solutions =
                              q.type === "multi"
                                ? event.target.checked
                                  ? Array.from(
                                      new Set([...(q.solutions ?? []), index]),
                                    )
                                  : (q.solutions?.filter(
                                      (value) => value !== index,
                                    ) ?? [])
                                : event.target.checked
                                  ? [index]
                                  : []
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
                {!field && id !== "answers" && (
                  <p className="studio-inspector-note">
                    {id === "results" || id === "leaderboard"
                      ? say(
                          "הנתונים כאן הם תצוגה מקדימה. במשחק, הניקוד והאחוזים מחושבים מתשובות המשתתפים. אפשר לעצב את הרכיב בלשוניות הבאות.",
                          "Preview data. In a live game, scores and percentages come from participant responses. Use the next tabs to style this element.",
                        )
                      : say(
                          "העיצוב והמיקום זמינים כאן. המדיה, האפקטים והשכבות זמינים בהגדרות המסך למטה.",
                          "Design and layout are available here. Media, effects and layers are available in the screen settings below.",
                        )}
                  </p>
                )}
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
                    hint={
                      style.color
                        ? undefined
                        : say(
                            "מהערכה · בחירת צבע תיצור התאמה",
                            "Theme default · choose a color to customize",
                          )
                    }
                    onCommit={(value) => appearance({ color: value })}
                  />
                  <DraftField
                    label={say("צבע משטח", "Surface color")}
                    type="color"
                    value={style.backgroundColor ?? "#30244a"}
                    hint={
                      style.backgroundColor
                        ? undefined
                        : say(
                            "מהערכה · בחירת צבע תיצור התאמה",
                            "Theme default · choose a color to customize",
                          )
                    }
                    onCommit={(value) => appearance({ backgroundColor: value })}
                  />
                </div>
                <div className="studio-property-grid">
                  {numberStyle(
                    "fontSize",
                    say("גודל טקסט", "Font size"),
                    32,
                    10,
                    180,
                  )}
                  {numberStyle(
                    "borderRadius",
                    say("עיגול פינות", "Corner radius"),
                    8,
                    0,
                    80,
                  )}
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
                {numberStyle(
                  "opacity",
                  say("אטימות", "Opacity"),
                  1,
                  0.1,
                  1,
                  0.05,
                )}
              </>
            )}
            {tab === "layout" && (
              <>
                <p className="studio-inspector-note">
                  {say(
                    "הפריסה האוטומטית של הערכה נשמרת. ההזזה היא ביחס למיקום הרכיב; בדקו גם במסך צר.",
                    "The theme retains its automatic layout. Offsets adjust this element from its normal position; check narrow screens too.",
                  )}
                </p>
                <div className="studio-property-grid">
                  {numberStyle(
                    "offsetX",
                    say("הזזה אופקית (%)", "Horizontal offset (%)"),
                    0,
                    -40,
                    40,
                  )}
                  {numberStyle(
                    "offsetY",
                    say("הזזה אנכית (%)", "Vertical offset (%)"),
                    0,
                    -40,
                    40,
                  )}
                </div>
                {numberStyle(
                  "width",
                  say("רוחב (%)", "Width (%)"),
                  100,
                  10,
                  100,
                )}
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
      <details className="studio-layer-list" open={!id}>
        <summary>
          <Layers size={15} />
          {say("רכיבים ושכבות", "Elements and layers")}
          <span>{candidates.length}</span>
        </summary>
        <div role="list" aria-label={say("רכיבי המסך", "Screen elements")}>
          {candidates.map((element) => (
            <button
              key={element}
              type="button"
              aria-pressed={id === element}
              onClick={() => selectElement(element)}
            >
              <span>{studioElementLabel(element, he)}</span>
              {!canvasElements.includes(element) && (
                <small>{say("הגדרה / שלב אחר", "Setting / other phase")}</small>
              )}
            </button>
          ))}
        </div>
      </details>
      <details className="studio-full-settings" open={!id}>
        <summary>
          <Settings2 size={15} />
          {say("כל הגדרות המסך", "All screen settings")}
        </summary>
        {children}
      </details>
    </div>
  )
}
