import "@fontsource-variable/rubik/wght.css"
import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { getExtensionResources } from "../../src/locales"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
} from "../../src/core/show-themes/resolve"
import { resolveTadazzStageBackground } from "../../src/core/tadazz-appearance"
import { themeSlotForSceneKind } from "../../src/presentation/show-themes/scene"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import {
  celebrationGame,
  celebrationShow,
} from "../../src/core/show-library/celebration-games"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../src/core/show-authoring-convert"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import {
  planTransition,
  runSteps,
  type StageStep,
} from "../../src/presentation/tadazz-show/show-director"
import type {
  SceneDescriptor,
  ShowScene,
} from "../../src/presentation/tadazz-show/presentation-scene"
import type {
  TadazzStageHandle,
  StageMode,
} from "../../src/presentation/tadazz-show/TadazzStage"
import type { TadazzV4Cue } from "../../src/presentation/tadazz-v4/types"
import type { TadaShowV1 } from "../../src/core/show-authoring-schema"
import "../../src/presentation/tadazz-show/tadazz-show-adaptations.css"

interface Config {
  locale?: "en" | "he"
  game?: "perfect-pair" | "birthday-spotlight"
  card?: "instructions" | "round"
  title?: string
  forcePhone?: boolean
  reduced?: boolean
  backdrop?: "default" | "authored-url" | "authored-fill"
  surface?: { width: number; height: number }
  surfacePurpose?: "full-phone"
}

const element = document.getElementById("root")
if (!element) throw new Error("Fixture root missing")
const root = createRoot(element)
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "extensions",
  resources: getExtensionResources(),
  interpolation: { escapeValue: false },
})
const frame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
let stage = createRef<TadazzStageHandle>()
let serial = 0
let generation = 0
let mode: StageMode = "idle"
let current: Config = {}
let cues: Array<TadazzV4Cue & { at: number }> = []
let completed: Array<{ generation: number; current: boolean; at: number }> = []
let errors: string[] = []
let route: Record<string, unknown> = {}
let plan: StageStep[] = []
let nativeScene: ShowScene | null = null
const ownValue = (value: object, key: string) => ({
  own: Object.prototype.hasOwnProperty.call(value, key),
  value: (value as Record<string, unknown>)[key] ?? null,
  undefined: (value as Record<string, unknown>)[key] === undefined,
})

