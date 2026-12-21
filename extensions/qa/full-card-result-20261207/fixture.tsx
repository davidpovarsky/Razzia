import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4Answer,
  TadazzV4Cue,
  TadazzV4Data,
  TadazzV4Scene,
  TadazzV4StageHandle,
} from "../../src/presentation/tadazz-v4/types"
import { usePackageRevealClock } from "../../src/presentation/package-runtime/use-package-reveal"
import { calculateRevealState } from "../../src/presentation/reveal-timeline"
// BEGIN additive full-card paint import
import { observeComposedPaint } from "./paint-observation"
// END additive full-card paint import

interface FixtureConfig {
  theme?: string
  version?: string
  scene?: TadazzV4Scene
  counts?: number[]
  solutions?: number[]
  survey?: boolean
  showPercentages?: boolean
  imageAnswers?: boolean
  photo?: boolean
  resultElapsedMs?: number
  reduced?: boolean
  livePaused?: boolean
  package?: boolean
  startedAt?: number
  elapsedMs?: number
  paused?: boolean
}

function requiredElement<T extends Element>(
  element: T | null,
  description: string,
): T {
  if (element === null) {
    throw new Error(`Missing full-card fixture ${description}`)
  }

  return element
}

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const root = createRoot(
  requiredElement(document.getElementById("root"), "root"),
)
let stage = createRef<TadazzV4StageHandle>()
let serial = 0
let config: FixtureConfig = {}
let cues: Array<TadazzV4Cue & { at: number }> = []
let completed: number[] = []
const frame = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()))
  })
