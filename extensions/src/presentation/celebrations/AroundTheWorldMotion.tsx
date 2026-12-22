import { AROUND_THE_WORLD_ART_ROOT } from "../../core/show-themes/around-the-world"
import type { SceneDescriptor } from "../tadazz-show/presentation-scene"
import { StageFitText } from "../stage-fit-text"
import { StageMotionLayer } from "./StageMotionLayer"
import { usePreparedArt } from "./prepared-art"
import "./around-the-world-fonts.css"

const upcomingArt = [
  "gameplay",
  "ticket-tall",
  "ticket-card",
  "ticket-mid",
  "ticket-row",
  "ticket-heading",
  "postcard",
  "caption-plate",
  "map-pin",
  "compass-stopwatch",
  "compass-correct-seal",
  "instructions",
  "microphone",
  "feature-phone",
  "compass-medal",
  "leaderboard",
  "row-first",
  "row-standard",
].map((name) => `${AROUND_THE_WORLD_ART_ROOT}/art/${name}.webp`)

type Clip = "opening" | "midpoint" | "winner"

type Playback = Pick<
  Parameters<typeof StageMotionLayer>[0],
  "elapsedMs" | "paused" | "reducedMotion" | "onPosterUnavailable"
>

/** The opening plays once and holds; the midpoint and winner films loop. */
export function AroundTheWorldMotion({
  clip,
  ...playback
}: Playback & { clip: Clip }) {
  const path = `${AROUND_THE_WORLD_ART_ROOT}/motion/${clip}`
  const loop = clip !== "opening"

  return (
    <StageMotionLayer
      {...playback}
      className="world-motion"
      videoUrl={`${path}.mp4`}
      posterUrl={`${path}.webp`}
      holdPosterUrl={loop ? undefined : `${path}-end.webp`}
      loop={loop}
      loopTransitionPosterUrl={loop ? `${path}-end.webp` : undefined}
    />
  )
}

/** Short titles sit on two lines, as on the approved cover. */
export function worldTitleLines(title: string): string {
  const words = title.trim().split(/\s+/u)

  if (words.length < 2 || words.length > 4) {
    return title.trim()
  }

  const first = Math.floor(words.length / 2)

  return `${words.slice(0, first).join(" ")}\n${words.slice(first).join(" ")}`
}

export function AroundTheWorldScene({
  clip,
  scene,
  ...playback
}: Playback & {
  clip: Exclude<Clip, "winner">
  scene: Pick<SceneDescriptor, "title" | "subtitle"> & { description?: string }
}) {
  const title = scene.title?.trim()
  const subtitle = (scene.subtitle ?? scene.description)?.trim()
  // A held preview shows the finished cover instead of the first video frame.
  const held =
    clip === "opening" && Boolean(playback.paused) && !playback.elapsedMs
  usePreparedArt(upcomingArt)

  return (
    <section className="world-scene" data-world-clip={clip}>
      {held ? (
        <img
          className="world-cover"
          src={`${AROUND_THE_WORLD_ART_ROOT}/motion/opening-end.webp`}
          alt=""
          fetchPriority="high"
        />
      ) : (
        <AroundTheWorldMotion clip={clip} {...playback} />
      )}
      {(title || subtitle) && (
        <div
          className="world-scene-copy"
          data-paused={playback.paused ? "true" : undefined}
          data-reduced={playback.reducedMotion || held ? "true" : undefined}
        >
          {title && (
            <div data-studio-element="title" className="world-title">
              <StageFitText
                as="h2"
                className="world-fit"
                text={worldTitleLines(title)}
                minFontSize={36}
              />
            </div>
          )}
          {subtitle && (
            <div data-studio-element="subtitle" className="world-subtitle">
              <StageFitText
                as="p"
                className="world-fit"
                text={subtitle}
                minFontSize={24}
              />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** Moving light on the goblet already in the winner film; no second trophy. */
export function AroundTheWorldGobletLight({
  paused,
  reducedMotion,
}: Pick<Playback, "paused" | "reducedMotion">) {
  if (reducedMotion) {
    return null
  }

  return (
    <div
      className="world-goblet-light"
      data-paused={paused ? "true" : undefined}
      aria-hidden="true"
    >
      <div className="world-goblet-bowl">
        <i />
      </div>
      {[0, 1, 2, 3].map((spark) => (
        <b key={spark} />
      ))}
    </div>
  )
}

export function AroundTheWorldSeal() {
  return (
    <span className="world-seal" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M5 12.6 10 17.4 19.2 7.4" />
      </svg>
    </span>
  )
}
