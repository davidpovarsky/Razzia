import "@fontsource-variable/rubik/wght.css"
import { createRef, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import Button from "@razzia/web/components/Button"
import { PlatformControlsProvider } from "../../src/presentation/platform-controls"
import { PresentationControls } from "../../src/platform-ui"
import { GameViewer } from "../../src/site/components/game-viewer/GameViewer"
import { ActivityPrivacy } from "../../src/site/web/activity/ActivityPrivacy"
import { ACTIVITY_PREFERENCE_KEY } from "../../src/site/web/activity/browser-telemetry"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { themeSlotForScene } from "../../src/presentation/show-themes/scene"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
} from "../../src/core/show-themes/resolve"
import { resolveTadazzStageBackground } from "../../src/core/tadazz-appearance"
import {
  updateScopedTheme,
  type ThemeOverrides,
} from "../../src/core/show-themes/selection"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import {
  celebrationGame,
  celebrationShow,
} from "../../src/core/show-library/celebration-games"
import { celebrationMedia } from "../../src/core/show-library/celebration-media"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../src/core/show-authoring-convert"
import type { TadaShowV1 } from "../../src/core/show-authoring-schema"
import { previewNativeLabels } from "../../src/presentation/show-library-preview/i18n"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import {
  buildStageQuestion,
  buildReveal,
  type ShowScene,
} from "../../src/presentation/tadazz-show/presentation-scene"
import {
  planTransition,
  runSteps,
  type StageStep,
} from "../../src/presentation/tadazz-show/show-director"
import type {
  TadazzStageHandle,
  StageMode,
} from "../../src/presentation/tadazz-show/TadazzStage"
import type { TadazzV4Cue } from "../../src/presentation/tadazz-v4/types"
import "../../src/presentation/tadazz-show/tadazz-show-adaptations.css"

type Phase = "question" | "voting" | "results"
interface Config {
  game?: "perfect-pair" | "birthday-spotlight"
  theme?: "perfect-pair" | "birthday-spotlight" | "school-files"
  locale?: "en" | "he"
  content?: "text" | "images" | "image-only" | "question-photo"
  count?: 2 | 3 | 4 | 5
  long?: boolean
  survey?: boolean
  distribution?: "one-winner" | "tie"
  role?: "manager" | "spectator" | "player"
  authored?: "typography" | "geometry" | "url" | "fill"
  reduced?: boolean
  embedded?: boolean
  modal?: boolean
  privacy?: boolean
  width?: number
  scale?: number
}

const element = document.getElementById("root")
if (!element) throw new Error("Actual native fixture root absent")
const frame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
const initialLabels = previewNativeLabels("en")
await i18next.init({
  ...initialLabels.i18n.options,
  defaultNS: "extensions",
  initAsync: false,
})
// This is an isolated browser context, not customer consent. Collection remains
// unavailable: the fixture has no collector endpoint or fabricated API response.
localStorage.setItem(ACTIVITY_PREFERENCE_KEY, "granted")

let revision = 0
let serial = 0
let generation = 0
let stage = createRef<TadazzStageHandle>()
let mode: StageMode = "idle"
let config: Config = {}
let phase: Phase = "question"
let paused = false
let previous: ShowScene | null = null
let prepared: ReturnType<typeof prepare> | null = null
let currentLabels = initialLabels
let cues: Array<TadazzV4Cue & { at: number }> = []
let completions: Array<{ generation: number; current: boolean; at: number }> =
  []
let errors: string[] = []
let selected: number[] = []
let plan: StageStep[] = []
let mountedStage: HTMLElement | null = null
const listeners = new Set<() => void>()
const publish = () => {
  revision += 1
  for (const listener of listeners) listener()
}