function prepare(config: Config) {
  const game = celebrationGame(config.game ?? "perfect-pair")
  if (!game) throw new Error("Actual factory game absent")
  const authored = celebrationShow(game)
  const cardIndex = authored.cards.findIndex(
    (card) =>
      card.key === (config.card === "round" ? "round-1" : "how-to-play"),
  )
  if (cardIndex < 0) throw new Error("Stable authored card key absent")
  if (config.forcePhone) {
    authored.cards[cardIndex] = {
      key: "qa-native-phone-control",
      kind: "animation",
      preset: "phone-instructions",
      durationMs: 5000,
      advance: "manual",
    }
  }
  if (config.title !== undefined)
    authored.cards[cardIndex] = {
      ...authored.cards[cardIndex],
      title: config.title,
    } as TadaShowV1["cards"][number]
  if (
    config.backdrop === "authored-url" ||
    config.backdrop === "authored-fill"
  ) {
    const background =
      config.backdrop === "authored-url"
        ? {
            url: "/tadazz-show/celebrations/perfect-pair/1.2.0/instructions/trophy.webp",
            fit: "contain" as const,
            position: "center" as const,
            overlayOpacity: 0,
          }
        : {
            fill: { kind: "solid" as const, color: "#182a42" },
            fit: "cover" as const,
            position: "center" as const,
            overlayOpacity: 0,
          }
    authored.cards[cardIndex] = {
      ...authored.cards[cardIndex],
      background,
    } as TadaShowV1["cards"][number]
  }
  const authoredCard = authored.cards[cardIndex]
  const converted = authoredShowToNativeBundleDraft(
    authored,
    "cc4f1351-fdc3-4c77-b23f-4a12c349412a",
  )
  if (!converted.ok || !converted.bundleDraft)
    throw new Error(
      "Native authoring conversion failed: " +
        JSON.stringify(converted.diagnostics),
    )
  const native = converted.bundleDraft
  const timelineItem = native.extras.timeline[cardIndex]
  if (!timelineItem || timelineItem.kind === "question")
    throw new Error("Expected native scene at actual authored timeline index")
  const scene = native.extras.scenes[timelineItem.sceneId]
  if (!scene) throw new Error("Converted scene absent")
  const roundtrip = nativeBundleToAuthoredShow(native)
  const roundtripCard = roundtrip.cards[cardIndex]
  if (!roundtripCard) throw new Error("Native roundtrip card absent")
  nativeScene = {
    kind: "scene",
    key: scene.id,
    scene: scene as SceneDescriptor,
    elapsedMs: 0,
    paused: false,
  }
  const def = showThemeRegistry.get(game.id, "1.1.0")
  if (!def) throw new Error("Exact native theme 1.1.0 absent")
  const theme = resolveShowTheme({
    selection: { id: def.id, version: def.version, overrides: {} },
    role: "spectator",
  })
  const slot = themeSlotForSceneKind(scene.kind)
  const authoredBackground = resolveTadazzStageBackground({
    settings: authored.defaults?.tadazzBackground,
    cardBackground: authoredCard.background,
    reducedMotion: config.reduced ?? true,
  })
  const defaultBackdrop = resolveThemeBackdrop(theme, slot).url
  const backdrop = resolveThemeBackdrop(theme, slot, authoredBackground)
  route = {
    game: game.id,
    themeId: def.id,
    version: def.version,
    renderer: def.rendererId,
    authoredCardIndex: cardIndex,
    authoredCardKind: authoredCard.kind,
    authoredCardKey: authoredCard.key,
    authoredTitle: ownValue(authoredCard, "title"),
    nativeKind: scene.kind,
    nativeSceneId: scene.id,
    nativeTitle: ownValue(scene, "title"),
    nativePreset: "preset" in scene ? scene.preset : null,
    roundtripKind: roundtripCard.kind,
    roundtripTitle: ownValue(roundtripCard, "title"),
    roundtripPreset: "preset" in roundtripCard ? roundtripCard.preset : null,
    locale: i18n.resolvedLanguage,
    direction: i18n.dir(),
    defaultBackdrop,
    visualSlot: slot,
    providedBackdropUrl: backdrop.url ?? null,
    providedFill: backdrop.fill ?? null,
    authoredBackground: authoredCard.background ?? null,
    nativeBackground: scene.background ?? null,
    roundtripBackground: roundtripCard.background ?? null,
    expectedLocalizedTitle: i18n.t("perfectPairInstructions.title"),
    expectedCaptions: ["listen", "answer", "score"].map((key) =>
      i18n.t("perfectPairInstructions." + key),
    ),
    expectedPollNote: i18n.t("perfectPairInstructions.polls"),
  }
  return { theme, backdrop, slot }
}
function play() {
  const handle = stage.current
  if (!handle || !nativeScene) throw new Error("Native adapter not mounted")
  generation += 1
  const thisGeneration = generation
  plan = planTransition(null, nativeScene, {
    questionKey: handle.questionKey,
    mode: handle.mode,
  })
  route.plan = plan.map((step) =>
    step.op === "showFullShowScene"
      ? { op: step.op, scene: step.scene, title: ownValue(step.data, "title") }
      : step.op === "playZZWipe"
        ? { op: step.op, interlude: step.interlude }
        : { op: step.op },
  )
  void runSteps(handle, plan, () => thisGeneration === generation)
    .then((stillCurrent) => {
      completed.push({
        generation: thisGeneration,
        current: stillCurrent,
        at: performance.now(),
      })
    })
    .catch((error: unknown) => errors.push(String(error)))
}
Object.assign(window, {
  perfectPairQA: {
    async load(config: Config) {
      generation += 1
      stage.current?.finishAnimations()
      current = config
      serial += 1
      cues = []
      completed = []
      errors = []
      mode = "idle"
      await i18n.changeLanguage(config.locale ?? "en")
      document.documentElement.lang = config.locale ?? "en"
      document.documentElement.dir = i18n.dir()
      const surface = config.surface
      element.style.width = surface ? surface.width + "px" : "100vw"
      element.style.height = surface ? surface.height + "px" : "100vh"
      const { theme, backdrop, slot } = prepare(config)
      stage = createRef<TadazzStageHandle>()
      flushSync(() =>
        root.render(
          <I18nextProvider i18n={i18n}>
            <ShowThemeScope theme={theme}>
              <TadazzV4StageAdapter
                key={serial}
                ref={stage}
                direction={i18n.dir()}
                themeSlot={slot}
                backdropUrl={backdrop.url}
                backdropFit={backdrop.fit}
                backdropPosition={backdrop.position}
                backdropOverlayOpacity={backdrop.overlayOpacity}
                backdropTreatment={backdrop.treatment}
                backdropFill={backdrop.fill}
                reducedMotion={config.reduced ?? true}
                onModeChange={(next) => {
                  mode = next
                }}
                onCue={(cue) => cues.push({ ...cue, at: performance.now() })}
              />
            </ShowThemeScope>
          </I18nextProvider>,
        ),
      )
      await frame()
      play()
      await frame()
      return { at: performance.now(), route }
    },
    pause() {
      stage.current?.pauseAnimations?.()
    },
    resume() {
      stage.current?.resumeAnimations?.()
    },
    finish() {
      stage.current?.finishAnimations()
    },
    async replay() {
      stage.current?.finishAnimations()
      play()
      await frame()
    },
    async unmount() {
      generation += 1
      stage.current?.finishAnimations()
      flushSync(() => root.render(null))
      await frame()
    },
    sample() {
      const scene = document.querySelector(".tzv4-stage")
      return {
        at: performance.now(),
        route,
        mode,
        current,
        generation,
        cues: [...cues],
        completed: [...completed],
        errors: [...errors],
        animations: scene
          ? scene.getAnimations({ subtree: true }).map((animation) => ({
              playState: animation.playState,
              currentTime: animation.currentTime,
              target:
                (animation.effect as KeyframeEffect | null)?.target
                  ?.className ?? null,
              timing: animation.effect?.getComputedTiming(),
            }))
          : [],
      }
    },
  },
})
