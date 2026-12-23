import { isAroundTheWorldTheme } from "../../core/show-themes/around-the-world"
import {
  AroundTheWorldGobletLight,
  AroundTheWorldMotion,
} from "../celebrations/AroundTheWorldMotion"
import { useState, type CSSProperties, type ReactNode } from "react"
import { GoldTrophy } from "./GoldTrophy"
import { FINALE } from "./motion-spec"
import { PerfectPairMotion } from "../perfect-pair-instructions/PerfectPairMotion"
import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import { BIG12_DESIGN_ID } from "../../core/big12-scene"
import { Big12Motion } from "../celebrations/Big12Motion"
import { useOptionalShowTheme } from "../show-themes/context"
import { BirthdayMotionLayer } from "../celebrations/BirthdayMotion"
import { ThroughTheYearsMotion } from "../celebrations/ThroughTheYearsMotion"
import { isThroughTheYearsTheme } from "../../core/show-themes/through-the-years"
import "./winner-celebration.css"

interface WinnerMotionProps {
  paused?: boolean
  reducedMotion?: boolean
}

const birthdayConfetti = ["#e9b653", "#3a63cc", "#fff0c4", "#d99a3a", "#6f93ee"]

export function WinnerTrophy({
  paused = false,
  reducedMotion = false,
  className,
  testId = "tadazz-winner-trophy",
}: WinnerMotionProps & { className?: string; testId?: string }) {
  return (
    <div
      className={["tdz-winner-trophy", className].filter(Boolean).join(" ")}
      data-celebration-paused={paused}
      data-celebration-static={reducedMotion}
      data-testid={testId}
      aria-hidden="true"
    >
      <GoldTrophy
        paused={paused || reducedMotion}
        polished
        className="tdz-winner-trophy-model"
      />
      <i className="tdz-winner-trophy-glint tdz-winner-trophy-glint-left" />
      <i className="tdz-winner-trophy-glint tdz-winner-trophy-glint-right" />
    </div>
  )
}

export function WinnerConfetti({
  paused = false,
  reducedMotion = false,
  delayMs = 0,
  elapsedMs = 0,
  themeId,
}: WinnerMotionProps & {
  delayMs?: number
  elapsedMs?: number
  themeId?: string
}) {
  const [elapsedOnMount] = useState(elapsedMs)
  // The birthday stage is royal blue and gold; the Classic mix is neon.
  const birthday = themeId === "birthday-spotlight"
  const colors = birthday ? birthdayConfetti : FINALE.confettiColors

  return (
    <div
      className="tdz-winner-confetti"
      data-winner-confetti=""
      data-winner-theme={themeId}
      data-celebration-paused={paused}
      data-celebration-static={reducedMotion}
      aria-hidden="true"
    >
      {Array.from({ length: FINALE.confettiCount }, (_, index) => (
        <span
          className="tdz-winner-confetti-track"
          key={index}
          style={
            {
              "--confetti-x": `${(index * 137.507764) % 100}%`,
              "--confetti-drift": `${Math.round(Math.sin(index * 19) * 110)}px`,
              "--confetti-color":
                colors[index % colors.length],
              "--confetti-width": `${5 + (index % 4) * 2}px`,
              "--confetti-height": `${9 + (index % 5) * 2}px`,
              "--confetti-delay": `${delayMs - elapsedOnMount + (index % 7) * 24}ms`,
              "--confetti-duration": `${2250 + (index % 7) * 180}ms`,
              "--confetti-spin": `${(index % 2 ? -1 : 1) * (360 + (index % 5) * 96)}deg`,
            } as CSSProperties
          }
        >
          <i />
        </span>
      ))}
      {themeId === "birthday-spotlight" &&
        Array.from({ length: 6 }, (_, index) => (
          <i
            key={index}
            className="tdz-winner-balloon"
            style={
              {
                // Beside the birthday trophy and name, never across them.
                "--balloon-x": birthday
                  ? `${index < 3 ? 1 + index * 5 : 86 + (index - 3) * 5}%`
                  : `${index < 3 ? 5 + index * 8 : 70 + (index - 3) * 9}%`,
                "--balloon-color": colors[index % colors.length],
                "--balloon-delay": `${delayMs - elapsedOnMount + (index % 3) * 170}ms`,
              } as CSSProperties
            }
          />
        ))}
    </div>
  )
}

/** Long names use smaller type, so that no word leaves the clear wall. */
function winnerNameFit(names: readonly string[]): number {
  const text = names.join(" & ")
  const word = Math.max(1, ...text.split(/\s+/u).map((part) => part.length))

  return Math.min(1, 9 / word, Math.sqrt(26 / Math.max(1, text.length)))
}