function prepare(next: Config) {
  const game = celebrationGame(next.game ?? "perfect-pair")
  if (!game) throw new Error("Actual celebration factory unavailable")
  const authored = celebrationShow(game)
  const originalSnapshot = JSON.stringify(authored)
  const cardIndex = authored.cards.findIndex(
    (card) => card.kind === "quiz" || card.kind === "survey",
  )
  const original = authored.cards[cardIndex]
  if (!original || (original.kind !== "quiz" && original.kind !== "survey"))
    throw new Error("Actual factory question absent")
  const locale = next.locale ?? "en"
  const count = next.count ?? 4
  const longQuestion =
    locale === "he"
      ? "זהו עותק בדיקה סינתטי: איזו חוויה הייתם בוחרים לחגוג יחד עם המשפחה והחברים, ומה הופך אותה לזיכרון מיוחד שתמיד תרצו לספר עליו שוב? "
      : "Synthetic QA copy: Which experience would you choose to celebrate together with family and friends, and what makes it a special memory that you would always want to share again? "
  const longAnswer =
    locale === "he"
      ? "חוויה משותפת עם המשפחה והחברים, עם זמן להקשיב לסיפורים, לצחוק יחד וליצור זיכרונות חדשים שיישארו איתנו לאורך שנים"
      : "A shared experience with family and friends, with time to listen to stories, laugh together and create new memories that stay with us for years"
  const shortAnswers =
    locale === "he"
      ? [
          "טיול משותף",
          "ערב משפחתי",
          "חגיגה עם חברים",
          "אלבום זיכרונות",
          "הפתעה מיוחדת",
        ]
      : [
          "A shared journey",
          "Family evening",
          "A party with friends",
          "A memory album",
          "A special surprise",
        ]
  const media = celebrationMedia(game.id, 1)?.choices
  if (!media?.length)
    throw new Error("Actual public demonstration media unavailable")
  const answerImages =
    next.content === "images" || next.content === "image-only"
  const question = next.long
    ? longQuestion.repeat(3)
    : locale === "he"
      ? "איזו חוויה תרצו לחגוג יחד?"
      : original.question
  const answers = Array.from({ length: count }, (_, index) => ({
    text: next.long ? `${index + 1}. ${longAnswer}` : shortAnswers[index],
    display:
      next.content === "image-only"
        ? ("image" as const)
        : answerImages
          ? ("both" as const)
          : ("text" as const),
    ...(answerImages
      ? {
          imageUrl: media[index % media.length],
          alt:
            locale === "he"
              ? `תמונת הדגמה ציבורית ${index + 1}`
              : `Public demonstration image ${index + 1}`,
        }
      : {}),
  }))
  const selection = {
    id: next.theme ?? game.id,
    version: "1.1.0",
    overrides: {},
  }
  if (!showThemeRegistry.get(selection.id, selection.version))
    throw new Error("Exact registered native theme absent")
  const overrides: ThemeOverrides =
    next.authored === "typography"
      ? {
          elements: {
            title: {
              color: "#654321",
              fontSize: 52,
              fontWeight: "700",
              textAlign: "end",
            },
          },
        }
      : next.authored === "geometry"
        ? { elements: { title: { width: 80, offsetX: 40 } } }
        : {}
  const background =
    next.authored === "url"
      ? {
          url: `/tadazz-show/gallery/${game.id === "perfect-pair" ? "birthday-spotlight" : "perfect-pair"}-backdrop.png`,
          fit: "contain" as const,
          position: "center" as const,
          overlayOpacity: 0,
        }
      : next.authored === "fill"
        ? {
            fill: { kind: "solid" as const, color: "#182a42" },
            fit: "cover" as const,
            position: "center" as const,
            overlayOpacity: 0,
          }
        : undefined
  const card = {
    ...original,
    kind: next.survey ? ("survey" as const) : ("quiz" as const),
    questionType: "single" as const,
    question,
    answers,
    correctAnswers: next.survey ? [] : [1],
    maxPoints: next.survey ? 0 : original.maxPoints,
    note: next.long
      ? longAnswer.repeat(2)
      : locale === "he"
        ? "תוצאות בדיקה סינתטיות בלבד"
        : "Synthetic QA results only",
    timeSeconds: 12,
    media:
      next.content === "question-photo"
        ? { type: "image" as const, url: media[0] }
        : undefined,
    background,
    themeOverrides: updateScopedTheme(undefined, selection, overrides),
  } satisfies TadaShowV1["cards"][number]
  authored.cards[cardIndex] = card
  authored.defaults = { ...authored.defaults, showTheme: selection }
  const converted = authoredShowToNativeBundleDraft(
    authored,
    "6c145a02-d84f-4c47-b684-c3f492342475",
  )
  if (!converted.ok || !converted.bundleDraft)
    throw new Error(
      "Real authoring conversion failed: " +
        JSON.stringify(converted.diagnostics),
    )
  const native = converted.bundleDraft
  const questionIndex = authored.cards
    .slice(0, cardIndex)
    .filter((item) => item.kind === "quiz" || item.kind === "survey").length
  const nativeQuestion = native.quizz.questions[questionIndex]
  const questionId = native.extras.questionIds[questionIndex]
  const questionExtras = native.extras.perQuestion[questionId]
  if (!nativeQuestion || !questionId)
    throw new Error("Converted native question absent")
  const roundtrip = nativeBundleToAuthoredShow(native)
  const roundtripCard = roundtrip.cards[cardIndex]
  if (
    !roundtripCard ||
    (roundtripCard.kind !== "quiz" && roundtripCard.kind !== "survey")
  )
    throw new Error("Converted authored roundtrip question absent")
  const theme = resolveShowTheme({
    selection: native.extras.defaults.showTheme,
    scope: questionExtras?.themeOverrides,
    role: next.role ?? "player",
  })
  if (
    theme.definition.id !== selection.id ||
    theme.definition.version !== selection.version
  )
    throw new Error(
      "Actual resolved theme drifted from explicit fixture selection",
    )
  const authoredBackground = resolveTadazzStageBackground({
    settings: authored.defaults?.tadazzBackground,
    cardBackground: roundtripCard.background,
    reducedMotion: next.reduced ?? true,
  })
  const backdrop = resolveThemeBackdrop(theme, "question", authoredBackground)
  const stageQuestion = buildStageQuestion({
    text: nativeQuestion.question,
    questionId,
    answers: nativeQuestion.answers,
    visuals: questionExtras?.answerVisuals,
    questionStates: {
      current: questionIndex + 1,
      total: native.quizz.questions.length,
    },
    note: nativeQuestion.note,
    questionImage:
      nativeQuestion.media?.type === "image"
        ? nativeQuestion.media.url
        : undefined,
    photoAlt: nativeQuestion.question,
  })
  const responses = Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      index,
      next.distribution === "one-winner"
        ? index === 0
          ? 10
          : 0
        : index < 2
          ? 3
          : 1,
    ]),
  )
  const reveal = buildReveal({
    answersCount: count,
    responses,
    solutions: next.survey ? undefined : nativeQuestion.solutions,
    note: nativeQuestion.note,
  })
  return {
    theme,
    backdrop,
    authoredBackground,
    stageQuestion,
    reveal,
    route: {
      synthetic: true,
      factoryGame: game.id,
      factoryQuestionKey: original.key,
      originalQuestionCount: JSON.parse(originalSnapshot).cards.filter(
        (item: { kind: string }) => ["quiz", "survey"].includes(item.kind),
      ).length,
      originalFactoryUnchanged:
        JSON.stringify(celebrationShow(game)) === originalSnapshot,
      authoredQuestion: card,
      nativeQuestion,
      nativeQuestionId: questionId,
      nativeVisuals: questionExtras?.answerVisuals ?? [],
      roundtripQuestion: roundtripCard,
      selection,
      resolvedThemeId: theme.definition.id,
      resolvedThemeVersion: theme.definition.version,
      diagnostics: theme.diagnostics,
      effectiveElements: theme.elements,
      visualSlot: "question",
      backdrop,
      defaultBackdrop: resolveThemeBackdrop(theme, "question"),
      expectedQuestion: stageQuestion.question,
      expectedAnswers: stageQuestion.options.map((answer) => answer.label),
      expectedImages: stageQuestion.options.map(
        (answer) => answer.image ?? null,
      ),
      expectedPercentages: reveal.percentages,
      expectedSolutions: reveal.solutions ?? [],
      expectedMode: reveal.mode,
      expectedCounts: reveal.counts,
      scope:
        "Native component/controller acceptance with synthetic in-memory authored copy; no application/backend/customer content writes",
    },
  }
}

