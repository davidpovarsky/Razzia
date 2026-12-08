import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type { TadazzV4StageHandle } from "../../src/presentation/tadazz-v4/types"
import { usePackageRevealClock } from "../../src/presentation/package-runtime/use-package-reveal"
import { calculateRevealState } from "../../src/presentation/reveal-timeline"
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const root = createRoot(document.getElementById("root")!)
let stage = createRef<TadazzV4StageHandle>()
let serial = 0
let config: any = {}
let cues: any[] = []
let completed: any[] = []
const frame = () =>
  new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  )
function PackageProbe({ value }: { value: any }) {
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
  )!

  if (!def) {
    throw Error("Missing theme")
  }

  const theme = resolveShowTheme({
    selection: { id: def.id, version: def.version, overrides: {} },
    role: "spectator",
  })
  const data: any = {
    question: "Which answer matches this question?",
    questionKey: "qa:" + serial,
    number: 1,
    answerCount: 4,
    answers: [
      { title: "Answer One" },
      { title: "Answer Two" },
      { title: "Answer Three" },
      { title: "Answer Four" },
    ],
    counts: [20, 10, 60, 10],
    percentages: [20, 10, 60, 10],
    solutions: config.survey ? undefined : [2],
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
            initialScene="survey-results"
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
          <PackageProbe key={"p" + serial} value={config} />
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
    async load(next: any) {
      config = next
      serial++
      cues = []
      completed = []
      stage = createRef<TadazzV4StageHandle>()
      render()
      await frame()

      return { started: performance.now() }
    },
    async seek(ms: number) {
      for (const a of document
        .querySelector(".tzv4-stage")!
        .getAnimations({ subtree: true })) {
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
    async patch(next: any) {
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
        percentages: [...document.querySelectorAll(".result-percentage")].map(
          (x) => x.textContent,
        ),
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
