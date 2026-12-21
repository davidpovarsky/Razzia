import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react"
import { PanelLeft, PanelRight, X } from "lucide-react"
import NativeButton from "../../../packages/web/src/components/Button"
import { Button } from "../platform-ui/button"
import "./editor-workspace.css"

export interface EditorWorkspacePanel {
  id: string
  label: string
  icon?: ReactNode
  content: ReactNode
  /** Optional destination for native editor content while its shell stays mounted. */
  contentRef?: Ref<HTMLDivElement>
  side?: "left" | "right"
  /** Keep one panel per side visible when the workspace has desktop space. */
  dock?: boolean
}

export interface EditorWorkspaceProps {
  children: ReactNode
  panels: readonly EditorWorkspacePanel[]
  toolbar?: ReactNode
  className?: string
  ariaLabel?: string
  defaultPanel?: string
  closeLabel?: string
  /** A deliberate selection request opens its inspector on compact layouts. */
  panelRequest?: { id: string; sequence: number }
}

/** Shared native-editor and MCP workspace. Closed panels retain their state. */
export function EditorWorkspace({
  children,
  panels,
  toolbar,
  className = "",
  ariaLabel,
  defaultPanel,
  closeLabel = "Close",
  panelRequest,
}: EditorWorkspaceProps) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const panelElements = useRef(new Map<string, HTMLElement>())
  const trigger = useRef<HTMLElement | null>(null)
  const focusFrame = useRef(0)
  const pendingCloseFocus = useRef<{
    target: HTMLElement | null
    previous: Element | null
    panel: HTMLElement | undefined
  } | null>(null)
  const handledRequest = useRef<string | null>(null)
  const [wide, setWide] = useState(false)
  const [active, setActive] = useState<string | null>(defaultPanel ?? null)
  const leftDockedPanelId = panels.find(
    (panel) => panel.dock && panel.side === "left",
  )?.id
  const rightDockedPanelId = panels.find(
    (panel) => panel.dock && (panel.side ?? "right") === "right",
  )?.id
  const docked = new Set<string>(
    wide
      ? [leftDockedPanelId, rightDockedPanelId].filter(
          (panelId): panelId is string => Boolean(panelId),
        )
      : [],
  )

  const modalPanel = active && !docked.has(active) ? active : null

  useLayoutEffect(() => {
    const element = root.current

    if (!element) {
      return
    }

    const update = () => {
      const nextWide = element.clientWidth >= 1100

      // A docked panel no longer needs a drawer selection. Clearing only that
      // selection prevents an unsolicited modal when the workspace narrows,
      // while explicitly opened non-docked drawers stay open across resizes.
      if (nextWide) {
        setActive((current) =>
          current === leftDockedPanelId || current === rightDockedPanelId
            ? null
            : current,
        )
      }

      setWide(nextWide)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    window.addEventListener("resize", update)

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [leftDockedPanelId, rightDockedPanelId])

  useEffect(() => {
    if (
      !panelRequest ||
      handledRequest.current ===
        `${panelRequest.id}:${panelRequest.sequence}` ||
      !panels.some((panel) => panel.id === panelRequest.id)
    ) {
      return
    }

    pendingCloseFocus.current = null
    cancelAnimationFrame(focusFrame.current)
    handledRequest.current = `${panelRequest.id}:${panelRequest.sequence}`
    const requestedPanel = panelElements.current.get(panelRequest.id)

    if (
      !requestedPanel?.contains(document.activeElement) &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      root.current?.contains(document.activeElement)
    ) {
      trigger.current = document.activeElement
    }

    const requestedDock = panels.some(
      (panel) => panel.id === panelRequest.id && panel.dock,
    )
    setActive(
      (root.current?.clientWidth ?? 0) >= 1100 && requestedDock
        ? null
        : panelRequest.id,
    )
  }, [panelRequest?.id, panelRequest?.sequence, panels])

  const close = () => {
    const returnTo = trigger.current?.isConnected
      ? trigger.current
      : (Array.from(
          root.current?.querySelectorAll<HTMLButtonElement>(
            ".editor-workspace-toggle",
          ) ?? [],
        ).find(
          (button) =>
            button.getAttribute("aria-controls") === `${id}-${active}`,
        ) ?? trigger.current)
    cancelAnimationFrame(focusFrame.current)
    const previous = document.activeElement
    const panel = active ? panelElements.current.get(active) : undefined
    // A rail toggle is not inert while its drawer is open. Move focus before
    // hiding the drawer, avoiding WebKit retaining focus on a hidden button.
    // Canvas triggers are inert until commit and use the deferred path below.

    if (returnTo?.isConnected && !returnTo.closest("[inert],[hidden]")) {
      returnTo.focus({ preventScroll: true })
    }

    pendingCloseFocus.current =
      document.activeElement === returnTo
        ? null
        : { target: returnTo, previous, panel }
    setActive(null)
  }

  useLayoutEffect(() => {
    const pending = pendingCloseFocus.current

    if (!pending || modalPanel) {
      return
    }

    pendingCloseFocus.current = null
    // Restore only after the closed state has committed. Never displace a
    // later explicit focus outside the dismissed drawer.
    cancelAnimationFrame(focusFrame.current)
    focusFrame.current = requestAnimationFrame(() => {
      const focused = document.activeElement

      if (
        (focused === pending.previous ||
          focused === document.body ||
          focused === document.documentElement ||
          focused === null ||
          pending.panel?.contains(focused)) &&
        pending.target?.isConnected &&
        !pending.target.closest("[inert],[hidden]")
      ) {
        pending.target.focus({ preventScroll: true })
      }
    })
  }, [modalPanel])

  useEffect(() => {
    if (!modalPanel) {
      return
    }

    const panel = panelElements.current.get(modalPanel)
    const previousFocus = document.activeElement
    cancelAnimationFrame(focusFrame.current)
    const frame = requestAnimationFrame(() => {
      const focused = document.activeElement
      const target = panel?.querySelector<HTMLButtonElement>(
        "[data-editor-drawer-close]",
      )

      // A delayed drawer callback must not replace a later explicit focus.
      if (
        (focused === previousFocus || focused === document.body) &&
        target?.isConnected &&
        !target.closest("[inert],[hidden]")
      ) {
        target.focus({ preventScroll: true })
      }
    })
    focusFrame.current = frame

    return () => cancelAnimationFrame(frame)
  }, [modalPanel])
  useEffect(() => () => cancelAnimationFrame(focusFrame.current), [])

  return (
    <div
      ref={root}
      className={`editor-workspace ${className}`}
      data-testid="editor-workspace"
      data-layout={wide ? "wide" : "compact"}
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        if (!modalPanel) {
          return
        }

        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }

        if (event.key === "Tab") {
          const panel = panelElements.current.get(modalPanel)

          // Leave focus to an open portal dialog (media library, confirmation).
          if (!panel?.contains(event.target as Node)) {
            return
          }

          const nodes = Array.from(
            panel.querySelectorAll<HTMLElement>(
              'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
            ),
          ).filter(
            (node) =>
              node.getClientRects().length > 0 && !node.closest("[inert]"),
          )
          const first = nodes.at(0)
          const last = nodes.at(-1)

          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last?.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first?.focus()
          }
        }
      }}
    >
      {(["left", "right"] as const).map((side) => (
        <nav
          key={side}
          className={`editor-workspace-rail editor-workspace-rail-${side}`}
          aria-label={ariaLabel}
        >
          {panels
            .filter((panel) => (panel.side ?? "right") === side)
            .map((panel) => (
              <NativeButton
                key={panel.id}
                type="button"
                size="sm"
                className="editor-workspace-toggle"
                classNameContent="editor-workspace-toggle-content"
                data-testid={`editor-panel-toggle-${panel.id}`}
                data-studio-help-panel-toggle={panel.id}
                data-studio-help={
                  panel.id === "timeline" ? "timeline" : "question"
                }
                aria-label={panel.label}
                title={panel.label}
                aria-expanded={active === panel.id || docked.has(panel.id)}
                aria-controls={`${id}-${panel.id}`}
                onClick={(event) => {
                  pendingCloseFocus.current = null
                  cancelAnimationFrame(focusFrame.current)
                  trigger.current = event.currentTarget

                  if (docked.has(panel.id)) {
                    panelElements.current
                      .get(panel.id)
                      ?.querySelector<HTMLElement>(
                        "input,select,textarea,button",
                      )
                      ?.focus({ preventScroll: true })
                  } else {
                    setActive((current) =>
                      current === panel.id ? null : panel.id,
                    )
                  }
                }}
              >
                {panel.icon ??
                  (side === "left" ? (
                    <PanelLeft size={19} />
                  ) : (
                    <PanelRight size={19} />
                  ))}
                <span>{panel.label}</span>
              </NativeButton>
            ))}
        </nav>
      ))}
      <div className="editor-workspace-center" inert={Boolean(modalPanel)}>
        {toolbar && <div className="editor-workspace-toolbar">{toolbar}</div>}
        <div
          className="editor-workspace-canvas"
          data-testid="editor-workspace-canvas"
          data-studio-help="canvas"
        >
          {children}
        </div>
      </div>
      {modalPanel && (
        <Button
          type="button"
          variant="unstyled"
          className="editor-workspace-scrim"
          aria-label={closeLabel}
          tabIndex={-1}
          onClick={close}
        />
      )}
      {panels.map((panel) => {
        const isDocked = docked.has(panel.id)
        const visible = isDocked || active === panel.id

        return (
          <section
            key={panel.id}
            id={`${id}-${panel.id}`}
            ref={(element) => {
              if (element) {
                panelElements.current.set(panel.id, element)
              } else {
                panelElements.current.delete(panel.id)
              }
            }}
            className={`editor-workspace-panel editor-workspace-panel-${panel.side ?? "right"}`}
            data-testid={`editor-panel-${panel.id}`}
            data-studio-help-panel={panel.id}
            data-docked={isDocked}
            hidden={!visible}
            inert={!visible}
            role={isDocked ? "region" : "dialog"}
            aria-modal={visible && !isDocked ? true : undefined}
            aria-label={panel.label}
          >
            <div className="editor-workspace-panel-heading">
              <strong>{panel.label}</strong>
              {!isDocked && (
                <NativeButton
                  type="button"
                  size="sm"
                  data-editor-drawer-close
                  data-testid={`editor-panel-close-${panel.id}`}
                  className="editor-workspace-close"
                  aria-label={closeLabel}
                  onClick={close}
                >
                  <X size={20} />
                </NativeButton>
              )}
            </div>
            <div ref={panel.contentRef} className="editor-workspace-panel-body">
              {panel.content}
            </div>
          </section>
        )
      })}
    </div>
  )
}