function nextScene(nextPhase: Phase): ShowScene {
  if (!prepared) throw new Error("Native question not prepared")
  const question = prepared.stageQuestion
  const key = question.key
  if (nextPhase === "question")
    return { kind: "question", key, question, questionType: "single" }
  if (nextPhase === "voting")
    return {
      kind: "voting",
      key,
      question,
      questionType: "single",
      seconds: 12,
      remainingSeconds: 12,
      totalPlayers: prepared.reveal.counts.reduce((sum, n) => sum + n, 0),
      answers: question.options.map((answer) => answer.label),
    }
  return {
    kind: "results",
    key,
    question,
    questionType: "single",
    reveal: prepared.reveal,
    note: question.note,
  }
}
function play(nextPhase: Phase, replay = false) {
  const handle = stage.current
  if (!handle) throw new Error("Actual native adapter not mounted")
  generation += 1
  const token = generation
  // The native "restart question" control restarts through the original public
  // showQuestion operation. No fake Stage snapshot or alternative clock is used.
  phase = replay ? "question" : nextPhase
  paused = false
  const scene = nextScene(phase)
  if (!prepared) throw new Error("Native route absent")
  const slot = themeSlotForScene(scene)
  prepared.backdrop = resolveThemeBackdrop(
    prepared.theme,
    slot,
    prepared.authoredBackground,
  )
  prepared.route.visualSlot = slot
  prepared.route.backdrop = prepared.backdrop
  prepared.route.defaultBackdrop = resolveThemeBackdrop(prepared.theme, slot)
  plan = replay
    ? [{ op: "showQuestion", question: prepared.stageQuestion }]
    : planTransition(previous, scene, {
        mode: handle.mode,
        questionKey: handle.questionKey,
      })
  previous = scene
  flushSync(publish)
  void runSteps(handle, plan, () => token === generation)
    .then((current) =>
      completions.push({ generation: token, current, at: performance.now() }),
    )
    .catch((error: unknown) => errors.push(String(error)))
}
function togglePause() {
  if (paused) stage.current?.resumeAnimations?.()
  else stage.current?.pauseAnimations?.()
  paused = !paused
  publish()
}

