import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import {
  planTransition,
  runSteps,
} from "../../src/presentation/tadazz-show/show-director"
import type { ShowScene } from "../../src/presentation/tadazz-show/presentation-scene"
import type {
  StageQuestion,
  TadazzStageHandle,
} from "../../src/presentation/tadazz-show/TadazzStage"
import type {
  TadazzV4Cue,
  TadazzV4LivePlayback,
} from "../../src/presentation/tadazz-v4/types"
import type { ExtensionStateEnvelope } from "../../src/core"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { resultPlaybackElapsed } from "../../../packages/web/src/features/game/components/tadazz-show/result-playback-clock"
import { observeComposedPaint } from "../full-card-result-20261207/paint-observation"

type Mode =
  | "fresh-quiz"
  | "fresh-survey"
  | "legacy-scalar"
  | "imperative-preview"
  | "reader-unavailable"
interface Read {
  at: number
  elapsedMs: number | undefined
  timelineTime: number | null
}
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const element = document.getElementById("root")

if (!element) {
  throw new Error("Missing fixture root")
}

const root = createRoot(element)
const theme = resolveShowTheme({
  selection: { id: "school-files", version: "1.1.0", overrides: {} },
  role: "manager",
})
let stage = createRef<TadazzStageHandle>()
let revision = 0
let mode: Mode = "fresh-quiz"
let authority: ExtensionStateEnvelope | undefined = undefined
let playback: TadazzV4LivePlayback | undefined = undefined
let reads: Read[] = []
let cues: Array<{ name: string; at: number }> = []
let errors: string[] = []
let firstResult: ReturnType<typeof snapshot> | undefined = undefined
let commitClockObservation:
  | {
      at: number
      wallTime: number
      timelineTime: number | null
      clocks: Array<{
        startTime: number | null
        currentTime: number | null
        timelineTime: number | null
        playbackRate: number
        pending: boolean
      }>
    }
  | undefined = undefined
