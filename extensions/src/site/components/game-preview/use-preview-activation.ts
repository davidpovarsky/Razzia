import {
  useCallback,
  useLayoutEffect,
  useRef,
  type RefObject,
  type PointerEvent,
  type MouseEvent,
} from "react"
import { createPreviewActivation } from "./activation"

/** Cover-only gestures. A finger can always pan; only a recognized hold eats its click. */
export function usePreviewActivation({
  enabled,
  active,
  rootRef,
  open,
  inlineTeaser = false,
  close,
}: {
  enabled: boolean
  active: boolean
  rootRef: RefObject<HTMLDivElement | null>
  open: () => void
  inlineTeaser?: boolean
  close?: () => void
}) {
  const machine = useRef<ReturnType<typeof createPreviewActivation> | null>(
    null,
  )
  const watch = useRef<AbortController | null>(null)
  const origin = useRef<{
    id: number
    x: number
    y: number
    type: string
  } | null>(null)
  const latest = useRef({ open, close, inlineTeaser })
  latest.current = { open, close, inlineTeaser }
  const stopWatching = useCallback(() => {
    watch.current?.abort()
    watch.current = null
  }, [])
  const cancel = useCallback(() => {
    machine.current?.cancel()
    stopWatching()
    latest.current.close?.()
  }, [stopWatching])
  const watchOutside = useCallback(
    (pointer = false) => {
      stopWatching()
      const owner = new AbortController()
      watch.current = owner
      const options = { capture: true, passive: true, signal: owner.signal }
      window.addEventListener("scroll", cancel, options)
      window.addEventListener("blur", cancel, {
        passive: true,
        signal: owner.signal,
      })
      window.addEventListener("pointercancel", cancel, options)
      rootRef.current?.getRootNode().addEventListener("scroll", cancel, options)

      if (pointer) {
        window.addEventListener("pointerup", cancel, options)
      }
    },
    [cancel, rootRef, stopWatching],
  )

  useLayoutEffect(() => {
    if (!enabled) {
      return
    }

    const activation = createPreviewActivation(() => {
      // A gallery teaser keeps watching release/scroll, without pointer capture.
      if (!latest.current.inlineTeaser) {
        stopWatching()
        const element = rootRef.current
        const pointer = origin.current?.id

        if (element && pointer !== undefined) {
          try {
            element.setPointerCapture(pointer)
          } catch {
            // The pointer may have ended between recognition and capture.
          }
        }
      }

      latest.current.open()
    })
    machine.current = activation

    return () => {
      activation.dispose()
      machine.current = null
      stopWatching()
    }
  }, [enabled, rootRef, stopWatching])

  return {
    onPointerEnter(event: PointerEvent<HTMLDivElement>) {
      if (
        !inlineTeaser ||
        !enabled ||
        active ||
        event.pointerType !== "mouse"
      ) {
        return
      }

      origin.current = null
      machine.current?.hover()
      watchOutside()
    },
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      const target = event.target instanceof Element ? event.target : null
      const cover = target?.closest("[data-preview-cover-action]")
      const action = target?.closest(
        "button,a,input,select,textarea,[role=button],[role=menuitem]",
      )
      const nestedAction =
        active || !cover || Boolean(action && action !== cover)
      origin.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        type: event.pointerType,
      }
      machine.current?.down({
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        x: event.clientX,
        y: event.clientY,
        primary: event.isPrimary,
        button: event.button,
        nestedAction,
      })

      if (!enabled || nestedAction || event.button !== 0 || !event.isPrimary) {
        return
      }

      watchOutside(event.pointerType !== "mouse" || !inlineTeaser)
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      machine.current?.move(event.pointerId, event.clientX, event.clientY)
      const start = origin.current

      if (
        inlineTeaser &&
        start?.id === event.pointerId &&
        start.type !== "mouse" &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10
      ) {
        cancel()
      }
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      machine.current?.up(event.pointerId)

      if (!inlineTeaser || event.pointerType !== "mouse") {
        stopWatching()
        latest.current.close?.()
      }

      origin.current = null

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    },
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onLostPointerCapture: cancel,
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (event.detail > 0 && machine.current?.consumeClick()) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onContextMenu(event: MouseEvent<HTMLDivElement>) {
      if (machine.current?.interceptContextMenu()) {
        event.preventDefault()
      }
    },
  }
}
