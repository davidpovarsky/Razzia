import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import {
  Check,
  Eye,
  MousePointer2,
  Move,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react"
import { useStudioEditor } from "./studio-editor-context"
import {
  applyStudioElementStyle,
  setStudioElementValue,
  studioElementField,
  studioElementLabel,
  studioElementStyle,
} from "./studio-element-model"
import "./studio-authoring.css"

type Box = { x: number; y: number; width: number; height: number }

export function StudioPreviewAdmission({
  admission,
  children,
}: {
  admission: { status: "ready" | "loading" | "unavailable"; reason?: string }
  children: ReactNode
}) {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  if (admission.status === "ready") return <>{children}</>
  return (
    <div
      className="studio-preview-admission"
      data-preview-admission={admission.status}
      data-preview-reason={admission.reason}
      role={admission.status === "loading" ? "status" : "alert"}
    >
      <strong>
        {admission.status === "loading"
          ? he
            ? "טוענים את ערכת הנושא…"
            : "Loading the theme…"
          : he
            ? "ערכת הנושא אינה זמינה לתצוגה"
            : "This theme is unavailable for preview"}
      </strong>
      {admission.status === "unavailable" && (
        <p>
          {he
            ? "אפשר להמשיך לערוך את התוכן וההגדרות. בדקו שהערכה מותקנת ושהגרסה הנבחרת זמינה בחשבון."
            : "You can continue editing content and settings. Check that the theme is installed and the selected version is available in this account."}
        </p>
      )}
    </div>
  )
}

export function StudioCanvasToolbar() {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  const { canvasEditing, setCanvasEditing } = useStudioEditor()
  return (
    <div
      className="studio-canvas-tools"
      role="group"
      aria-label={he ? "מצב הבמה" : "Stage mode"}
    >
      <div className="studio-mode-switch">
        <button
          type="button"
          aria-pressed={canvasEditing}
          onClick={() => setCanvasEditing(true)}
        >
          <MousePointer2 size={14} />
          {he ? "עריכה" : "Edit"}
        </button>
        <button
          type="button"
          aria-pressed={!canvasEditing}
          onClick={() => setCanvasEditing(false)}
        >
          <Eye size={14} />
          {he ? "תצוגה" : "Preview"}
        </button>
      </div>
      <span>
        {canvasEditing
          ? he
            ? "לחיצה לבחירה · לחיצה כפולה לעריכה"
            : "Click to select · double-click to edit"
          : he
            ? "תצוגת המשחק · חזרו לעריכה לשינוי רכיבים"
            : "Game preview · return to Edit to change elements"}
      </span>
    </div>
  )
}

export function StudioCanvasEditor({
  children,
  disabled = false,
}: {
  children: ReactNode
  disabled?: boolean
}) {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  const {
    selectedElement,
    selectedTimelineId,
    selectElement,
    canvasEditing,
    setCanvasElements,
    captureStudioSnapshot,
    editStudioContent,
    undo,
    redo,
  } = useStudioEditor()
  const enabled = canvasEditing && !disabled
  const root = useRef<HTMLDivElement>(null)
  const renderRoot = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [hover, setHover] = useState<{ id: string; box: Box } | null>(null)
  const [draft, setDraft] = useState<{
    id: string
    value: string
    error: boolean
  } | null>(null)
  const [moving, setMoving] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{
    x: number
    y: number
    offsetX: number
    offsetY: number
    width: number
    height: number
    node: HTMLElement
    nextX: number
    nextY: number
  } | null>(null)
  const cancelBlur = useRef(false)
  const selectedNode = useCallback(
    (id: string | null) =>
      id
        ? (Array.from(
            renderRoot.current?.querySelectorAll<HTMLElement>(
              "[data-studio-element]",
            ) ?? [],
          ).find(
            (node) =>
              node.dataset.studioElement === id &&
              node.getBoundingClientRect().width > 0,
          ) ?? null)
        : null,
    [],
  )
  const measure = useCallback((node: HTMLElement): Box | null => {
    const bounds = root.current?.getBoundingClientRect()
    const r = node.getBoundingClientRect()
    return bounds && r.width && r.height
      ? {
          x: r.left - bounds.left,
          y: r.top - bounds.top,
          width: r.width,
          height: r.height,
        }
      : null
  }, [])
  const refresh = useCallback(() => {
    const ids = Array.from(
      new Set(
        Array.from(
          renderRoot.current?.querySelectorAll<HTMLElement>(
            "[data-studio-element]",
          ) ?? [],
        )
          .map((node) => node.dataset.studioElement!)
          .filter(Boolean),
      ),
    )
    setCanvasElements(ids)
    const node = selectedNode(selectedElement)
    const next = node ? measure(node) : null
    setBox((previous) =>
      JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
    )
  }, [setCanvasElements, selectedNode, selectedElement, measure])
  useLayoutEffect(() => {
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(refresh)
    }
    refresh()
    const observer = new MutationObserver(schedule)
    const resized = new ResizeObserver(schedule)
    if (renderRoot.current)
      observer.observe(renderRoot.current, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["data-studio-element", "class", "style"],
      })
    if (root.current) resized.observe(root.current)
    window.addEventListener("resize", schedule)
    return () => {
      observer.disconnect()
      resized.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", schedule)
    }
  }, [refresh])
  useEffect(() => {
    setDraft(null)
    setHover(null)
    setMenu(null)
    setMoving(false)
  }, [selectedTimelineId, enabled])
  const startEdit = () => {
    const snapshot = captureStudioSnapshot()
    const field =
      snapshot && selectedElement
        ? studioElementField(snapshot, selectedElement)
        : null
    cancelBlur.current = false
    if (
      field &&
      selectedElement &&
      !(field.type === "number" && Number(field.value) < 0)
    )
      setDraft({
        id: selectedElement,
        value: String(field.value),
        error: false,
      })
  }
  const commit = (restoreFocus = true) => {
    if (cancelBlur.current) {
      cancelBlur.current = false
      return
    }
    if (!draft) return
    const snapshot = captureStudioSnapshot()
    if (
      !snapshot ||
      !setStudioElementValue(structuredClone(snapshot), draft.id, draft.value)
    ) {
      setDraft({ ...draft, error: true })
      return
    }
    // Focusing the canvas can synchronously blur the still-mounted input.
    // Consume that blur before recording a second history transaction.
    cancelBlur.current = true
    editStudioContent((value) => {
      setStudioElementValue(value, draft.id, draft.value)
    })
    setDraft(null)
    if (restoreFocus) root.current?.focus({ preventScroll: true })
  }
  const cancel = () => {
    cancelBlur.current = true
    setDraft(null)
    root.current?.focus({ preventScroll: true })
  }
  const hit = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<HTMLElement>("[data-studio-element]")
      : null
  const snapshot = useMemo(captureStudioSnapshot, [captureStudioSnapshot])
  const field =
    snapshot && draft ? studioElementField(snapshot, draft.id) : null
  const label = selectedElement ? studioElementLabel(selectedElement, he) : ""
  const editorStyle = box
    ? {
        left: Math.max(
          8,
          Math.min(box.x, (root.current?.clientWidth ?? 500) - 180),
        ),
        top: Math.max(8, box.y),
        width: Math.min(
          Math.max(box.width, 180),
          (root.current?.clientWidth ?? 500) - 16,
        ),
      }
    : { left: 16, top: 48, width: "min(400px, 90%)" }
  return (
    <div
      ref={root}
      className="studio-canvas-editor"
      data-testid="studio-canvas-editor"
      data-editing={enabled}
      tabIndex={0}
      aria-label={he ? "במה ניתנת לעריכה" : "Editable stage"}
      onKeyDown={(event) => {
        if (
          !enabled ||
          (event.target as Element).closest(
            "[data-studio-inline],button,input,textarea,select,a,[contenteditable=true],[role=menuitem]",
          )
        )
          return
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "z"
        ) {
          event.preventDefault()
          event.shiftKey ? redo() : undo()
        }
        if (event.key === "Escape") {
          event.preventDefault()
          selectElement(null)
          setMenu(null)
        }
        if (event.key === "Enter" && selectedElement) {
          event.preventDefault()
          startEdit()
        }
        if (
          moving &&
          selectedElement &&
          ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
            event.key,
          )
        ) {
          event.preventDefault()
          const step = event.shiftKey ? 5 : 1
          editStudioContent((value) => {
            const style = studioElementStyle(value, selectedElement)
            applyStudioElementStyle(
              value,
              selectedElement,
              {
                offsetX: Math.max(
                  -40,
                  Math.min(
                    40,
                    (style.offsetX ?? 0) +
                      (event.key === "ArrowRight"
                        ? step
                        : event.key === "ArrowLeft"
                          ? -step
                          : 0),
                  ),
                ),
                offsetY: Math.max(
                  -40,
                  Math.min(
                    40,
                    (style.offsetY ?? 0) +
                      (event.key === "ArrowDown"
                        ? step
                        : event.key === "ArrowUp"
                          ? -step
                          : 0),
                  ),
                ),
              },
              "card",
            )
          })
        }
      }}
    >
      <div
        ref={renderRoot}
        className="studio-canvas-rendered"
        onPointerDownCapture={(event) => {
          if (!enabled) return
          const node = hit(event.target)
          const id = node?.dataset.studioElement ?? "background"
          event.preventDefault()
          event.stopPropagation()
          selectElement(id)
          setMenu(null)
          root.current?.focus({ preventScroll: true })
          if (moving && node && snapshot) {
            const style = studioElementStyle(snapshot, id),
              r = node.getBoundingClientRect()
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              offsetX: style.offsetX ?? 0,
              offsetY: style.offsetY ?? 0,
              width: r.width,
              height: r.height,
              node,
              nextX: style.offsetX ?? 0,
              nextY: style.offsetY ?? 0,
            }
            event.currentTarget.setPointerCapture(event.pointerId)
          }
        }}
        onClickCapture={(event) => {
          if (enabled) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onDoubleClickCapture={(event) => {
          if (enabled) {
            event.preventDefault()
            event.stopPropagation()
            startEdit()
          }
        }}
        onPointerMove={(event) => {
          if (!enabled) return
          if (drag.current) {
            const d = drag.current
            d.nextX = Math.max(
              -40,
              Math.min(
                40,
                d.offsetX +
                  ((event.clientX - d.x) / Math.max(1, d.width)) * 100,
              ),
            )
            d.nextY = Math.max(
              -40,
              Math.min(
                40,
                d.offsetY +
                  ((event.clientY - d.y) / Math.max(1, d.height)) * 100,
              ),
            )
            d.node.style.setProperty(
              "translate",
              `${d.nextX}% ${d.nextY}%`,
              "important",
            )
            setBox(measure(d.node))
            return
          }
          const node = hit(event.target)
          const bounds = node && measure(node)
          setHover(
            node && bounds && node.dataset.studioElement
              ? { id: node.dataset.studioElement, box: bounds }
              : null,
          )
        }}
        onPointerUp={(event) => {
          if (!drag.current || !selectedElement) return
          const d = drag.current
          drag.current = null
          d.node.style.removeProperty("translate")
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
          editStudioContent((value) =>
            applyStudioElementStyle(
              value,
              selectedElement,
              { offsetX: Math.round(d.nextX), offsetY: Math.round(d.nextY) },
              "card",
            ),
          )
        }}
        onPointerCancel={() => {
          drag.current?.node.style.removeProperty("translate")
          drag.current = null
          refresh()
        }}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(event) => {
          if (enabled) {
            event.preventDefault()
            const node = hit(event.target)
            selectElement(node?.dataset.studioElement ?? "background")
            const bounds = root.current!.getBoundingClientRect()
            setMenu({
              x: Math.max(
                0,
                Math.min(event.clientX - bounds.left, bounds.width - 180),
              ),
              y: Math.max(
                0,
                Math.min(event.clientY - bounds.top, bounds.height - 120),
              ),
            })
          }
        }}
      >
        {children}
      </div>
      {enabled && hover && hover.id !== selectedElement && (
        <div
          className="studio-element-outline is-hover"
          style={{
            left: hover.box.x,
            top: hover.box.y,
            width: hover.box.width,
            height: hover.box.height,
          }}
        >
          <span>{studioElementLabel(hover.id, he)}</span>
        </div>
      )}
      {enabled && box && selectedElement && (
        <div
          className="studio-element-outline is-selected"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          }}
        >
          <span>{label}</span>
        </div>
      )}
      {enabled && selectedElement && !draft && (
        <div className="studio-selection-actions">
          <span>{label}</span>
          <button
            type="button"
            title={he ? "עריכה" : "Edit"}
            aria-label={he ? "עריכת הרכיב" : "Edit element"}
            onClick={startEdit}
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            aria-pressed={moving}
            title={he ? "הזזה בגרירה או בחצים" : "Move with drag or arrow keys"}
            aria-label={he ? "מצב הזזת רכיב" : "Move element mode"}
            onClick={() => {
              setMoving(!moving)
              root.current?.focus()
            }}
          >
            <Move size={15} />
          </button>
          <button
            type="button"
            aria-label={he ? "ביטול בחירה" : "Clear selection"}
            onClick={() => selectElement(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {enabled && draft && field && (
        <div
          className="studio-inline-editor"
          data-studio-inline
          style={editorStyle}
        >
          {field.type === "text" ? (
            <textarea
              autoFocus
              aria-label={label}
              value={draft.value}
              maxLength={field.maxLength}
              rows={3}
              onChange={(event) =>
                setDraft({ ...draft, value: event.target.value, error: false })
              }
              onBlur={() => commit(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === "Escape") {
                  event.stopPropagation()
                  cancel()
                } else if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault()
                  commit()
                }
              }}
            />
          ) : (
            <input
              autoFocus
              aria-label={label}
              type={field.type === "number" ? "number" : "url"}
              value={draft.value}
              min={field.min}
              max={field.max}
              step={field.step}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) =>
                setDraft({ ...draft, value: event.target.value, error: false })
              }
              onBlur={() => commit(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === "Escape") {
                  event.stopPropagation()
                  cancel()
                } else if (event.key === "Enter") {
                  event.preventDefault()
                  commit()
                }
              }}
            />
          )}
          {draft.error && (
            <p role="alert">
              {he
                ? "הערך אינו תקין. בדקו את הטווח לפני שמירה."
                : "Invalid value. Check the allowed range before saving."}
            </p>
          )}
          <div>
            <span>
              {field.type === "number"
                ? he
                  ? "שניות"
                  : "seconds"
                : he
                  ? "Shift+Enter לשורה חדשה"
                  : "Shift+Enter for a new line"}
            </span>
            <button
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => commit()}
              aria-label={he ? "שמירת שינוי" : "Apply edit"}
            >
              <Check size={16} />
            </button>
            <button
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onClick={cancel}
              aria-label={he ? "ביטול שינוי" : "Cancel edit"}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
      {enabled && menu && (
        <div
          className="studio-element-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              startEdit()
              setMenu(null)
            }}
          >
            <Pencil size={14} />
            {he ? "עריכת הרכיב" : "Edit element"}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (selectedElement)
                editStudioContent((value) =>
                  applyStudioElementStyle(value, selectedElement, null, "card"),
                )
              setMenu(null)
            }}
          >
            <RotateCcw size={14} />
            {he ? "איפוס עיצוב מקומי" : "Reset local design"}
          </button>
        </div>
      )}
    </div>
  )
}
