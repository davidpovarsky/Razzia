import {
  THROUGH_THE_YEARS_ART_ROOT,
  THROUGH_THE_YEARS_REGISTER_ART,
  throughTheYearsSceneCopy,
} from "../../core/show-themes/through-the-years"
import { useState, type CSSProperties } from "react"
import type { OpeningCover as OpeningCoverDefinition } from "../../core/show-themes/opening-cover"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import { OpeningCover } from "../show-themes/OpeningCover"
import { StageFitText } from "../stage-fit-text"
import { StageMotionLayer } from "./StageMotionLayer"
import { usePreparedArt } from "./prepared-art"

const questionArt = [
  THROUGH_THE_YEARS_REGISTER_ART,
  ...["gameplay", "paper-card", "number-tag", "stopwatch", "rank-plaque"].map(
    (name) => `${THROUGH_THE_YEARS_ART_ROOT}/art/${name}.png`,
  ),
]

type Clip = "opening" | "round" | "winner" | "tribute"

type Playback = Pick<
  Parameters<typeof StageMotionLayer>[0],
  "elapsedMs" | "paused" | "reducedMotion" | "onPosterUnavailable"
>

export function ThroughTheYearsMotion({
  clip,
  ...playback
}: Playback & { clip: Clip }) {
  const path = `${THROUGH_THE_YEARS_ART_ROOT}/motion/${clip}`
  const loop = clip === "round" || clip === "winner"

  return (
    <StageMotionLayer
      {...playback}
      className="through-years-motion"
      videoUrl={`${path}.mp4`}
      posterUrl={`${path}.jpg`}
      holdPosterUrl={loop ? undefined : `${path}-end.jpg`}
      loop={loop}
      loopTransitionPosterUrl={loop ? `${path}-end.jpg` : undefined}
    />
  )
}

export function ThroughTheYearsScene({
  clip,
  scene,
  cover,
  ...playback
}: Playback & {
  clip: Exclude<Clip, "winner"> | "results"
  scene: SceneDescriptor
  cover?: OpeningCoverDefinition
}) {
  const { title, subtitle } = throughTheYearsSceneCopy(scene)
  const [photoFailed, setPhotoFailed] = useState(false)
  const photo = clip === "tribute" ? scene.throughTheYearsPhoto : undefined
  usePreparedArt(questionArt, clip === "opening" || clip === "round")
  const untilPhotoMs = 4000 - (playback.elapsedMs ?? 0)
  // Paused animations never advance, so a display opened during a pause needs
  // the time already played: a negative delay shows a photo that had arrived.
  const photoDelayMs = playback.paused
    ? untilPhotoMs
    : Math.max(0, untilPhotoMs)

  // Preserve the approved cover in a held opening preview. The supplied
  // introduction begins only when the stage clock starts.
  if (cover && playback.paused && !playback.elapsedMs) {
    return <OpeningCover cover={cover} title={title} subtitle={subtitle} />
  }

  return (
    <section className="through-years-scene" data-through-years-clip={clip}>
      {clip === "results" ? (
        <img
          className="through-years-results-art"
          src={`${THROUGH_THE_YEARS_ART_ROOT}/art/results-20261220.png`}
          alt=""
          fetchPriority="high"
        />
      ) : (
        <ThroughTheYearsMotion clip={clip} {...playback} />
      )}
      {photo && !photoFailed && (
        <figure
          className="through-years-photo"
          data-paused={playback.paused ? "true" : undefined}
          data-reduced={playback.reducedMotion ? "true" : undefined}
          style={
            { "--years-photo-delay": `${photoDelayMs}ms` } as CSSProperties
          }
        >
          <img src={photo} alt="" onError={() => setPhotoFailed(true)} />
        </figure>
      )}
      <div className="through-years-scene-copy">
        {title && (
          <div data-studio-element="title" className="through-years-title">
            <StageFitText
              as="h2"
              className="through-years-fit"
              text={title}
              minFontSize={32}
            />
          </div>
        )}
        {subtitle && (
          <div
            data-studio-element="subtitle"
            className="through-years-subtitle"
          >
            <StageFitText
              as="p"
              className="through-years-fit"
              text={subtitle}
              minFontSize={21}
            />
          </div>
        )}
      </div>
    </section>
  )
}
