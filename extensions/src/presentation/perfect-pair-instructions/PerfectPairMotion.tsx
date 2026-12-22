import type { ReactNode } from "react"
import { StageMotionLayer } from "../celebrations/StageMotionLayer"
import { StageFitText } from "../stage-fit-text"
import "./perfect-pair-motion.css"

const mediaRoot = "/tadazz-show/celebrations/perfect-pair/1.2.0"
const clips = {
  opening: "01-Opening",
  round: "02-Round-Album",
  podium: "03-Final-Podium",
  winner: "04-Winner-Goblet-Loop",
  tribute: "05-Mazal-Tov",
} as const

type SceneClip = keyof typeof clips
type Timing = {
  paused?: boolean
  reducedMotion?: boolean
  elapsedMs?: number
}

export function PerfectPairMotion({
  clip,
  animate = true,
  repeat = false,
  onPosterUnavailable,
  onSweep,
  ...timing
}: Timing & {
  clip: SceneClip
  animate?: boolean
  repeat?: boolean
  onPosterUnavailable?: () => void
  onSweep?: (active: boolean) => void
}) {
  const url = `${mediaRoot}/motion/${clips[clip]}`
  return (
    <StageMotionLayer
      className="pp-motion__media"
      videoUrl={`${url}.mp4`}
      posterUrl={`${url}.jpg`}
      play={animate}
      loop={clip === "winner" || repeat}
      loopTransitionPosterUrl={repeat ? `${url}.jpg` : undefined}
      closingPrelude={clip === "tribute"}
      // Both posters show the settled scene. Replaying the podium clip would
      // sink the steps beneath the names already standing on them.
      holdPoster={clip === "tribute" || clip === "podium"}
      onPosterUnavailable={onPosterUnavailable}
      onSweep={onSweep}
      {...timing}
    />
  )
}

export function PerfectPairScene({
  clip,
  title,
  subtitle,
  names,
  imageUrl,
  animate,
  repeat,
  ...timing
}: Timing & {
  clip: "opening" | "round" | "tribute"
  title?: string
  subtitle?: string
  names?: string
  imageUrl?: string
  animate?: boolean
  repeat?: boolean
}) {
  return (
    <section
      className="pp-motion"
      data-perfect-pair-scene={clip}
      data-has-photo={imageUrl ? "" : undefined}
      data-paused={timing.paused ? "" : undefined}
      data-static={
        timing.reducedMotion || (timing.elapsedMs ?? 0) >= 4000 ? "" : undefined
      }
      data-own-dissolve={clip === "tribute" ? "" : undefined}
    >
      <PerfectPairMotion clip={clip} animate={animate} repeat={repeat} {...timing} />
      {clip === "tribute" && (
        <div className="pp-motion__petals" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="pp-motion__copy">
        {title && (
          <h1 className="pp-motion__title" data-studio-element="title">
            <StageFitText
              className="pp-motion__fit"
              as="span"
              text={title}
              minFontSize={36}
            />
          </h1>
        )}
        {names?.trim() && (
          <p className="pp-motion__names">
            <StageFitText
              as="span"
              className="pp-motion__fit"
              text={names}
              minFontSize={28}
            />
          </p>
        )}
        {subtitle && (
          <p className="pp-motion__subtitle" data-studio-element="subtitle">
            <StageFitText
              className="pp-motion__fit"
              as="span"
              text={subtitle}
              minFontSize={23}
            />
          </p>
        )}
        {imageUrl && <img className="pp-motion__photo" alt="" src={imageUrl} />}
      </div>
    </section>
  )
}

type PodiumEntry = {
  id?: string
  name: string
  score: number
}

export function hasPerfectPairPodium(teams: readonly PodiumEntry[]) {
  const [first, second, third, fourth] = teams
  return !!(
    first &&
    second &&
    third &&
    first.score > second.score &&
    second.score > third.score &&
    third.score > 0 &&
    (!fourth || third.score > fourth.score)
  )
}

export function PerfectPairPodium({
  teams,
  title,
  points,
  ...timing
}: Timing & {
  teams: readonly PodiumEntry[]
  title: string
  points: ReactNode
}) {
  return (
    <section
      className="pp-motion"
      data-testid="tadazz-leaderboard-screen"
      data-perfect-pair-scene="podium"
      data-studio-element="leaderboard"
      data-paused={timing.paused ? "" : undefined}
      data-static={
        timing.reducedMotion || (timing.elapsedMs ?? 0) >= 4000 ? "" : undefined
      }
    >
      <PerfectPairMotion clip="podium" {...timing} />
      <div className="pp-podium__heading" data-studio-element="title">
        <StageFitText
          className="pp-motion__fit"
          as="h2"
          text={title}
          minFontSize={36}
        />
      </div>
      {teams.slice(0, 3).map((team, index) => (
        <div
          className="pp-podium__entry"
          key={team.id ?? index}
          data-rank={index + 1}
        >
          <div className="pp-podium__name">
            <StageFitText
              className="pp-motion__fit"
              text={team.name}
              minFontSize={28}
            />
          </div>
          <bdi className="pp-podium__score" dir="ltr">
            {team.score.toLocaleString()} <small dir="auto">{points}</small>
          </bdi>
          <bdi className="pp-podium__rank" dir="ltr">
            {index + 1}
          </bdi>
        </div>
      ))}
    </section>
  )
}
