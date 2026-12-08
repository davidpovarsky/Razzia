import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { PlatformControlsProvider } from "../../src/presentation/platform-controls"
import Button from "../../../packages/web/src/components/Button"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4StageHandle,
  TadazzV4Data,
  TadazzV4Cue,
} from "../../src/presentation/tadazz-v4/types"
interface VerdictConfig {
  dir?: "ltr" | "rtl"
  theme?: string
  version?: string
  survey?: boolean
  elapsedMs?: TadazzV4Data["resultElapsedMs"]
  reduced?: boolean
  paused?: boolean
}
type RecordedCue = TadazzV4Cue & { at: number }

function requireFixtureValue<Value>(
  value: Value | null | undefined,
  message: string,
): Value {
  if (value === null || value === undefined) {
    throw new Error(message)
  }

  return value
}

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const root = createRoot(
  requireFixtureValue(document.getElementById("root"), "Missing fixture root"),
)
let serial = 0,
  config: VerdictConfig = {},
  stage = createRef<TadazzV4StageHandle>(),
  cues: RecordedCue[] = []
const frame = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()))
  })
function render() {
  document.documentElement.dir = config.dir ?? "ltr"
  const theme = resolveShowTheme({
    selection: {
      id: config.theme ?? "family-mixup",
      version: config.version ?? "1.1.0",
      overrides: {},
    },
    role: "spectator",
  })
  const data: TadazzV4Data = {
    question:
      config.dir === "rtl" ? "איזו תשובה נכונה?" : "Which answer is correct?",
    questionKey: `badge:${serial}`,
    number: 1,
    totalQuestions: 2,
    answerCount: 5,
    answers: (config.dir === "rtl"
      ? ["אחת", "שתיים", "שלוש", "ארבע", "חמש"]
      : ["One", "Two", "Three", "Four", "Five"]
    ).map((title) => ({ title })),
    counts: [0, 1, 0, 0, 0],
    percentages: [0, 100, 0, 0, 0],
    solutions: config.survey ? undefined : [1],
    mode: config.survey ? "survey" : "quiz",
    cardsAlreadyOnStage: true,
    questionAlreadyOnStage: true,
    resultElapsedMs: config.elapsedMs ?? 0,
    labels:
      config.dir === "rtl"
        ? { correctAnswer: "תשובה נכונה", audienceFavourite: "בחירת הקהל" }
        : undefined,
  }
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <PlatformControlsProvider Button={Button}>
          <ShowThemeScope theme={theme}>
            <TadazzV4Stage
              key={serial}
              ref={stage}
              initialScene="survey-results"
              initialData={data}
              reducedMotion={Boolean(config.reduced)}
              livePlayback={{
                paused: config.paused !== false,
                resultElapsedMs: config.elapsedMs ?? 0,
                transportKey: `qa:${serial}`,
              }}
              onCue={(cue) => cues.push({ ...cue, at: performance.now() })}
            />
          </ShowThemeScope>
        </PlatformControlsProvider>
      </I18nextProvider>,
    ),
  )
}
function geometry() {
  const box = (node: Element | null) => {
    if (!node) {
      return null
    }

    const b = node.getBoundingClientRect()

    return {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      right: b.right,
      bottom: b.bottom,
    }
  }

  return {
    cards: [...document.querySelectorAll<HTMLElement>("[data-v4-choice]")].map(
      (node) => {
        const badge = requireFixtureValue(
            node.querySelector<HTMLElement>(".answer-result-badge"),
            "Missing badge element",
          ),
          title = requireFixtureValue(
            node.querySelector<HTMLElement>(".answer-title"),
            "Missing title element",
          ),
          pct = requireFixtureValue(
            node.querySelector<HTMLElement>(".result-percentage"),
            "Missing pct element",
          ),
          bar = node.querySelector<HTMLElement>(".result-track")

        return {
          index: node.dataset.v4Choice,
          source: node.dataset.controlSource,
          correct: node.classList.contains("is-correct"),
          card: box(node),
          badge: box(badge),
          title: box(title),
          percentage: box(pct),
          bar: box(bar),
          number: box(node.querySelector(".answer-index")),
          label: box(badge.querySelector(".answer-result-label")),
          badgePosition: getComputedStyle(badge).position,
          badgeHidden: badge.getAttribute("aria-hidden"),
          badgeVisibility: getComputedStyle(badge).visibility,
          badgeDisplay: getComputedStyle(badge).display,
          titleSize: getComputedStyle(
            title.querySelector(".stage-fit-text") ?? title,
          ).fontSize,
          badgeParent: badge.parentElement?.tagName,
          cardTransform: getComputedStyle(node).transform,
          labelText: badge.textContent,
          percentageText: pct.textContent,
        }
      },
    ),
    clock: document
      .getAnimations()
      .filter((a) => a.id === "tadazz-result-clock")
      .map((a) => ({ at: Number(a.currentTime), state: a.playState })),
    cues: [...cues],
    overflow:
      document.documentElement.scrollWidth > innerWidth ||
      document.documentElement.scrollHeight > innerHeight,
  }
}
Object.assign(window, {
  badgeQA: {
    async load(next: VerdictConfig) {
      config = next
      serial += 1
      cues = []
      stage = createRef<TadazzV4StageHandle>()
      render()
      await frame()
      await new Promise((r) => {
        setTimeout(r, 120)
      })

      return geometry()
    },
    async patch(next: VerdictConfig) {
      config = { ...config, ...next }
      render()
      await frame()

      return geometry()
    },
    sample: geometry,
    async unmount() {
      flushSync(() => root.render(null))
      await frame()
    },
  },
})
