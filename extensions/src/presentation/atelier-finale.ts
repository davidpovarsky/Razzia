import { useLayoutEffect, useRef } from "react"

export interface FinaleMix {
  stage: "film" | "curtain"
  root: { current: HTMLElement | null }
  volume: number
}

export const dissolveMs = 1050

export const curtainMs = 1180

export function blend(value: number) {
  const x = Math.max(0, Math.min(1, value))

  return x * x * (3 - 2 * x)
}

// Use the film clock, not the network arrival time. Stalls, pauses and
// seeking then leave both sides of the crossfade at the same point.
export function filmMix(seconds: number, duration: number) {
  const incoming = blend((seconds * 1000) / dissolveMs)
  const outgoing = blend((duration - seconds) / 1.4)
  const film = incoming * outgoing

  return {
    film,
    bed: Math.sqrt(1 - 0.97 * film * film) * (1 - 0.36 * (1 - outgoing)),
  }
}

export function useFinaleMix(
  mix: FinaleMix | undefined,
  { paused, level }: { paused: boolean; level: number },
  write: (gain: number) => void,
) {
  const latest = useRef({ write, level, paused })
  useLayoutEffect(() => {
    latest.current = { write, level, paused }
  })
  const stage = mix?.stage,
    root = mix?.root,
    volume = mix?.volume
  const last = useRef(1)
  useLayoutEffect(() => {
    if (!stage || !root) {
      last.current = 1

      return
    }

    let frame = 0,
      elapsed = 0,
      previous = performance.now()
    const start = last.current
    function tick(now: number) {
      const controls = latest.current

      if (!controls.paused) {
        elapsed += now - previous
      }

      previous = now

      if (stage === "film") {
        const video = root?.current?.querySelector<HTMLVideoElement>(
          "[data-atelier-film] video",
        )

        if (video) {
          const levels = filmMix(
            video.currentTime,
            Number.isFinite(video.duration) ? video.duration : 10,
          )
          const gain = controls.paused ? 0 : controls.level
          video.volume = Math.min(
            1,
            Math.max(0, (volume ?? 0.8) * gain * levels.film),
          )
          last.current = video.muted ? 1 : levels.bed
        }
      } else {
        last.current = start * (1 - blend(elapsed / curtainMs))
      }

      controls.write(last.current)

      if (stage === "film" || elapsed < curtainMs) {
        frame = requestAnimationFrame(tick)
      }
    }
    tick(previous)

    return () => cancelAnimationFrame(frame)
  }, [stage, root, volume])
}
