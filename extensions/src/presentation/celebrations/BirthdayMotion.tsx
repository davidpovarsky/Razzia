import { useEffect, useRef, useState } from "react"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import { usePlatformClosingState } from "../platform-closing"
import "./birthday-motion.css"

const mediaRoot = "/tadazz-show/celebrations/birthday-spotlight/1.1.0/motion"
const files = {
  opening: "01-opening-star",
  "memory-album": "02-memory-album",
  "through-the-years": "03-through-the-years",
  "personal-memories": "04-personal-memories",
  podium: "05-podium-reveal",
  winner: "06-winner-goblet-loop",
  tribute: "07-birthday-tribute-outro",
} as const

type BirthdayClip = keyof typeof files
const readyLimitMs = 1500

/** Only the active scene owns a video. Posters also cover reduced motion,
 * late media, suspended autoplay, and cold preview seeks. */
export function BirthdayMotionLayer({
  clip,
  paused = false,
  reducedMotion = false,
  play = true,
  elapsedMs,
  onSweep,
  onPosterUnavailable,
}: {
  clip: BirthdayClip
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
  const loop = clip === "winner"
  const enabled =
    motion.ready &&
    play &&
    !reducedMotion &&
    !motion.reduced &&
    !closing.closed &&
    !(closing.preludeActive && clip !== "tribute") &&
    !failed &&
    (loop || (coldElapsedMs ?? 0) < 4000)
  const held = paused || motion.paused
  const path = `${mediaRoot}/${files[clip]}`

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
      className="tdz-birthday-motion"
      data-birthday-clip={clip}
      aria-hidden="true"
    >
      {!posterMissing && (
        <img
          src={`${path}.jpg`}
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
          src={`${path}.mp4`}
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
          onError={() => {
            onSweep?.(false)
            setFailed(true)
          }}
        />
      )}
    </div>
  )
}

export function BirthdayScene({
  scene,
  paused,
  reducedMotion,
  elapsedMs,
}: {
  scene: SceneDescriptor
  paused?: boolean
  reducedMotion?: boolean
  elapsedMs?: number
}) {
  const [sweeping, setSweeping] = useState(false)
  const setting = "birthday" in scene ? scene.birthday : undefined
  const tribute =
    scene.kind === "transition" &&
    setting &&
    "kind" in setting &&
    setting.kind === "tribute"
      ? setting
      : undefined
  const round =
    scene.kind === "transition" &&
    setting &&
    "kind" in setting &&
    setting.kind === "round"
      ? setting
      : undefined
  const opening =
    scene.kind === "opening" && setting && !("kind" in setting)
      ? setting
      : undefined
  const clip: BirthdayClip | undefined =
    scene.kind === "opening"
      ? "opening"
      : tribute
        ? "tribute"
        : round?.motion === "memory-album" ||
            round?.motion === "through-the-years" ||
            round?.motion === "personal-memories"
          ? round.motion
          : undefined
  const photo =
    tribute?.imageUrl ??
    (scene.kind === "opening" && scene.mediaType === "image"
      ? scene.mediaUrl
      : undefined)
  const honoree = tribute?.honoree ?? opening?.honoree
  const age = tribute?.age ?? opening?.age
  const title = scene.title
  const subtitle = scene.subtitle ?? scene.description
  const tributeHoldMs = Math.max(
    1500,
    (scene.durationMs ?? (scene.durationSeconds ?? 10) * 1000) - 4000,
  )
  const [timedSweep, setTimedSweep] = useState(false)
  const tributeSweep = Boolean(
    tribute && scene.advance !== "manual" && timedSweep,
  )

  useEffect(() => {
    if (
      !tribute ||
      scene.advance === "manual" ||
      reducedMotion ||
      paused ||
      timedSweep
    ) {
      return
    }

    const timer = setTimeout(
      () => setTimedSweep(true),
      Math.max(0, tributeHoldMs - (elapsedMs ?? 0)),
    )
    return () => clearTimeout(timer)
  }, [
    elapsedMs,
    paused,
    reducedMotion,
    scene.advance,
    tribute,
    tributeHoldMs,
    timedSweep,
  ])

  return (
    <section
      className="tdz-birthday-scene"
      data-birthday-scene={clip ?? "static"}
      data-birthday-sweep={sweeping && tributeSweep}
      data-birthday-paused={paused}
      data-birthday-reduced={reducedMotion}
    >
      {clip && (
        <BirthdayMotionLayer
          key={clip}
          clip={clip}
          paused={paused}
          reducedMotion={reducedMotion}
          elapsedMs={tribute ? undefined : elapsedMs}
          play={tribute ? tributeSweep : true}
          onSweep={tribute ? setSweeping : undefined}
        />
      )}
      <div className="tdz-birthday-copy">
        {age !== undefined && (
          <strong data-studio-element="birthday-age">{age}</strong>
        )}
        {title && (
          <h1 dir="auto" data-studio-element="title">
            {title}
          </h1>
        )}
        {honoree && honoree !== title && (
          <h2 dir="auto" data-studio-element="birthday-honoree">
            {honoree}
          </h2>
        )}
        {subtitle && subtitle !== title && (
          <p dir="auto" data-studio-element="subtitle">
            {subtitle}
          </p>
        )}
      </div>
      {photo && (
        <img
          className="tdz-birthday-photo"
          src={photo}
          alt=""
          data-studio-element="media"
        />
      )}
    </section>
  )
}

/** Plays over the held tribute frame while the existing curtain approaches. */
export function BirthdayTributeSweep({
  elapsedMs,
  paused,
}: {
  elapsedMs: number
  paused?: boolean
}) {
  return (
    <BirthdayMotionLayer
      clip="tribute"
      elapsedMs={Math.max(0, elapsedMs)}
      paused={paused}
    />
  )
}
