import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import {
  StudioElementSelectionProvider,
  type StudioElementSelection,
} from "@razzia/extensions/presentation"
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import type { ThemeEditableElement } from "@razzia/extensions/core"
import { Check, Pencil, RotateCcw, X } from "lucide-react"
import { useInstalledThemeCatalog } from "./installed-theme-catalog"
import { useStudioEditor } from "./studio-editor-context"
import {
  applyStudioElementStyle,
  setStudioElementValue,
  studioElementField,
  studioElementLabel,
  studioThemeElement,
} from "./studio-element-model"
import "./studio-authoring.css"

interface Box {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

export function StudioPreviewAdmission({
  admission,
  children,
}: {
  admission: { status: "ready" | "loading" | "unavailable"; reason?: string }
  children: ReactNode
}) {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")

  const loadingLabel = he ? "טוענים את ערכת הנושא…" : "Loading the theme…"
  const unavailableLabel = he
    ? "ערכת הנושא אינה זמינה לתצוגה"
    : "This theme is unavailable for preview"

  if (admission.status === "ready") {
    return <>{children}</>
  }

  return (
    <div
      className="studio-preview-admission"
      data-preview-admission={admission.status}
      data-preview-reason={admission.reason}
      role={admission.status === "loading" ? "status" : "alert"}
    >
      <strong>
        {admission.status === "loading" ? loadingLabel : unavailableLabel}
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

export function StudioCanvasEditor({
  children,
  disabled = false,
  editableElements,
}: {
  children: ReactNode
  disabled?: boolean
  editableElements?: readonly ThemeEditableElement[]
}) {
  const { i18n } = useTranslation()
  const he = i18n.language.startsWith("he")
  const registry = useInstalledThemeCatalog()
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
  const enabled = !disabled
  const showSelection = enabled && canvasEditing
  const root = useRef<HTMLDivElement>(null)
  const renderRoot = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [hover, setHover] = useState<{ id: string; box: Box } | null>(null)
  const [draft, setDraft] = useState<{
    id: string
    value: string
    error: boolean
  } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const cancelBlur = useRef(false)
  const remoteElements = useRef(new Map<string, Box>())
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
          viewportWidth: bounds.width,
          viewportHeight: bounds.height,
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
          .flatMap((node) => {
            const id = node.dataset.studioElement

            return id ? [id] : []
          })
          .concat([...remoteElements.current.keys()]),
      ),
    )
    setCanvasElements(ids)
    const node = selectedNode(selectedElement)
    const remote = selectedElement
      ? (remoteElements.current.get(selectedElement) ?? null)
      : null
    const next = node ? measure(node) : remote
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
    schedule()
    const observer = new MutationObserver(schedule)
    const resized = new ResizeObserver(schedule)

    if (renderRoot.current) {
      observer.observe(renderRoot.current, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["data-studio-element", "class", "style"],
      })
    }

    if (root.current) {
      resized.observe(root.current)
    }

    window.addEventListener("resize", schedule)