let transitionSettled = false
let plan: string[] = []
const clockIds = new WeakMap<Animation, number>()
let clockSerial = 0
const question: StageQuestion = {
  key: "Independent School clock question#1",
  question: "Independent School clock question",
  number: 1,
  totalQuestions: 1,
  options: ["One", "Two", "Three", "Four"].map((label) => ({ label })),
}
const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
function handle() {
  if (!stage.current) {
    throw new Error("Original adapter has not committed")
  }

  return stage.current
}
function authorityElapsed() {
  return resultPlaybackElapsed(authority, 0)
}
function readAuthority() {
  const elapsedMs =
    mode === "reader-unavailable" ? undefined : authorityElapsed()
  reads.push({
    at: performance.now(),
    elapsedMs,
    timelineTime:
      typeof document.timeline.currentTime === "number"
        ? document.timeline.currentTime
        : null,
  })

  return elapsedMs
}
function snapshot() {
  const native = document.querySelector<HTMLElement>(".tzv4-stage")
  const school = native
    ?.querySelector(".bms-quiz")
    ?.closest(".sf-original.bms-stage")
  const clocks = (native?.getAnimations({ subtree: true }) ?? [])
    .filter((animation) => animation.id === "tadazz-result-clock")
    .map((animation) => {
      if (!clockIds.has(animation)) {
        clockSerial += 1
        clockIds.set(animation, clockSerial)
      }

      return {
        identity: clockIds.get(animation),
        playState: animation.playState,
        startTime:
          typeof animation.startTime === "number" ? animation.startTime : null,
        timelineTime:
          typeof animation.timeline?.currentTime === "number"
            ? animation.timeline.currentTime
            : null,
        playbackRate: animation.playbackRate,
        pending: animation.pending,
        currentTime:
          typeof animation.currentTime === "number"
            ? animation.currentTime
            : null,
        duration: animation.effect?.getTiming().duration,
      }
    })

  return {
    at: performance.now(),
    wallTime: Date.now(),
    nativeScene: native?.dataset.v4Scene,
    questionKey: native?.dataset.questionKey,
    originalFamily: native?.dataset.originalFamily,
    schoolPaused: school?.getAttribute("data-paused"),
    stagePaint: observeComposedPaint(native),
    headingPaint: observeComposedPaint(
      native?.querySelector(".q-text") ?? null,
    ),
    clocks,
    expectedElapsedMs: mode.startsWith("fresh")
      ? authorityElapsed()
      : undefined,
    reads: [...reads],
    commitClockObservation,
    cues: [...cues],
    errors: [...errors],
    transitionSettled,
    plan: [...plan],
    cards: [
      ...(native?.querySelectorAll<HTMLElement>("[data-v4-choice]") ?? []),
    ].map((card) => ({
      index: card.getAttribute("data-index"),
      classes: [...card.classList],
      percentage: card.querySelector(".tz-result-number")?.textContent,
      paint: observeComposedPaint(card),
      layerPaint: observeComposedPaint(
        card.querySelector("[data-full-card-result-fill]"),
      ),
      labelPaint: observeComposedPaint(card.querySelector(".tz-result-number")),
    })),
  }
}
function cue(value: TadazzV4Cue) {
  cues.push({ name: value.name, at: performance.now() })

  if (value.name !== "scene:survey-results" || firstResult) {
    return
  }

  const currentRevision = revision
  // Observe after the synchronous native commit, before another rendering frame.
  // This only reads native timing; it does not seek, finish, pause or play effects.
  queueMicrotask(() => {
    if (currentRevision !== revision || commitClockObservation) {
      return
    }

    const native = document.querySelector<HTMLElement>(".tzv4-stage")
    const clocks = (native?.getAnimations({ subtree: true }) ?? [])
      .filter((animation) => animation.id === "tadazz-result-clock")
      .map((animation) => ({
        startTime:
          typeof animation.startTime === "number" ? animation.startTime : null,
        currentTime:
          typeof animation.currentTime === "number"
            ? animation.currentTime
            : null,
        timelineTime:
          typeof animation.timeline?.currentTime === "number"
            ? animation.timeline.currentTime
            : null,
        playbackRate: animation.playbackRate,
        pending: animation.pending,
      }))
    commitClockObservation = {
      at: performance.now(),
      wallTime: Date.now(),
      timelineTime:
        typeof document.timeline.currentTime === "number"
          ? document.timeline.currentTime
          : null,
      clocks,
    }
  })
  void frame()
    .then(() => {
      if (currentRevision === revision && !firstResult) {
        firstResult = snapshot()
      }
    })
    .catch((error: unknown) => errors.push(String(error)))
}
function render() {
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ShowThemeScope theme={theme}>
          <TadazzV4StageAdapter
            key={revision}
            ref={stage}
            reducedMotion={false}
            livePlayback={playback}
            onCue={cue}
          />
        </ShowThemeScope>
      </I18nextProvider>,
    ),
  )
}
function currentResultState(now: number): ExtensionStateEnvelope {
  return {
    v: 1,
    gameId: "synthetic-native-component-only",
    seq: 1,
    epoch: 1,
    questionId: "00000000-0000-4000-8000-000000000041",
    phase: "responses",
    startedAt: now,
    pause: {
      paused: false,
      remainingMs: null,
      deadline: null,
      phase: "responses",
      epoch: 1,
    },
    extras: { resultPlayback: { elapsedMs: 0, sampledAt: now } },
  }
}
const api = {
  async start(selected: Mode) {
    mode = selected
    revision += 1
    stage = createRef<TadazzStageHandle>()
    authority = undefined
    playback =
      selected === "imperative-preview"
        ? undefined
        : { paused: false, transportKey: "independent-component" }
    reads = []
    cues = []
    errors = []
    firstResult = undefined
    commitClockObservation = undefined
    transitionSettled = false
    plan = []
    render()
    await frame()
    await handle().showQuestion(question)
    // The real native countdown runs; the original lock method ends it.
    void handle().openVoting(25, Date.now() + 25000, question)
    await frame()
    authority = currentResultState(Date.now())

    if (selected !== "imperative-preview") {
      playback = {
        paused: false,
        transportKey: "independent-component",
        resultElapsedMs: selected === "reader-unavailable" ? 5000 : 0,
        ...(selected === "legacy-scalar"
          ? {}
          : { readResultElapsedMs: readAuthority }),
      }
      render()
    }

    const previous: ShowScene = {
      kind: "voting",
      key: "independent-voting",
      question,
      questionType: "single",
      seconds: 25,
      remainingSeconds: 25,
      totalPlayers: 3,
      answers: question.options.map((option) => option.label),
    }
    const next: ShowScene = {
      kind: "results",
      key: "independent-results",
      question,
      questionType: "single",
      reveal: {
        counts: [2, 0, 1, 0],
        mode: selected === "fresh-survey" ? "survey" : "quiz",
        solutions: selected === "fresh-survey" ? undefined : [3],
      },
    }
    const steps = planTransition(previous, next, {
      questionKey: handle().questionKey,
      mode: handle().mode,
    })
    plan = steps.map((step) => step.op)
    void runSteps(handle(), steps, () => true)
      .then((settled) => {
        transitionSettled = settled
      })
      .catch((error: unknown) => errors.push(String(error)))

    return { plan, startedAt: authority.startedAt }
  },
  snapshot() {
    return { firstResult, current: snapshot() }
  },
  async presence() {
    if (!playback) {
      throw new Error("Presence requires live authority")
    }

    playback = {
      ...playback,
      resultElapsedMs: (playback.resultElapsedMs ?? 0) + 1,
    }
    render()
    await frame()

    return snapshot()
  },
  async pause() {
    if (!authority || !playback || !mode.startsWith("fresh")) {
      throw new Error("Pause control requires the synthetic live authority")
    }

    const frozen = authorityElapsed()

    if (frozen === undefined) {
      throw new Error("Missing authority")
    }

    authority = {
      ...authority,
      pause: {
        paused: true,
        remainingMs: null,
        deadline: null,
        phase: "responses",
        epoch: 1,
      },
      extras: { resultPlayback: { elapsedMs: frozen, sampledAt: Date.now() } },
    }
    playback = { ...playback, paused: true, resultElapsedMs: frozen }
    render()
    await frame()

    return snapshot()
  },
  async resume() {
    if (!authority || !playback) {
      throw new Error("Missing live authority")
    }

    const frozen = authorityElapsed()

    if (frozen === undefined) {
      throw new Error("Missing frozen authority")
    }

    authority = {
      ...authority,
      pause: {
        paused: false,
        remainingMs: null,
        deadline: null,
        phase: "responses",
        epoch: 1,
      },
      extras: { resultPlayback: { elapsedMs: frozen, sampledAt: Date.now() } },
    }
    playback = { ...playback, paused: false, resultElapsedMs: frozen }
    render()
    await frame()

    return snapshot()
  },
}
Object.assign(window, { nativeResultClockQA: api })
