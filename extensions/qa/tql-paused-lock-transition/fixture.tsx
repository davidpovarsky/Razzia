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

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const element = document.getElementById("root")

if (!element) {
  throw Error("Missing fixture root")
}

const root = createRoot(element)
let stage = createRef<TadazzStageHandle>()
let revision = 0
let playback: TadazzV4LivePlayback | undefined = undefined
let cues: Array<TadazzV4Cue & { at: number }> = []
let states: Array<{ mode: string; at: number }> = []
let beforePause: ReturnType<typeof snapshot> | undefined = undefined
let pauseApplied = false
let transitionSettled = false
let plan: string[] = []
let pendingPause:
  { elapsedMs: number | undefined; preview: boolean } | undefined = undefined
const question: StageQuestion = {
  key: "Independent paused-lock question#1",
  question: "Independent paused-lock question",
  number: 1,
  totalQuestions: 1,
  options: ["One", "Two", "Three", "Four"].map((label) => ({ label })),
}
const percentages = [20, 10, 60, 10]
const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
function handle() {
  if (!stage.current) {
    throw Error("Original adapter has not committed")
  }

  return stage.current
}
function animations(node: Element | null) {
  return (node?.getAnimations({ subtree: true }) ?? []).map((animation) => ({
    id: animation.id,
    playState: animation.playState,
    pending: animation.pending,
    currentTime:
      typeof animation.currentTime === "number" ? animation.currentTime : null,
    duration: animation.effect?.getTiming().duration,
    delay: animation.effect?.getTiming().delay,
    target:
      animation.effect instanceof KeyframeEffect
        ? animation.effect.target?.tagName
        : null,
  }))
}
function snapshot() {
  const native = document.querySelector<HTMLElement>(".tzv4-stage")
  const cards = [
    ...(native?.querySelectorAll<HTMLElement>(".choice-slot") ?? []),
  ]

  return {
    at: performance.now(),
    nativeScene: native?.dataset.v4Scene,
    adapterMode: stage.current?.mode,
    pauseApplied,
    transitionSettled,
    plan: [...plan],
    playback: playback
      ? {
          paused: playback.paused,
          resultElapsedMs:
            typeof playback.resultElapsedMs === "number" &&
            Number.isFinite(playback.resultElapsedMs)
              ? playback.resultElapsedMs
              : String(playback.resultElapsedMs),
          countdownRemainingMs: playback.countdownRemainingMs,
        }
      : null,
    animations: animations(native),
    cards: cards.map((card) => {
      const badge = card.querySelector<HTMLElement>(".answer-result-badge")

      return {
        classes: card.className,
        label: card.getAttribute("aria-label"),
        percentage: card.querySelector(".result-percentage")?.textContent ?? "",
        badgeVisible:
          badge !== null &&
          getComputedStyle(badge).visibility === "visible" &&
          Number(getComputedStyle(badge).opacity) > 0,
        badgeAriaHidden: badge?.getAttribute("aria-hidden"),
      }
    }),
    cues: [...cues],
    states: [...states],
  }
}
function cue(cueValue: TadazzV4Cue) {
  cues.push({ ...cueValue, at: performance.now() })

  if (cueValue.name !== "scene:vote-locked" || !pendingPause) {
    return
  }

  const request = pendingPause
  pendingPause = undefined
  // Run after the original native play() has synchronously created its effects.
  // No animation method or finished promise is replaced by this fixture.
  queueMicrotask(() => {
    beforePause = snapshot()

    if (request.preview) {
      handle().pauseAnimations?.()
    } else {
      playback = {
        paused: true,
        resultElapsedMs: request.elapsedMs,
        transportKey: "independent-native-component",
      }
      render()
    }

    pauseApplied = true
  })
}
function render() {
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <TadazzV4StageAdapter
          key={revision}
          ref={stage}
          reducedMotion={false}
          livePlayback={playback}
          onCue={cue}
          onModeChange={(mode) => states.push({ mode, at: performance.now() })}
        />
      </I18nextProvider>,
    ),
  )
}
async function prepare(preview = false) {
  revision += 1
  stage = createRef<TadazzStageHandle>()
  playback = preview
    ? undefined
    : { paused: false, transportKey: "independent-native-component" }
  cues = []
  states = []
  beforePause = undefined
  pauseApplied = false
  transitionSettled = false
  plan = []
  pendingPause = undefined
  render()
  await frame()
  await handle().showQuestion(question)
  // The original running countdown is deliberately not awaited.
  void handle().openVoting(20, Date.now() + 20000, question)
  await frame()
}
function resultScene(quiz: boolean): ShowScene {
  if (quiz) {
    return {
      kind: "results",
      key: "independent-scored-results",
      question,
      questionType: "single",
      reveal: {
        counts: percentages,
        percentages,
        mode: "quiz",
        solutions: [2],
      },
    }
  }

  return {
    kind: "scene",
    key: "independent-authored-interim-results",
    scene: {
      kind: "interimResults",
      id: "independent-results",
      durationMs: 10000,
      advance: "manual",
    },
    activeSceneData: {
      interimResults: {
        sourceQuestionId: "independent-question",
        questionText: question.question,
        totalResponders: 100,
        options: question.options.map((option, answerIndex) => ({
          answerIndex,
          label: option.label,
          count: percentages[answerIndex] ?? 0,
          percentage: percentages[answerIndex] ?? 0,
        })),
      },
    },
  }
}
const api = {
  async start(input: {
    quiz?: boolean
    elapsedMs?: number
    authority?: "missing" | "negative" | "nan" | "infinite"
    preview?: boolean
  }) {
    await prepare(input.preview)
    let elapsedMs: number | undefined = undefined

    if (input.authority === "missing") {
      elapsedMs = undefined
    } else if (input.authority === "negative") {
      elapsedMs = -1
    } else if (input.authority === "nan") {
      elapsedMs = Number.NaN
    } else if (input.authority === "infinite") {
      elapsedMs = Number.POSITIVE_INFINITY
    } else {
      elapsedMs = input.elapsedMs ?? 1125
    }

    if (!input.preview) {
      playback = {
        paused: false,
        resultElapsedMs: 0,
        transportKey: "independent-native-component",
      }
      render()
    }

    pendingPause = { elapsedMs, preview: Boolean(input.preview) }
    const previous: ShowScene = {
      kind: "voting",
      key: "independent-voting",
      question,
      questionType: "single",
      seconds: 20,
      remainingSeconds: 20,
      totalPlayers: 4,
      answers: question.options.map((option) => option.label),
    }
    const steps = planTransition(previous, resultScene(Boolean(input.quiz)), {
      questionKey: handle().questionKey,
      mode: handle().mode,
    })
    plan = steps.map((step) => step.op)
    void runSteps(handle(), steps, () => true).then((settled) => {
      transitionSettled = settled
    })

    return { plan }
  },
  snapshot() {
    return { beforePause, current: snapshot() }
  },
  update(input: TadazzV4LivePlayback) {
    playback = input
    render()

    return snapshot()
  },
  resume() {
    if (playback) {
      playback = { ...playback, paused: false }
      render()
    } else {
      handle().resumeAnimations?.()
    }

    return snapshot()
  },
  async countdown() {
    await prepare()
    playback = {
      paused: true,
      countdownRemainingMs: 14250,
      resultElapsedMs: 1125,
      transportKey: "independent-native-component",
    }
    render()
    pauseApplied = true

    return snapshot()
  },
}
Object.assign(window, { pausedLockQA: api })