function PackageProbe({ value }: { value: FixtureConfig }) {
  const clock = usePackageRevealClock({
    active: true,
    identity: String(serial),
    startedAt: value.startedAt,
    elapsedMs: value.elapsedMs,
    paused: Boolean(value.paused),
    hasCorrectAnswer: !value.survey,
    reducedMotion: Boolean(value.reduced),
  })

  return (
    <output
      data-package-stage={clock.stage}
      data-package-elapsed={clock.elapsedMs}
    >
      {clock.stage}
    </output>
  )
}
function render() {
  const def = showThemeRegistry.get(
    config.theme ?? "family-mixup",
    config.version ?? "1.1.0",
  )

  if (!def) {
    throw Error("Missing theme")
  }

  const theme = resolveShowTheme({
    selection: { id: def.id, version: def.version, overrides: {} },
    role: "spectator",
  })
  const data: TadazzV4Data = {
    question: "Which answer matches this question?",
    questionKey: `qa:${serial}`,
    number: 1,
    answerCount: config.counts?.length ?? 4,
    answers: Array.from(
      { length: config.counts?.length ?? 4 },
      (_, index): TadazzV4Answer => ({
        title: [
          "Answer One",
          "Answer Two",
          "Answer Three",
          "Answer Four",
          "Answer Five",
        ][index],
        ...(config.imageAnswers
          ? {
              imageUrl: `data:image/svg+xml,${encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#849ac8"/><circle cx="200" cy="200" r="90" fill="#efce87"/></svg>',
              )}`,
              display: "both",
            }
          : {}),
      }),
    ),
    counts: config.counts ?? [20, 10, 60, 10],
    percentages: config.counts ?? [20, 10, 60, 10],
    solutions: config.survey ? undefined : (config.solutions ?? [2]),
    showPercentages: config.showPercentages,
    ...(config.photo
      ? {
          photoLayout: true,
          questionImage:
            "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Crect width='400' height='400' fill='%23849ac8'/%3E%3Ccircle cx='200' cy='200' r='90' fill='%23efce87'/%3E%3C/svg%3E",
        }
      : {}),
    mode: config.survey ? "survey" : "quiz",
    cardsAlreadyOnStage: true,
    questionAlreadyOnStage: true,
    ...(config.resultElapsedMs !== undefined
      ? { resultElapsedMs: config.resultElapsedMs }
      : {}),
  }
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ShowThemeScope theme={theme}>
          <TadazzV4Stage
            key={serial}
            ref={stage}
            initialScene={config.scene ?? "survey-results"}
            initialData={data}
            reducedMotion={Boolean(config.reduced)}
            livePlayback={
              config.livePaused === undefined
                ? undefined
                : { paused: config.livePaused }
            }
            onCue={(cue) => cues.push({ ...cue, at: performance.now() })}
            onComplete={() => completed.push(performance.now())}
          />
        </ShowThemeScope>
        {config.package ? (
          <PackageProbe key={`p${serial}`} value={config} />
        ) : null}
      </I18nextProvider>,
    ),
  )
}
Object.assign(window, {
  revealQA: {
    catalog: showThemeRegistry.list().map((d) => ({
      id: d.id,
      version: d.version,
      renderer: d.rendererId,
      slots: Object.keys(d.slots),
    })),
    async load(next: FixtureConfig) {
      config = next
      serial += 1
      cues = []
      completed = []
      stage = createRef<TadazzV4StageHandle>()
      render()
      await frame()

      return { started: performance.now() }
    },
    async seek(ms: number) {
      for (const a of requiredElement(
        document.querySelector(".tzv4-stage"),
        "stage",
      ).getAnimations({ subtree: true })) {
        a.pause()
        a.currentTime = ms
      }
      await frame()
    },
    pause() {
      stage.current?.pause()
    },
    resume() {
      stage.current?.resume()
    },
    skip() {
      stage.current?.skipToEnd()
    },
    async patch(next: Partial<FixtureConfig>) {
      config = { ...config, ...next }
      render()
      await frame()
    },
    async stop() {
      stage.current?.stop()
      await frame()
    },
    async unmount() {
      flushSync(() => root.render(null))
      await frame()
    },
    sample() {
      return {
        // BEGIN additive full-card stage observation
        stagePaint: observeComposedPaint(document.querySelector(".tzv4-stage")),
        // END additive full-card stage observation
        at: performance.now(),
        cues: [...cues],
        completed: [...completed],
        correct: [...document.querySelectorAll(".is-correct")].map((x) =>
          x.getAttribute("data-v4-choice"),
        ),
        favourite: [...document.querySelectorAll(".is-favourite")].map((x) =>
          x.getAttribute("data-v4-choice"),
        ),
        labels: [...document.querySelectorAll("[data-v4-choice]")].map((x) =>
          x.getAttribute("aria-label"),
        ),
        badges: [...document.querySelectorAll(".answer-result-badge")].map(
          (x) => ({
            hidden: x.getAttribute("aria-hidden"),
            visible: getComputedStyle(x).visibility,
            opacity: getComputedStyle(x).opacity,
          }),
        ),
        percentages: [
          ...document.querySelectorAll(
            ".result-percentage, .photo-choice-result",
          ),
        ].map((x) => x.textContent),
        cards: [
          ...document.querySelectorAll<HTMLElement>(
            '[data-v4="answer-cards"] [data-v4-choice]',
          ),
        ].map((card) => {
          const layer = requiredElement(
            card.querySelector<HTMLElement>("[data-full-card-result-fill]"),
            "result layer",
          )
          const fill = requiredElement(
            layer.querySelector<HTMLElement>(".result-track-fill"),
            "result fill",
          )
          const label = card.querySelector<HTMLElement>(
            ".result-percentage, .photo-choice-result",
          )
          const container = requiredElement(
            layer.parentElement,
            "result container",
          )
          const style = getComputedStyle(fill)
          const matrix = new DOMMatrix(
            style.transform === "none" ? undefined : style.transform,
          )
          const r = layer.getBoundingClientRect(),
            parent = container.getBoundingClientRect()

          return {
            // BEGIN additive full-card element observations
            paint: {
              card: observeComposedPaint(card),
              container: observeComposedPaint(container),
              layer: observeComposedPaint(layer),
              label: observeComposedPaint(label),
            },
            // END additive full-card element observations
            index: card.dataset.v4Choice,
            correct: card.classList.contains("is-correct"),
            incorrect: card.classList.contains("is-incorrect"),
            percentage: label?.textContent ?? "",
            labelVisible: label
              ? getComputedStyle(label).visibility === "visible"
              : false,
            width: r.width,
            height: r.height,
            containerWidth: parent.width,
            containerHeight: parent.height,
            progress: matrix.a,
            accent: getComputedStyle(card)
              .getPropertyValue("--result-card-accent")
              .trim(),
            background: style.backgroundColor,
            layerOpacity: getComputedStyle(layer).opacity,
            borderRadius: getComputedStyle(layer).borderRadius,
            stacking: getComputedStyle(layer).zIndex,
          }
        }),
        package: document
          .querySelector("[data-package-stage]")
          ?.getAttribute("data-package-stage"),
      }
    },
    pure(now: number, reduced: boolean) {
      return calculateRevealState(
        {
          timelineKey: "qa",
          startedAt: 0,
          reducedMotion: reduced,
          targetPercentages: { 0: 60, 1: 40 },
        },
        now,
      )
    },
  },
})
