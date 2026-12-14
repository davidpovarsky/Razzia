import { useLayoutEffect, useRef } from "react"
import screens from "../../core/show-themes/story-screens.json" with { type: "json" }
import type { TadazzV4Scene } from "./types"

const warm = new Map<string, Promise<void>>()

export function prepareStoryImage(url: string) {
  const pending = warm.get(url)

  if (pending) {
    return pending
  }

  if (typeof Image === "undefined") {
    return Promise.resolve()
  }

  const image = new Image()

  if (typeof image.decode !== "function") {
    return Promise.resolve()
  }

  image.src = url
  const ready = image.decode().catch(() => {
    warm.delete(url)
  })
  warm.set(url, ready)

  return ready
}

// The preview remounts the keyed stage between authored cards. Keep the outgoing
// page on the persistent preview surface, isolated from other open previews.
const pages = new WeakMap<Element, { url: string; number?: number }>()

export function StoryTurn({
  screen,
  scene,
  number,
  reduced,
  paused,
}: {
  screen: number
  scene: TadazzV4Scene
  number?: number
  reduced: boolean
  paused: boolean
}) {
  const leaf = useRef<HTMLDivElement>(null)
  const pausedRef = useRef(paused)
  const running = useRef<Animation | undefined>(undefined)
  const { url } = screens[screen - 1]
  const mayTurn = scene === "question" || [1, 6, 7, 8, 9, 10].includes(screen)
  useLayoutEffect(() => {
    const page = leaf.current

    if (!page) {
      return
    }

    const surface = page.closest("[data-native-application-preview]") ?? page
    const outgoing = pages.get(surface)
    pages.set(surface, { url, number })

    const cancelled = () => {
      running.current?.cancel()
      running.current = undefined
      page.hidden = true
    }
    cancelled()

    if (
      reduced ||
      paused ||
      !mayTurn ||
      !outgoing ||
      document.hidden ||
      (outgoing.url === url && outgoing.number === number)
    ) {
      return
    }

    const backward =
      number !== undefined &&
      outgoing.number !== undefined &&
      number < outgoing.number
    const reverse = (getComputedStyle(page).direction === "rtl") !== backward
    page.style.transformOrigin = reverse ? "right center" : "left center"
    page.style.setProperty("--old-page", `url("${outgoing.url}")`)
    let disposed = false
    const stop = () => {
      disposed = true
      cancelled()
    }
    const visibility = () => {
      if (document.hidden) {
        stop()
      }
    }
    document.addEventListener("visibilitychange", visibility)
    void prepareStoryImage(url).then(() => {
      if (disposed) {
        return
      }

      if (pausedRef.current || document.hidden) {
        return
      }

      page.hidden = false
      const animation = page.animate(
        [
          { transform: "perspective(3000px) rotateY(0deg)" },
          {
            transform: reverse
              ? "perspective(3000px) rotateY(175deg)"
              : "perspective(3000px) rotateY(-175deg)",
          },
        ],
        { duration: 800, easing: "cubic-bezier(.3,.04,.3,1)" },
      )
      running.current = animation
      void animation.finished.then(
        () => {
          if (!disposed) {
            cancelled()
          }
        },
        () => undefined,
      )
    })

    return () => {
      stop()
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [url, number, mayTurn, reduced])
  useLayoutEffect(() => {
    pausedRef.current = paused

    if (paused) {
      running.current?.finish()
    }
  }, [paused])

  return (
    <div ref={leaf} className="sb-leaf" aria-hidden="true" hidden>
      <div />
      <div />
    </div>
  )
}