export function ScoredWinnerStage({
  names,
  score,
  title,
  subtitle,
  paused,
  reducedMotion,
  elapsedMs,
  themeId,
  backdrop,
  suppliedArt,
  testId = "tadazz-finale-screen",
}: WinnerMotionProps & {
  names: readonly string[]
  score?: string
  title?: string
  subtitle?: string
  elapsedMs?: number
  themeId?: string
  backdrop?: ReactNode
  suppliedArt?: "staff-party"
  testId?: string | null
}) {
  const birthday = themeId === "birthday-spotlight"
  const big12 = themeId === BIG12_DESIGN_ID
  const definition = useOptionalShowTheme()?.definition
  const perfectPair = isPerfectPairTheme(definition)
  const throughYears = isThroughTheYearsTheme(definition)
  const world = isAroundTheWorldTheme(definition)
  const [motionPosterUnavailable, setMotionPosterUnavailable] = useState(false)

  return (
    <section
      className="tdz-scored-winner"
      data-testid={testId}
      data-birthday-winner={birthday ? "" : undefined}
      data-big12-motion-winner={big12 ? "" : undefined}
      data-perfect-pair-winner={perfectPair ? "" : undefined}
      data-through-years-winner={throughYears ? "" : undefined}
      data-world-winner={world ? "" : undefined}
      data-supplied-winner-art={suppliedArt}
    >
      {big12 ? (
        <Big12Motion
          clip="winner"
          paused={paused}
          elapsedMs={elapsedMs}
          reducedMotion={reducedMotion}
          onPosterUnavailable={() => setMotionPosterUnavailable(true)}
        />
      ) : perfectPair ? (
        <PerfectPairMotion
          clip="winner"
          paused={paused}
          reducedMotion={reducedMotion}
          elapsedMs={elapsedMs}
          onPosterUnavailable={() => setMotionPosterUnavailable(true)}
          onSweep={(playing) => {
            if (playing) {
              setMotionPosterUnavailable(false)
            }
          }}
        />
      ) : birthday ? (
        <BirthdayMotionLayer
          clip="winner"
          paused={paused}
          reducedMotion={reducedMotion}
          elapsedMs={elapsedMs}
          onPosterUnavailable={() => setMotionPosterUnavailable(true)}
          onSweep={(playing) => {
            if (playing) {
              setMotionPosterUnavailable(false)
            }
          }}
        />
      ) : throughYears ? (
        <ThroughTheYearsMotion
          clip="winner"
          paused={paused}
          reducedMotion={reducedMotion}
          elapsedMs={elapsedMs}
          onPosterUnavailable={() => setMotionPosterUnavailable(true)}
        />
      ) : world ? (
        <>
          <AroundTheWorldMotion
            clip="winner"
            paused={paused}
            reducedMotion={reducedMotion}
            elapsedMs={elapsedMs}
            onPosterUnavailable={() => setMotionPosterUnavailable(true)}
          />
          <AroundTheWorldGobletLight
            paused={paused}
            reducedMotion={reducedMotion}
          />
        </>
      ) : (
        backdrop
      )}
      {/* The Staff film has its own paper; more would cross the name. */}
      {!suppliedArt && !big12 && !perfectPair && (!(throughYears || world) || motionPosterUnavailable) && (
        <WinnerConfetti
          paused={paused}
          reducedMotion={reducedMotion}
          elapsedMs={elapsedMs}
          themeId={themeId}
        />
      )}
      {!suppliedArt &&
        // Every film and its poster already show the one trophy; drawing the flat
        // model until the film started left a second cup beside the name.
        (!(big12 || birthday || perfectPair || throughYears || world) ||
          motionPosterUnavailable) && (
          <WinnerTrophy paused={paused} reducedMotion={reducedMotion} />
        )}
      <div
        className="tdz-scored-winner-copy"
        style={
          suppliedArt
            ? ({ "--winner-name-fit": winnerNameFit(names) } as CSSProperties)
            : undefined
        }
      >
        {title && (
          <p data-studio-element="title" dir="auto">
            {title}
          </p>
        )}
        {names.length > 0 && (
          <h1
            data-testid="tadazz-winner-name"
            data-long-name={
              world && names.join(" & ").length > 16 ? "" : undefined
            }
            dir="auto"
          >
            {names.join(" & ")}
          </h1>
        )}
        {score && <strong>{score}</strong>}
        {subtitle && (
          <p data-studio-element="subtitle" dir="auto">
            {subtitle}
          </p>
        )}
      </div>
    </section>
  )
}
