import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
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
import {
  isQuizExtrasV2,
  themeElementEffectLabel,
  type ThemeElementStyle,
  type ThemeEditableElement,
} from "@razzia/extensions/core"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import { useInstalledThemeCatalog } from "./installed-theme-catalog"
import { useStudioEditor } from "./studio-editor-context"
import {
  applyStudioElementStyle,
  selectedStudioCard,
  supportsSceneSubtitle,
  setStudioElementValue,
  studioElementField,
  studioElementLabel,
  studioElementStyle,
  studioThemeElement,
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

export function StudioElementInspector({
  children,
  editableElements,
}: {
  children: ReactNode
  editableElements?: readonly ThemeEditableElement[]
}) {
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
  const registry = useInstalledThemeCatalog()
  const [mediaOpen, setMediaOpen] = useState(false)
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
    setMediaOpen(false)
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
  const declaration = id
    ? studioThemeElement(snapshot, id, {
        registry,
        policy: editableElements,
      })
    : undefined
  const style = id ? studioElementStyle(snapshot, id, declaration) : {}
  const dynamic = Boolean(declaration)
  const unavailable = Boolean(id?.startsWith("theme:") && !declaration)
  const allowed = (property: keyof ThemeElementStyle) =>
    !id?.startsWith("theme:") ||
    Boolean(declaration?.properties.includes(property))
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
      ...(scene && supportsSceneSubtitle(scene) ? ["subtitle"] : []),
      ...(scene?.kind === "transition" ? ["subtitle"] : []),
      ...(scene && (scene.kind === "countdown" || "durationMs" in scene)
        ? ["timer"]
        : []),
      ...(scene && "mediaUrl" in scene ? ["media"] : []),
      ...canvasElements.filter(
        (element) =>
          !element.startsWith("theme:") ||
          studioThemeElement(snapshot, element, {
            registry,
            policy: editableElements,
          }),
      ),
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
      applyStudioElementStyle(draft, {
        id,
        patch,
        scope,
        selectedIds,
        registry,
        policy: editableElements,
      }),
    )
  }
  const numberStyle = ({
    name,
    label,
    min,
    max,
    step = 1,
  }: {
    name:
      | "fontSize"
      | "borderRadius"
      | "opacity"
      | "rotation"
      | "width"
      | "offsetX"
      | "offsetY"
      | "effectDurationMs"
    label: string
    min: number
    max: number
    step?: number
  }) =>
    allowed(name) ? (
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
    ) : null
  const label = id
    ? studioElementLabel(id, he, declaration)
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
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            aria-label={say("ביטול בחירה", "Clear selection")}
            onClick={() => selectElement(null)}
          >
            <X size={16} />
          </TadazzButton>
        </div>
      )}
      {id && !unavailable && (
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
                <TadazzButton
                  variant="unstyled"
                  classNameContent="contents"
                  key={key}
                  type="button"
                  role="tab"
                  data-studio-help-inspector-tab={key}
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                >
                  {text}
                </TadazzButton>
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
            {tab === "design" && dynamic && (
              <>
                {allowed("imageUrl") && (
                  <>
                    <TadazzButton
                      variant="unstyled"
                      classNameContent="contents"
                      type="button"
                      className="studio-reset-element"
                      onClick={() => setMediaOpen(true)}
                    >
                      {say("החלפת תמונה", "Replace image")}
                    </TadazzButton>
                    {style.imageUrl && (
                      <img
                        src={style.imageUrl}
                        alt=""
                        style={{
                          maxWidth: "100%",
                          maxHeight: 100,
                          objectFit: "contain",
                        }}
                      />
                    )}
                    <MediaLibrary
                      open={mediaOpen}
                      onOpenChange={setMediaOpen}
                      acceptType="image"
                      onSelect={(item) => {
                        appearance({ imageUrl: item.url })
                        setMediaOpen(false)
                      }}
                    />
                  </>
                )}
                {allowed("effect") && (
                  <label className="studio-property-field">
                    <span>{say("אפקט", "Effect")}</span>
                    <select
                      value={
                        style.effect &&
                        declaration?.effects?.includes(style.effect)
                          ? style.effect
                          : ""
                      }
                      aria-label={say("אפקט", "Effect")}
                      onChange={(event) =>
                        appearance({
                          effect: event.target.value,
                        })
                      }
                    >
                      <option value="" disabled>
                        {say("מהערכה", "Theme default")}
                      </option>
                      {declaration?.effects?.map((effect) => (
                        <option key={effect} value={effect}>
                          {themeElementEffectLabel(effect, he, declaration)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {numberStyle({
                  name: "effectDurationMs",
                  label: say("משך אפקט (מילישניות)", "Effect duration (ms)"),
                  min: 250,
                  max: 10000,
                  step: 50,
                })}
                {allowed("hidden") && (
                  <label className="studio-property-toggle">
                    <input
                      type="checkbox"
                      checked={!style.hidden}
                      onChange={(event) =>
                        appearance({ hidden: !event.target.checked })
                      }
                    />
                    {say("הצג רכיב", "Show element")}
                  </label>
                )}
                {numberStyle({
                  name: "rotation",
                  label: say("סיבוב", "Rotation"),
                  min: -180,
                  max: 180,
                })}
                {numberStyle({
                  name: "width",
                  label: say("רוחב (%)", "Width (%)"),
                  min: 10,
                  max: 100,
                })}
                {numberStyle({
                  name: "offsetX",
                  label: say("מיקום אופקי", "Horizontal offset"),
                  min: -40,
                  max: 40,
                })}
                {numberStyle({
                  name: "offsetY",
                  label: say("מיקום אנכי", "Vertical offset"),
                  min: -40,
                  max: 40,
                })}
                {numberStyle({
                  name: "opacity",
                  label: say("אטימות", "Opacity"),
                  min: 0.1,
                  max: 1,
                  step: 0.05,
                })}
              </>
            )}
            {tab === "design" &&
              (!dynamic ||
                [
                  "color",
                  "backgroundColor",
                  "fontSize",
                  "borderRadius",
                  "fontWeight",
                  "textAlign",
                ].some((property) =>
                  declaration?.properties.includes(
                    property as keyof ThemeElementStyle,
                  ),
                )) && (
                <>
                  <div className="studio-property-grid">
                    {allowed("color") && (
                      <DraftField
                        label={say("צבע טקסט", "Text color")}
                        type="color"
                        value={style.color ?? "#ffffff"}
                        onCommit={(value) => appearance({ color: value })}
                      />
                    )}
                    {allowed("backgroundColor") && (
                      <DraftField
                        label={say("צבע משטח", "Surface color")}
                        type="color"
                        value={style.backgroundColor ?? "#30244a"}
                        onCommit={(value) =>
                          appearance({ backgroundColor: value })
                        }
                      />
                    )}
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
                    {allowed("fontWeight") && (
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
                    )}
                    {allowed("textAlign") && (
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
                          <option value="center">
                            {say("מרכז", "Center")}
                          </option>
                          <option value="end">{say("סוף", "End")}</option>
                        </select>
                      </label>
                    )}
                  </div>
                  {!dynamic &&
                    numberStyle({
                      name: "opacity",
                      label: say("אטימות", "Opacity"),
                      min: 0.1,
                      max: 1,
                      step: 0.05,
                    })}
                </>
              )}
            {tab !== "content" && (
              <TadazzButton
                variant="unstyled"
                classNameContent="contents"
                type="button"
                className="studio-reset-element"
                onClick={() => appearance(null)}
              >
                <RotateCcw size={14} />
                {say("איפוס לערכת הנושא", "Reset to theme defaults")}
              </TadazzButton>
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
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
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
              {studioElementLabel(
                element,
                he,
                studioThemeElement(snapshot, element, {
                  registry,
                  policy: editableElements,
                }),
              )}
            </TadazzButton>
          ))}
        </div>
      </details>
    </div>
  )
}
