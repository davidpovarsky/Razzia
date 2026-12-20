import { useEffect, useRef, useState } from "react"
import { usePlatformClosingState } from "../platform-closing"
import "./stage-motion-layer.css"

const readyLimitMs = 1500

/** Only the active scene owns a video. Posters also cover reduced motion,
 * late media, suspended autoplay, and cold preview seeks. */
export function StageMotionLayer({
  videoUrl,
  posterUrl,
  className,
  loop = false,
  closingPrelude = false,
  holdPoster = false,
  clip,
  birthdayClip,
  paused = false,
  reducedMotion = false,
  play = true,
  elapsedMs,
  onSweep,
  onPosterUnavailable,
}: {
  videoUrl: string
  posterUrl: string
  className?: string
  loop?: boolean
  closingPrelude?: boolean
  holdPoster?: boolean
  clip?: string
  birthdayClip?: string
  paused?: boolean
  reducedMotion?: boolean
  play?: boolean
  elapsedMs?: number
  onSweep?: (active: boolean) => void
  onPosterUnavailable?: () => void
}) {
  const closing = usePlatformClosingState()
  const host = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [motion, setMotion] = useState({
    ready: false,
    paused: false,
    reduced: false,
  })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [posterMissing, setPosterMissing] = useState(false)
  const started = useRef(false)
  const [coldElapsedMs] = useState(elapsedMs)
  const enabled =
    motion.ready &&
    play &&
    !reducedMotion &&
    !motion.reduced &&
    !closing.closed &&
    !(closing.preludeActive && !closingPrelude) &&
    !failed &&
    (loop || (coldElapsedMs ?? 0) < 4000)
  const held = paused || motion.paused

  useEffect(() => {
    const stage = host.current?.closest(".tzv4-stage")
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const read = () => {
      setMotion({
        ready: true,
        paused: stage?.getAttribute("data-scene-paused") === "true",
        reduced:
          preference.matches ||
          stage?.getAttribute("data-reduced-motion") === "true",
      })
    }
    const observer = new MutationObserver(read)
    if (stage) {
      observer.observe(stage, {
        attributes: true,
        attributeFilter: ["data-scene-paused", "data-reduced-motion"],
      })
    }
    preference.addEventListener("change", read)
    read()
    return () => {
      observer.disconnect()
      preference.removeEventListener("change", read)
    }
  }, [])

  useEffect(() => {
    const element = video.current
    if (!element || !enabled) {
      return
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    const sync = () => {
      clearTimeout(timer)
      if (held || document.hidden) {
        element.pause()
        return
      }

      if (element.ended) {
        return
      }

      if (!started.current) {
        timer = setTimeout(() => {
          if (!started.current) {
            element.pause()
            setFailed(true)
          }
        }, readyLimitMs)
      }

      void element.play().catch(() => {
        if (!settled && !document.hidden && !held) {
          setFailed(true)
        }
      })
    }
    sync()
    document.addEventListener("visibilitychange", sync)

    return () => {
      settled = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", sync)
      element.pause()
    }
  }, [enabled, held])

  return (
    <div
      ref={host}
      className={["tdz-stage-motion-layer", className]
        .filter(Boolean)
        .join(" ")}
      data-birthday-clip={birthdayClip}
      data-staff-clip={clip}
      aria-hidden="true"
    >
      {!posterMissing && (
        <img
          src={posterUrl}
          alt=""
          fetchPriority="high"
          onError={() => {
            setPosterMissing(true)
            onPosterUnavailable?.()
          }}
        />
      )}
      {enabled && (
        <video
          ref={video}
          loop={loop}
          src={videoUrl}
          muted
          playsInline
          disablePictureInPicture
          preload="auto"
          data-video-ready={ready}
          onLoadedMetadata={(event) => {
            const item = event.currentTarget
            if (
              coldElapsedMs &&
              !started.current &&
              Number.isFinite(item.duration)
            ) {
              const seconds = coldElapsedMs / 1000
              item.currentTime = loop
                ? seconds % item.duration
                : Math.min(seconds, item.duration)
            }
          }}
          onPlaying={() => {
            started.current = true
            setReady(true)
            onSweep?.(true)
          }}
          onEnded={holdPoster ? () => setReady(false) : undefined}
          onError={() => {
            onSweep?.(false)
            setFailed(true)
          }}
        />
      )}
    </div>
  )
}