function NativePage() {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => revision,
    () => revision,
  )
  if (!prepared) return null
  return (
    <I18nextProvider i18n={i18next}>
      <PlatformControlsProvider Button={Button}>
        <div
          data-qa-local-host=""
          style={{
            width: config.width ? `${config.width}px` : "100%",
            transform: config.scale ? `scale(${config.scale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <GameViewer
            key={serial}
            title={
              config.locale === "he"
                ? "תצוגת משחק — עותק בדיקה"
                : "Game preview — synthetic QA copy"
            }
            embedded={config.embedded}
            modal={config.modal}
            status={mode}
            onClose={() => {
              generation += 1
              stage.current?.finishAnimations()
              flushSync(() => {
                prepared = null
                publish()
              })
            }}
            controls={
              <PresentationControls
                playback={{
                  state: paused ? "paused" : "playing",
                  onClick: togglePause,
                  testId: "native-qa-playback",
                }}
                next={{
                  onClick: () =>
                    play(phase === "question" ? "voting" : "results"),
                  testId: "native-qa-next",
                }}
                replay={{
                  question: true,
                  onClick: () => play(phase, true),
                  testId: "native-qa-replay",
                }}
              />
            }
            details={
              <p>
                {config.locale === "he"
                  ? "בדיקה של טקסט ארוך, תמונות, תשובות ותוצאות בתוך מציג המשחק המקורי."
                  : "Native preview check for long copy, images, answers and results within the original game viewer."}
              </p>
            }
          >
            <ShowThemeScope theme={prepared.theme}>
              <TadazzV4StageAdapter
                key={serial}
                ref={stage}
                direction={i18next.dir()}
                themeSlot={themeSlotForScene(nextScene(phase))}
                labels={currentLabels.labels}
                v4Labels={currentLabels.v4Labels}
                backdropUrl={prepared.backdrop.url}
                backdropFit={prepared.backdrop.fit}
                backdropPosition={prepared.backdrop.position}
                backdropOverlayOpacity={prepared.backdrop.overlayOpacity}
                backdropTreatment={prepared.backdrop.treatment}
                backdropFill={prepared.backdrop.fill}
                interactive={
                  phase === "voting" && (config.role ?? "player") === "player"
                }
                reducedMotion={config.reduced ?? true}
                onSelectOption={(index) => {
                  selected.push(index)
                  stage.current?.setSelectedOptions([index])
                  publish()
                }}
                onModeChange={(next) => {
                  mode = next
                  publish()
                }}
                onCue={(cue) => cues.push({ ...cue, at: performance.now() })}
              />
            </ShowThemeScope>
          </GameViewer>
        </div>
        {config.privacy && <ActivityPrivacy />}
      </PlatformControlsProvider>
    </I18nextProvider>
  )
}

const route = createRootRoute({ component: NativePage })
const router = createRouter({
  routeTree: route,
  history: createMemoryHistory({ initialEntries: ["/"] }),
})
const root = createRoot(element)
flushSync(() => root.render(<RouterProvider router={router} />))
await router.load()
Object.assign(window, {
  nativePhoneQA: {
    async load(next: Config) {
      generation += 1
      stage.current?.finishAnimations()
      config = next
      phase = "question"
      previous = null
      paused = false
      mode = "idle"
      selected = []
      cues = []
      completions = []
      errors = []
      serial += 1
      currentLabels = previewNativeLabels(next.locale ?? "en")
      for (const [namespace, data] of Object.entries(
        currentLabels.i18n.store.data[next.locale ?? "en"] ?? {},
      ))
        i18next.addResourceBundle(
          next.locale ?? "en",
          namespace,
          data,
          true,
          true,
        )
      await i18next.changeLanguage(next.locale ?? "en")
      document.documentElement.lang = next.locale ?? "en"
      document.documentElement.dir = i18next.dir()
      stage = createRef<TadazzStageHandle>()
      prepared = prepare(next)
      flushSync(publish)
      await frame()
      mountedStage = document.querySelector(".tzv4-stage")
      play("question")
      await frame()
      return this.sample()
    },
    async transition(next: Phase) {
      play(next)
      await frame()
      return this.sample()
    },
    pause() {
      if (!paused) togglePause()
      return this.sample()
    },
    resume() {
      if (paused) togglePause()
      return this.sample()
    },
    replay() {
      play(phase, true)
      return this.sample()
    },
    sample() {
      return {
        at: performance.now(),
        serial,
        generation,
        phase,
        mode,
        paused,
        selected,
        cues,
        completions,
        errors,
        questionKey: stage.current?.questionKey ?? null,
        stageNodeRetained: Boolean(
          mountedStage &&
          mountedStage === document.querySelector(".tzv4-stage"),
        ),
        route: prepared?.route,
        plan: plan.map((step) => ({ op: step.op })),
        animations: [...document.querySelectorAll(".tzv4-stage")].flatMap(
          (node) =>
            node.getAnimations({ subtree: true }).map((animation) => ({
              state: animation.playState,
              time: animation.currentTime,
              end: animation.effect?.getComputedTiming().endTime,
            })),
        ),
      }
    },
    async unmount() {
      generation += 1
      stage.current?.finishAnimations()
      prepared = null
      flushSync(publish)
      await frame()
      return {
        stageCount: document.querySelectorAll(".tzv4-stage").length,
        portalCount: document.querySelectorAll("[data-native-modal-portal]")
          .length,
      }
    },
  },
})