    return () => {
      observer.disconnect()
      resized.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", schedule)
    }
  }, [refresh])
  useLayoutEffect(() => {
    remoteElements.current.clear()
  }, [selectedTimelineId, enabled])
  const resetKey = JSON.stringify([selectedTimelineId, enabled])
  const [previousResetKey, setPreviousResetKey] = useState(resetKey)

  if (resetKey !== previousResetKey) {
    setPreviousResetKey(resetKey)
    setDraft(null)
    setHover(null)
    setMenu(null)
  }

  const startEdit = (elementId = selectedElement) => {
    const snapshot = captureStudioSnapshot()
    const field =
      snapshot && elementId ? studioElementField(snapshot, elementId) : null
    cancelBlur.current = false

    if (
      field &&
      elementId &&
      !(field.type === "number" && Number(field.value) < 0)
    ) {
      setDraft({
        id: elementId,
        value: String(field.value),
        error: false,
      })
    } else if (elementId?.startsWith("theme:")) {
      selectElement(elementId)
    }
  }
  const commit = (restoreFocus = true) => {
    if (cancelBlur.current) {
      cancelBlur.current = false

      return
    }

    if (!draft) {
      return
    }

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

    if (restoreFocus) {
      root.current?.focus({ preventScroll: true })
    }
  }
  const cancel = () => {
    cancelBlur.current = true
    setDraft(null)
    root.current?.focus({ preventScroll: true })
  }
  const remoteSelection: StudioElementSelection = {
    editing: enabled,
    onSelectElement: (id, rect, action = "select") => {
      if (!enabled) {
        return
      }

      if (action === "leave") {
        setHover(null)

        return
      }

      const bounds = root.current?.getBoundingClientRect()
      const next =
        bounds && rect && rect.width > 0 && rect.height > 0
          ? {
              x: rect.x - bounds.left,
              y: rect.y - bounds.top,
              width: rect.width,
              height: rect.height,
              viewportWidth: bounds.width,
              viewportHeight: bounds.height,
            }
          : null

      if (next) {
        remoteElements.current.set(id, next)
      }

      if (action === "measure") {
        if (id === selectedElement) {
          setBox(next)
        }

        return
      }

      if (action === "hover") {
        setHover(next ? { id, box: next } : null)

        return
      }

      selectElement(id)
      setBox(next)
      setMenu(
        action === "menu" && next
          ? {
              x: Math.max(
                0,
                Math.min(next.x + next.width / 2, next.viewportWidth - 180),
              ),
              y: Math.max(
                0,
                Math.min(next.y + next.height / 2, next.viewportHeight - 120),
              ),
            }
          : null,
      )
      root.current?.focus({ preventScroll: true })
      refresh()

      if (action === "edit") {
        startEdit(id)
      }
    },
  }
  const hit = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<HTMLElement>("[data-studio-element]")
      : null
  const snapshot = useMemo(
    () => captureStudioSnapshot(),
    [captureStudioSnapshot],
  )
  const field =
    snapshot && draft ? studioElementField(snapshot, draft.id) : null
  const elementLabel = (id: string) =>
    studioElementLabel(
      id,
      he,
      snapshot
        ? studioThemeElement(snapshot, id, {
            registry,
            policy: editableElements,
          })
        : undefined,
    )
  const label = selectedElement ? elementLabel(selectedElement) : ""
  const secondsLabel = he ? "שניות" : "seconds"
  const newlineLabel = he
    ? "Shift+Enter לשורה חדשה"
    : "Shift+Enter for a new line"
  const editorStyle = box
    ? {
        left: Math.max(8, Math.min(box.x, box.viewportWidth - 180)),
        top: Math.max(8, box.y),
        width: Math.min(Math.max(box.width, 180), box.viewportWidth - 16),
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
        ) {
          return
        }

        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "z"
        ) {
          event.preventDefault()

          if (event.shiftKey) {
            redo()
          } else {
            undo()
          }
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
      }}
    >
      <div
        ref={renderRoot}
        className="studio-canvas-rendered"
        onPointerDownCapture={(event) => {
          if (!enabled) {
            return
          }

          const node = hit(event.target)
          const id = node?.dataset.studioElement ?? "background"
          event.preventDefault()
          event.stopPropagation()
          selectElement(id)
          setMenu(null)
          root.current?.focus({ preventScroll: true })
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
          if (!enabled) {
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
        onPointerLeave={() => setHover(null)}
        onContextMenu={(event) => {
          if (enabled && root.current) {
            event.preventDefault()
            const node = hit(event.target)
            selectElement(node?.dataset.studioElement ?? "background")
            const bounds = root.current.getBoundingClientRect()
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
        <StudioElementSelectionProvider value={remoteSelection}>
          {children}
        </StudioElementSelectionProvider>
      </div>
      {showSelection && hover && hover.id !== selectedElement && (
        <div
          className="studio-element-outline is-hover"
          style={{
            left: hover.box.x,
            top: hover.box.y,
            width: hover.box.width,
            height: hover.box.height,
          }}
        >
          <span>{elementLabel(hover.id)}</span>
        </div>
      )}
      {showSelection && box && selectedElement && (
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
      {showSelection &&
        selectedElement &&
        selectedElement !== "background" &&
        box &&
        !draft && (
          <div
            className="studio-selection-actions"
            style={{
              left: Math.max(8, Math.min(box.x, box.viewportWidth - 120)),
              top: Math.max(
                8,
                Math.min(box.y + box.height + 6, box.viewportHeight - 42),
              ),
            }}
          >
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              title={he ? "עריכה" : "Edit"}
              aria-label={he ? "עריכת הרכיב" : "Edit element"}
              onClick={() => startEdit()}
            >
              <Pencil size={15} />
            </TadazzButton>
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              aria-label={he ? "ביטול בחירה" : "Clear selection"}
              onClick={() => selectElement(null)}
            >
              <X size={15} />
            </TadazzButton>
          </div>
        )}
      {showSelection && draft && field && (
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
                if (event.nativeEvent.isComposing) {
                  return
                }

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
                if (event.nativeEvent.isComposing) {
                  return
                }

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
            <span>{field.type === "number" ? secondsLabel : newlineLabel}</span>
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => commit()}
              aria-label={he ? "שמירת שינוי" : "Apply edit"}
            >
              <Check size={16} />
            </TadazzButton>
            <TadazzButton
              variant="unstyled"
              classNameContent="contents"
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onClick={cancel}
              aria-label={he ? "ביטול שינוי" : "Cancel edit"}
            >
              <X size={16} />
            </TadazzButton>
          </div>
        </div>
      )}
      {showSelection && menu && (
        <div
          className="studio-element-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            role="menuitem"
            onClick={() => {
              startEdit()
              setMenu(null)
            }}
          >
            <Pencil size={14} />
            {he ? "עריכת הרכיב" : "Edit element"}
          </TadazzButton>
          <TadazzButton
            variant="unstyled"
            classNameContent="contents"
            type="button"
            role="menuitem"
            onClick={() => {
              if (selectedElement) {
                editStudioContent((value) =>
                  applyStudioElementStyle(value, {
                    id: selectedElement,
                    patch: null,
                    scope: "card",
                    registry,
                    policy: editableElements,
                  }),
                )
              }

              setMenu(null)
            }}
          >
            <RotateCcw size={14} />
            {he ? "איפוס עיצוב מקומי" : "Reset local design"}
          </TadazzButton>
        </div>
      )}
    </div>
  )
}
