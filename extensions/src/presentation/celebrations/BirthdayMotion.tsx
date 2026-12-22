import { useEffect, useState } from "react"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import { StageMotionLayer } from "./StageMotionLayer"
import "./birthday-motion.css"

const mediaRoot = "/tadazz-show/celebrations/birthday-spotlight"
const files = {
  opening: "1.1.0/motion/01-opening-star",
  "memory-album": "1.1.0/motion/02-memory-album",
  "through-the-years": "1.1.0/motion/03-through-the-years",
  "personal-memories": "1.1.0/motion/04-personal-memories",
  // Published versions never change, so the fourth round has its own.
  spotlight: "1.2.0/motion/04-in-the-spotlight",
  podium: "1.1.0/motion/05-podium-reveal",
  winner: "1.1.0/motion/06-winner-goblet-loop",
  tribute: "1.1.0/motion/07-birthday-tribute-outro",
} as const

type BirthdayClip = keyof typeof files
export function BirthdayMotionLayer({
  clip,
  ...motion
}: Omit<
  Parameters<typeof StageMotionLayer>[0],
  | "videoUrl"
  | "posterUrl"
  | "className"
  | "closingPrelude"
  | "birthdayClip"
  | "clip"
  | "loop"
> & { clip: BirthdayClip }) {
  const path = `${mediaRoot}/${files[clip]}`

  return (
    <StageMotionLayer
      {...motion}
      videoUrl={`${path}.mp4`}
      posterUrl={`${path}.jpg`}
      birthdayClip={clip}
      className="tdz-birthday-motion"
      // The podium rises once and stays under the revealed names.
      loop={clip !== "opening" && clip !== "tribute" && clip !== "podium"}
      holdPoster={clip === "podium"}
      closingPrelude={clip === "tribute"}
    />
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
  const setting = scene.birthday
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
            round?.motion === "personal-memories" ||
            round?.motion === "spotlight"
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
