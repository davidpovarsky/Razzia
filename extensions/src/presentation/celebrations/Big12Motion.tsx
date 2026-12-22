import type { CSSProperties } from "react"
import { big12Art, big12VideoScenes } from "../../core/big12-scene"
import type { OpeningCover as OpeningCoverDefinition } from "../../core/show-themes/opening-cover"
import { OpeningCover } from "../show-themes/OpeningCover"
import { StageFitText } from "../stage-fit-text"
import { StageMotionLayer } from "./StageMotionLayer"
import { usePreparedArt } from "./prepared-art"
import "./big12-cinematic.css"

const questionArt = [
  big12Art.gameplayBackground,
  big12Art.answerCard,
  big12Art.clock,
  ...big12Art.balloons,
  big12Art.rosette,
  big12Art.rankStar,
]

type Clip = keyof typeof big12VideoScenes
type Playback = Pick<
  Parameters<typeof StageMotionLayer>[0],
  "elapsedMs" | "paused" | "reducedMotion" | "onSweep" | "onPosterUnavailable"
>

export function Big12Motion({ clip, ...playback }: Playback & { clip: Clip }) {
  const video = big12VideoScenes[clip]
  return (
    <StageMotionLayer
      {...playback}
      className="big12-motion"
      videoUrl={video.src}
      posterUrl={video.poster}
      holdPosterUrl={video.loop ? undefined : video.holdPoster}
      durationMs={video.durationMs}
      loop={video.loop}
      loopTransitionPosterUrl={video.loop ? video.holdPoster : undefined}
    />
  )
}

export function Big12Cinematic({
  clip,
  round,
  title,
  subtitle,
  cover,
  ...playback
}: Playback & {
  clip: Exclude<Clip, "winner"> | "round" | "last-question"
  round?: number
  title?: string
  subtitle?: string
  cover?: OpeningCoverDefinition
}) {
  usePreparedArt(questionArt, clip === "opening" || clip === "round")
  const background = round ? big12Art.rounds[round - 1] : undefined
  const delay =
    playback.reducedMotion || playback.paused
      ? 0
      : Math.max(
          0,
          (clip === "opening" ? 2150 : clip === "tribute" ? 1300 : 260) -
            (playback.elapsedMs ?? 0),
        )

  if (cover && playback.paused && !playback.elapsedMs) {
    return <OpeningCover cover={cover} title={title} subtitle={subtitle} />
  }

  return (
    <section
      className="big12-native-cinematic"
      data-big12-clip={clip}
      data-big12-round={round}
      data-big12-still={playback.reducedMotion || playback.paused}
      style={{ "--big12-title-delay": delay + "ms" } as CSSProperties}
    >
      {clip === "round" || clip === "last-question" ? (
        <img
          className="big12-cinematic-art"
          src={background ?? big12VideoScenes.envelope.holdPoster}
          alt=""
          fetchPriority="high"
        />
      ) : (
        <Big12Motion clip={clip} {...playback} />
      )}
      {background && <div className="big12-round-lights" aria-hidden="true" />}
      {(title || subtitle) && (
        <div className="big12-cinematic-copy">
          {title && (
            <StageFitText
              as="h2"
              className="big12-cinematic-title"
              text={title}
              minFontSize={34}
            />
          )}
          {subtitle && (
            <StageFitText
              as="p"
              className="big12-cinematic-message"
              text={subtitle}
              minFontSize={24}
            />
          )}
        </div>
      )}
    </section>
  )
}
