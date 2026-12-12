import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react"
import { Info } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  PresentationControls,
  presentationControlText,
} from "../../../platform-ui"
import { gameViewerCss } from "./styles"
import { registerNativeModalLayer } from "../native-modal-layer"

export interface GameViewerProps {
  title: string
  status?: ReactNode
  children: ReactNode
  controls?: ReactNode
  details?: ReactNode
  open?: boolean
  modal?: boolean
  embedded?: boolean
  dismissOnOutside?: boolean
  busy?: boolean
  onClose?: () => void
  closeRef?: Ref<HTMLButtonElement>
}

/** A permanent dialog node keeps the same renderer, audio owner and session when expanded. */
export function GameViewer({
  title,
  status,
  children,
  controls,
  details,
  open = true,
  modal = false,
  embedded = false,
  busy = false,
  dismissOnOutside = true,
  onClose,
  closeRef,
}: GameViewerProps) {
  const { i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const modalHost = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(modal)
  const inModalLayer = !embedded && (modal || expanded)

  useLayoutEffect(() => {
    setExpanded(modal)
  }, [modal])

  useLayoutEffect(() => {
    const element = dialog.current

    if (!element) {
      return
    }

    if (!open) {
      if (element.open) {
        element.close()
      }

      setExpanded(modal)

      return
    }

    const currentlyModal = element.matches(":modal")

    if (element.open && currentlyModal !== inModalLayer) {
      element.close()
    }

    if (!element.open) {
      if (inModalLayer) {
        element.showModal()
      } else if (embedded) {
        // A passive teaser must not run the native dialog focusing steps.
        element.open = true
      } else {
        element.show()
      }
    }

    if (inModalLayer && modalHost.current) {
      return registerNativeModalLayer(element, modalHost.current)
    }
  }, [open, inModalLayer, modal, embedded])

  useLayoutEffect(() => {
    const element = dialog.current

    return () => {
      if (element?.open) {
        element.close()
      }
    }
  }, [])

  useLayoutEffect(() => {
    const element = dialog.current
    const viewer = element?.querySelector<HTMLElement>(".game-viewer")

    if (!element || !viewer || !open || embedded) {
      return
    }

    // Fit the stage around the actual chrome, including localized controls,
    // expanded details and both borders. A fixed reserve clips the footer.
    const chrome = [...viewer.children].filter(
      (child) => !child.classList.contains("game-viewer-stage"),
    )
    const boxEdges = (target: Element) => {
      const style = getComputedStyle(target)

      return [
        style.borderBlockStartWidth,
        style.borderBlockEndWidth,
        style.paddingBlockStart,
        style.paddingBlockEnd,
      ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0)
    }
    const measure = () => {
      const height = chrome.reduce(
        (total, child) => total + child.getBoundingClientRect().height,
        boxEdges(element) + boxEdges(viewer),
      )
      viewer.style.setProperty(
        "--game-viewer-chrome-height",
        `${Math.ceil(height)}px`,
      )
    }
    const observer = new ResizeObserver(measure)
    chrome.forEach((child) => {
      observer.observe(child)
    })
    window.addEventListener("resize", measure)
    measure()

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [open, embedded, expanded, Boolean(controls), Boolean(details)])

  const dismiss = () => {
    if (modal) {
      onClose?.()
    } else {
      setExpanded(false)
    }
  }

  return (
    <>
      <style>{gameViewerCss}</style>
      <dialog
        ref={dialog}
        className="game-viewer-dialog"
        data-expanded={embedded ? false : expanded}
        data-modal={modal}
        data-embedded={embedded || undefined}
        inert={embedded || undefined}
        aria-hidden={embedded || undefined}
        data-testid="game-viewer-dialog"
        aria-label={title}
        aria-busy={busy || undefined}
        dir={i18n.dir()}
        onCancel={(event) => {
          event.preventDefault()
          dismiss()
        }}
        onKeyDown={(event) => {
          if (
            inModalLayer &&
            event.key === "Escape" &&
            !event.defaultPrevented
          ) {
            event.preventDefault()
            event.stopPropagation()
            dismiss()
          }
        }}
        onClick={(event) => {
          if (
            event.target !== event.currentTarget ||
            !inModalLayer ||
            !dismissOnOutside
          ) {
            return
          }

          const bounds = event.currentTarget.getBoundingClientRect()

          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          ) {
            dismiss()
          }
        }}
      >
        <section
          className="game-viewer"
          data-expanded={embedded ? false : expanded}
        >
          <header className="game-viewer-header">
            <div className="game-viewer-heading">
              <h2>
                <bdi>{title}</bdi>
              </h2>
              {status && <div role="status">{status}</div>}
            </div>
            <PresentationControls
              expand={{
                expanded,
                onClick: () => setExpanded((value) => !value),
                testId: "game-viewer-expand",
              }}
              close={
                onClose
                  ? {
                      onClick: onClose,
                      ref: closeRef,
                      testId: "game-viewer-close",
                    }
                  : undefined
              }
            />
          </header>
          <div
            className="game-viewer-stage"
            data-native-layout-host={embedded ? "fixed" : "responsive"}
          >
            {children}
          </div>
          {controls && <div className="game-viewer-controls">{controls}</div>}
          {details && (
            <details className="game-viewer-details">
              <summary>
                <Info size={16} aria-hidden="true" />
                <span>
                  {presentationControlText(
                    i18n.resolvedLanguage ?? i18n.language,
                    "details",
                  )}
                </span>
              </summary>
              <div>{details}</div>
            </details>
          )}
        </section>
        <div
          ref={modalHost}
          data-native-modal-portal-host=""
          style={{ display: "contents" }}
        />
      </dialog>
    </>
  )
}
