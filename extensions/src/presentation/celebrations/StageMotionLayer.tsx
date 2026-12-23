import { useEffect, useRef, useState } from "react"
import { lateFilmPosition } from "../../core/staff-scene-motion"
import { usePlatformClosingState } from "../platform-closing"
import "./stage-motion-layer.css"

const readyLimitMs = 1500

// The poster is the last picture of a film, so it flashed the ending before the
// film began. The first picture stands there until the film itself is seen.
export function showsFilmStart({
  playable,
  held,
  ready,
  coldElapsedMs = 0,
}: {
  playable: boolean
  held: boolean
  ready: boolean
  coldElapsedMs?: number
}): boolean {
  // A paused preview and a film joined midway keep the finished picture.
  return playable && (ready || !held) && coldElapsedMs < 300
}

/** Only the active scene owns a video. Posters also cover reduced motion,
 * late media, suspended autoplay, and cold preview seeks. */
export function StageMotionLayer({
  videoUrl,
  posterUrl,
  startUrl,
  className,
  loop = false,
  closingPrelude = false,
  holdPoster = false,
  holdPosterUrl,
  durationMs = 4000,
  loopTransitionPosterUrl,
  clip,
  birthdayClip,
  paused = false,
  reducedMotion = false,
  play = true,
  followClock = false,
  elapsedMs,
  onSweep,
  settledAtMs,
  onSettled,
  onPosterUnavailable,
}: {
  videoUrl: string
  posterUrl: string
  /** The first picture of the film, shown until the film plays. */
  startUrl?: string
  className?: string
  loop?: boolean
  closingPrelude?: boolean
  holdPoster?: boolean
  holdPosterUrl?: string
  durationMs?: number
  loopTransitionPosterUrl?: string
  clip?: string
  birthdayClip?: string
  paused?: boolean
  reducedMotion?: boolean
  play?: boolean
  /** A film that starts late continues at the scene clock (never after a pause). */
  followClock?: boolean
  elapsedMs?: number
  onSweep?: (active: boolean) => void
  /** Reports the picture on the screen, not the clock: words may stand on it now.
   * The poster is the last picture of a film, so without a film it is settled. */
  settledAtMs?: number
  onSettled?: () => void
  onPosterUnavailable?: () => void
}) {
  const closing = usePlatformClosingState()
  const host = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const seamPoster = useRef<HTMLImageElement>(null)
  const seamBlend = useRef<Animation | null>(null)
  const [motion, setMotion] = useState({
    ready: false,
    paused: false,
    reduced: false,
  })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [ended, setEnded] = useState(false)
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
    (loop || (coldElapsedMs ?? 0) < durationMs)
  const held = paused || motion.paused
  const [mountedAt] = useState(() => performance.now())
  const wasHeld = useRef(false)
  useEffect(() => {
    wasHeld.current ||= held
  }, [held])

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

  useEffect(() => {
    const element = video.current
    const poster = seamPoster.current
    if (!enabled || !element || !poster || !loop || !loopTransitionPosterUrl) {
      return
    }

    let previous = element.currentTime
    let frameId: number | undefined
    const blend = (time: number) => {
      if (
        previous - time > element.duration / 2 &&
        poster.complete &&
        poster.naturalWidth
      ) {
        seamBlend.current?.cancel()
        seamBlend.current = poster.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 270,
          easing: "ease-out",
        })
      }
      previous = time
    }
    const onTimeUpdate = () => blend(element.currentTime)
    const onFrame: VideoFrameRequestCallback = (_time, frame) => {
      blend(frame.mediaTime)
      frameId = element.requestVideoFrameCallback(onFrame)
    }

    if (typeof element.requestVideoFrameCallback === "function") {
      frameId = element.requestVideoFrameCallback(onFrame)
    } else {
      element.addEventListener("timeupdate", onTimeUpdate)
    }

    return () => {
      if (frameId !== undefined) {
        element.cancelVideoFrameCallback(frameId)
      }
      element.removeEventListener("timeupdate", onTimeUpdate)
      seamBlend.current?.cancel()
    }
  }, [enabled, loop, loopTransitionPosterUrl])

  const settle = useRef(onSettled)
  useEffect(() => {
    settle.current = onSettled
  })
  useEffect(() => {
    if (settledAtMs === undefined || !motion.ready) {
      return
    }

    const element = video.current
    if (!enabled || !element) {
      settle.current?.()
      return
    }

    let frameId: number | undefined
    const check = (seconds: number) => {
      if (element.ended || seconds * 1000 >= settledAtMs) {
        settle.current?.()
        return true
      }
      return false
    }
    const onFrame: VideoFrameRequestCallback = (_time, frame) => {
      if (!check(frame.mediaTime)) {
        frameId = element.requestVideoFrameCallback(onFrame)
      }
    }
    const onEnded = () => check(element.duration)
    const onTimeUpdate = () => check(element.currentTime)
    const frames = typeof element.requestVideoFrameCallback === "function"
    if (frames) {
      frameId = element.requestVideoFrameCallback(onFrame)
    } else {
      element.addEventListener("timeupdate", onTimeUpdate)
    }
    element.addEventListener("ended", onEnded)

    return () => {
      if (frameId !== undefined) {
        element.cancelVideoFrameCallback(frameId)
      }
      element.removeEventListener("timeupdate", onTimeUpdate)
      element.removeEventListener("ended", onEnded)
    }
  }, [enabled, motion.ready, settledAtMs])

  useEffect(() => {
    if (held) {
      seamBlend.current?.pause()
    } else if (seamBlend.current?.playState === "paused") {
      seamBlend.current.play()
    }
  }, [held])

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
          src={
            (ended || (!loop && (elapsedMs ?? 0) >= durationMs)) &&
            holdPosterUrl
              ? holdPosterUrl
              : posterUrl
          }
          alt=""
          fetchPriority="high"
          onError={() => {
            setPosterMissing(true)
            onPosterUnavailable?.()
          }}
        />
      )}
      {startUrl &&
        !ended &&
        showsFilmStart({
          // Before the first measurement nothing says that it will not play.
          playable:
            enabled || (!motion.ready && play && !reducedMotion && !failed),
          held,
          ready,
          coldElapsedMs,
        }) && (
          // Drawn with the scene: a later decode left a second of empty wall.
          <img src={startUrl} alt="" decoding="sync" data-film-start="" />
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
          onPlaying={(event) => {
            const item = event.currentTarget
            const late =
              followClock && !wasHeld.current
                ? lateFilmPosition(
                    item,
                    (coldElapsedMs ?? 0) + performance.now() - mountedAt,
                  )
                : undefined
            if (late !== undefined) {
              item.currentTime = late
            }
            started.current = true
            setReady(true)
            onSweep?.(true)
          }}
          onEnded={
            !loop && (holdPoster || holdPosterUrl)
              ? () => {
                  setEnded(true)
                  setReady(false)
                }
              : undefined
          }
          onError={() => {
            onSweep?.(false)
            setFailed(true)
          }}
        />
      )}
      {enabled && loop && loopTransitionPosterUrl && (
        <img
          ref={seamPoster}
          src={loopTransitionPosterUrl}
          alt=""
          style={{ opacity: 0 }}
        />
      )}
    </div>
  )
}
