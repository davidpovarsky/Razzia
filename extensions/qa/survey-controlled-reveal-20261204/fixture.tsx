import type { ComponentProps } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { TadazzSurveyCards } from "../../src/presentation/tadazz-answer-cards"
import { PlatformControlsProvider } from "../../src/presentation/platform-controls"
import Button from "../../../packages/web/src/components/Button"
import { calculateRevealState } from "../../src/presentation/reveal-timeline"

interface SurveyConfig {
  dir?: "ltr" | "rtl"
  reduced?: boolean
  elapsedMs?: number
  epoch?: string | number
  startedAt?: ComponentProps<typeof TadazzSurveyCards>["serverRevealStartedAt"]
  controlled?: boolean
  paused?: boolean
  leaderLabel?: ComponentProps<typeof TadazzSurveyCards>["leaderLabel"]
}

function requireFixtureValue<Value>(
  value: Value | null | undefined,
  message: string,
): Value {
  if (value === null || value === undefined) {
    throw new Error(message)
  }

  return value
}

const root = createRoot(
  requireFixtureValue(document.getElementById("root"), "Missing fixture root"),
)
const nativeRAF = window.requestAnimationFrame.bind(window)
let rafRequests = 0
window.requestAnimationFrame = (callback) => {
  rafRequests += 1

  return nativeRAF(callback)
}
let serial = 0
let config: SurveyConfig = {}
const target = { 0: 80, 1: 20 }
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 90)
  })
const slot = {
  preset: "none",
  durationMs: 800,
  timing: "simultaneous",
  staggerMs: 90,
} as const
const animations = {
  questionEntrance: slot,
  answerEntrance: slot,
  answerBadgeEntrance: slot,
  resultsRevealEntrance: { ...slot, preset: "fade", durationMs: 8000 },
} as const
function render() {
  document.documentElement.dir = config.dir ?? "ltr"
  const state = calculateRevealState(
    {
      timelineKey: String(serial),
      startedAt: 0,
      targetPercentages: target,
      reducedMotion: Boolean(config.reduced),
      isSurvey: true,
    },
    config.elapsedMs ?? 0,
  )
  flushSync(() =>
    root.render(
      <PlatformControlsProvider Button={Button}>
        <TadazzSurveyCards
          key={serial}
          epochKey={String(config.epoch ?? serial)}
          answers={["First choice", "Second choice"]}
          responses={[80, 20]}
          percentages={target}
          resultStage
          readOnly
          isSurvey
          serverRevealStartedAt={config.startedAt ?? Date.now() - 10000}
          {...(config.controlled === false
            ? {}
            : {
                revealState: state,
                revealPaused: Boolean(config.paused),
                revealElapsedMs: config.elapsedMs ?? 0,
              })}
          animations={animations}
          leaderLabel={config.leaderLabel ?? "Audience Favourite"}
          coLeaderLabel="Joint favourite"
          votesLabel={() => "votes"}
          resultsAriaLabel="Survey results"
        />
      </PlatformControlsProvider>,
    ),
  )
}
function sample() {
  return {
    at: performance.now(),
    rafRequests,
    state: document
      .querySelector("[data-result-state]")
      ?.getAttribute("data-result-state"),
    percentages: [
      ...document.querySelectorAll(".tdz-answer-card__percentage"),
    ].map((n) => n.textContent),
    bars: [
      ...document.querySelectorAll<HTMLElement>(".tdz-answer-card__progress"),
    ].map((n) => n.style.width),
    aria: [...document.querySelectorAll(".tdz-answer-card")].map((n) =>
      n.getAttribute("aria-label"),
    ),
    leaders: [...document.querySelectorAll('[data-leader="true"]')].map((n) =>
      n.getAttribute("data-answer-index"),
    ),
    correct: [...document.querySelectorAll(".is-correct,[data-correct=true]")]
      .length,
    controls: [...document.querySelectorAll("[data-control-source]")].map((n) =>
      n.getAttribute("data-control-source"),
    ),
    animations: document.getAnimations().map((a) => ({
      currentTime: Number(a.currentTime),
      playState: a.playState,
      opacity:
        a.effect instanceof KeyframeEffect && a.effect.target instanceof Element
          ? getComputedStyle(a.effect.target).opacity
          : null,
    })),
    overflow:
      document.documentElement.scrollWidth > innerWidth ||
      document.documentElement.scrollHeight > innerHeight,
  }
}
Object.assign(window, {
  surveyQA: {
    async load(next: SurveyConfig) {
      config = next
      serial += 1
      render()
      await settle()

      return sample()
    },
    async patch(next: SurveyConfig) {
      config = { ...config, ...next }
      render()
      await settle()

      return sample()
    },
    async unmount() {
      flushSync(() => root.render(null))
      await settle()

      return sample()
    },
    sample,
  },
})
