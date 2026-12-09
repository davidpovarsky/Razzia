import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import {
  nativeModalLayerServerSnapshot,
  nativeModalLayerSnapshot,
  subscribeNativeModalLayer,
} from "./native-modal-layer"

function focusedElement() {
  let element = document.activeElement

  while (element?.shadowRoot?.activeElement) {
    element = element.shadowRoot.activeElement
  }

  return element
}

/** Keep one non-modal surface accessible inside the active native modal layer. */
export function ModalLayerPortal({ children }: { children: ReactNode }) {
  const layer = useSyncExternalStore(
    subscribeNativeModalLayer,
    nativeModalLayerSnapshot,
    nativeModalLayerServerSnapshot,
  )
  const [container] = useState(() => {
    if (typeof document === "undefined") {
      return null
    }

    const element = document.createElement("div")
    element.dataset.nativeModalPortal = ""
    element.style.display = "contents"

    return element
  })
  const returnFocus = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (!container) {
      return
    }

    const focused = focusedElement()
    const preserveFocus =
      focused instanceof HTMLElement && container.contains(focused)
    const destination = layer?.host ?? document.body

    if (layer && !layer.dialog.contains(returnFocus.current)) {
      returnFocus.current = layer.dialog
    }

    const rememberFocus = () => {
      const element = focusedElement()

      if (
        element instanceof HTMLElement &&
        !container.contains(element) &&
        (!layer || layer.dialog.contains(element))
      ) {
        returnFocus.current = element
      }
    }
    rememberFocus()

    if (container.parentElement !== destination) {
      destination.appendChild(container)

      if (preserveFocus) {
        focused.focus({ preventScroll: true })
      }
    }

    const owner = layer?.dialog ?? document
    owner.addEventListener("focusin", rememberFocus)

    return () => owner.removeEventListener("focusin", rememberFocus)
  }, [container, layer])

  useLayoutEffect(
    () => () => {
      if (!container) {
        return
      }

      const restore = container.contains(focusedElement())
      container.remove()

      if (restore && returnFocus.current?.isConnected) {
        returnFocus.current.focus({ preventScroll: true })
      }
    },
    [container],
  )

  return container ? createPortal(children, container) : null
}
