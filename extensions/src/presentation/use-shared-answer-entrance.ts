import { useLayoutEffect, useRef, type RefObject } from "react"
import {
  isSharedAnswerEntrance,
  type AnswerEntrancePreset,
} from "../core/answer-entrances"
import { planAnswerEntrance, sharedAnswerCards } from "./answer-entrance-motion"

export interface NativeAnswerEntrancePlayback {
  epoch: string
  paused?: boolean
  reducedMotion?: boolean
  /** Existing scene/transport clock, never an independent timer. */
  elapsedMs?: number
  /** Absolute transport origin, resolved against the clock in the layout effect. */
  startedAt?: number
}

// Razzia's native DOM uses the same tracks as the V4 stage. Only the display
// surface owns these effects; the phone/player's voting controls stay immediate.
export function useSharedAnswerEntrance(
  root: RefObject<HTMLElement | null>,
  preset?: AnswerEntrancePreset,
  playback?: NativeAnswerEntrancePlayback,
) {
  const active = useRef<Animation[]>([])
  const seen = useRef(new Set<string>())
  const epoch = playback?.epoch
  const reduced = playback?.reducedMotion === true
  const paused = playback?.paused === true
  const elapsedMs = playback?.elapsedMs
  const startedAt = playback?.startedAt
  useLayoutEffect(
    () => () => {
      for (const animation of active.current) {
        animation.cancel()
      }
      active.current = []
      seen.current.clear()
    },
    [root, preset, epoch, reduced],
  )

  useLayoutEffect(() => {
    if (!root.current || !epoch || !isSharedAnswerEntrance(preset)) {
      return
    }

    const elapsed =
      elapsedMs !== undefined
        ? elapsedMs
        : startedAt === undefined
          ? undefined
          : Math.max(0, Date.now() - startedAt)
    const stage = root.current
    const cards = sharedAnswerCards(stage).filter((card, index) => {
      const identity =
        card.getAttribute("data-studio-element") ??
        card.getAttribute("data-answer-index") ??
        card.getAttribute("data-v4-choice") ??
        String(index)

      if (seen.current.has(identity)) {
        return false
      }

      seen.current.add(identity)

      return true
    })

    if (
      reduced ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return
    }

    // A snapshot already paused without a usable time shows settled cards.
    if (paused && elapsed === undefined) {
      return
    }

    for (const card of cards) {
      // Supersede only historical entrance effects on the existing cards.
      for (const a of card.getAnimations({ subtree: true })) {
        if (
          "animationName" in a &&
          typeof a.animationName === "string" &&
          /^(tadaEntrance|tdz(?:Card|Answer).*Entrance)/i.test(a.animationName)
        ) {
          a.cancel()
        }
      }
    }
    for (const track of planAnswerEntrance(preset, cards, { stage })) {
      if (elapsed !== undefined && elapsed >= track.delay + track.duration) {
        continue
      }

      const a = track.target.animate(track.frames, {
        duration: track.duration,
        delay: track.delay,
        easing: "linear",
        fill: "backwards",
      })
      a.id = "tadazz-answer-entrance"

      if (elapsed !== undefined && Number.isFinite(elapsed)) {
        a.currentTime = Math.max(0, elapsed)
      }

      if (paused) {
        a.pause()
      }

      void a.finished.catch(() => undefined)
      active.current.push(a)
    }
  })

  useLayoutEffect(() => {
    for (const a of active.current) {
      if (paused && a.playState === "running") {
        a.pause()
      } else if (!paused && a.playState === "paused") {
        a.play()
      }
    }
  }, [paused])
}
