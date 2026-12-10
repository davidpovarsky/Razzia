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
import type { ThemeOverrides } from "../../src/core/show-themes/selection"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4Cue,
  TadazzV4Data,
  TadazzV4StageHandle,
} from "../../src/presentation/tadazz-v4/types"
import "../../src/presentation/tadazz-show/tadazz-show-adaptations.css"

type Guard =
  | "default"
  | "typography"
  | "inherited"
  | "fill"
  | "media"
  | "layout"
  | "other"
  | "absolute"
interface FixtureConfig {
  locale?: "en" | "he"
  guard?: Guard
  reduced?: boolean
  count?: number
  podium?: boolean
  title?: string
  surface?: { width: number; height: number }
}

const element = document.getElementById("root")
if (!element) throw new Error("Actual Big12 fixture root missing")
const root = createRoot(element)
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "extensions",
  resources: getExtensionResources(),
  interpolation: { escapeValue: false },
})
let stage = createRef<TadazzV4StageHandle>()
let serial = 0
let generation = 0
let current: FixtureConfig = {}
let data: TadazzV4Data = {}
let route: Record<string, unknown> = {}
let cues: Array<TadazzV4Cue & { at: number }> = []
let errors: string[] = []
let completed: number[] = []
const identities = new WeakMap<Element, number>()
let nextIdentity = 0
const frame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

const names = {
  en: [
    "QA Alexandra Catherine Montgomery",
    "QA William Nathaniel Summers",
    "QA Charlotte Elizabeth van Dijk",
    "QA Benjamin Christopher Hayes",
    "QA Samuel Joseph Alexander",
  ],
  he: [
    "משתתפת בדיקה אלכסנדרה רבקה וייס",
    "משתתף בדיקה שמואל יוסף אליהו כהן",
    "משתתפת בדיקה חנה מרים רוזנברג",
    "משתתף בדיקה בנימין אלכסנדר לוי",
    "משתתפת בדיקה שרה אסתר פרידמן",
  ],
}
const scores = [1234567, 987654, 876543, 765432, 654321]

function prepare(config: FixtureConfig) {
  const locale = config.locale ?? "en"
  const guard = config.guard ?? "default"
  let overrides: ThemeOverrides = {}
  if (guard === "typography")
    overrides = {
      elements: {
        title: { color: "#77224f", fontSize: 72, fontWeight: "700" },
        leaderboard: { color: "#482a54" },
      },
    }
  if (guard === "inherited")
    overrides = { slots: { leaderboard: { inheritance: "inherited" } } }
  if (guard === "fill")
    overrides = {
      slots: { leaderboard: { fill: { kind: "solid", color: "#203040" } } },
    }
  if (guard === "layout")
    overrides = { elements: { leaderboard: { width: 85, offsetX: 5 } } }
  const theme = resolveShowTheme({
    selection: {
      id: guard === "other" ? "birthday-spotlight" : "the-big-12",
      version: "1.1.0",
      overrides,
    },
    role: "spectator",
  })
  if (theme.diagnostics.length)
    throw new Error(JSON.stringify(theme.diagnostics))
  const authored =
    guard === "media"
      ? {
          url: "/tadazz-show/celebrations/the-big-12/1.2.0/star-list-trophy.png",
          fit: "contain" as const,
        }
      : undefined
  const backdrop = resolveThemeBackdrop(theme, "leaderboard", authored)
  const count = config.podium ? 3 : (config.count ?? 5)
  data = {
    title:
      config.title ?? (locale === "he" ? "רשימת הכוכבים" : "THE STAR LIST"),
    teams: names[locale].slice(0, count).map((name, index) => ({
      id: "synthetic-component-" + index,
      name,
      score: scores[index],
    })),
    teamMode: false,
    revealFromRank: config.podium ? 3 : 5,
    round: 1,
    showQuestionNumber: false,
    labels: { points: locale === "he" ? "נקודות" : "POINTS" },
    backgroundUrl:
      guard === "absolute" && backdrop.url
        ? new URL(backdrop.url, document.baseURI).href
        : backdrop.url,
    backgroundFit: backdrop.fit,
    backgroundPosition: backdrop.position,
    backgroundOverlayOpacity: backdrop.overlayOpacity,
    backgroundFill: backdrop.fill,
    backgroundTreatment: backdrop.treatment,
  }
  route = {
    syntheticComponentData: true,
    joinedParticipants: false,
    theme: theme.definition.id,
    version: theme.definition.version,
    slot: "leaderboard",
    locale,
    direction: locale === "he" ? "rtl" : "ltr",
    resolvedBackdrop: backdrop,
    effectiveSlot: theme.slots.leaderboard,
    effectiveElements: theme.elements,
    sourceTeams: data.teams,
    sourceTitle: data.title,
    revealFromRank: data.revealFromRank,
  }
  return theme
}

Object.assign(window, {
  big12QA: {
    async load(config: FixtureConfig) {
      stage.current?.stop()
      current = config
      serial += 1
      generation += 1
      cues = []
      errors = []
      completed = []
      await i18n.changeLanguage(config.locale ?? "en")
      document.documentElement.lang = config.locale ?? "en"
      document.documentElement.dir = config.locale === "he" ? "rtl" : "ltr"
      const surface = config.surface
      element.style.width = surface ? surface.width + "px" : "100vw"
      element.style.height = surface ? surface.height + "px" : "100vh"
      const theme = prepare(config)
      stage = createRef<TadazzV4StageHandle>()
      flushSync(() =>
        root.render(
          <I18nextProvider i18n={i18n}>
            <ShowThemeScope theme={theme}>
              <TadazzV4Stage
                key={serial}
                ref={stage}
                direction={config.locale === "he" ? "rtl" : "ltr"}
                initialScene="leaderboard"
                initialData={data}
                reducedMotion={config.reduced ?? true}
                onCue={(cue) => cues.push({ ...cue, at: performance.now() })}
                onComplete={() => completed.push(performance.now())}
              />
            </ShowThemeScope>
          </I18nextProvider>,
        ),
      )
      await frame()
      return route
    },
    pause() {
      stage.current?.pause()
    },
    resume() {
      stage.current?.resume()
    },
    finish() {
      stage.current?.skipToEnd()
    },
    async replay() {
      generation += 1
      const handle = stage.current
      if (!handle) throw new Error("Real native controller absent")
      void handle.replay().catch((error: unknown) => errors.push(String(error)))
      await frame()
    },
    sample() {
      const node = document.querySelector(".tzv4-stage")
      const art = node?.querySelector("[data-big12-star-list-art]")
      const ribbon = node?.querySelector("[data-big12-star-list-ribbon]")
      if (art && !identities.has(art)) identities.set(art, ++nextIdentity)
      if (ribbon && !identities.has(ribbon))
        identities.set(ribbon, ++nextIdentity)
      return {
        at: performance.now(),
        route,
        current,
        generation,
        propIdentity: art ? identities.get(art) : null,
        ribbonIdentity: ribbon ? identities.get(ribbon) : null,
        cues: [...cues],
        completed: [...completed],
        errors: [...errors],
        animations: node
          ? node.getAnimations({ subtree: true }).map((animation) => ({
              name:
                "animationName" in animation
                  ? String(animation.animationName)
                  : animation.id,
              playState: animation.playState,
              currentTime:
                typeof animation.currentTime === "number"
                  ? animation.currentTime
                  : null,
              target:
                (animation.effect as KeyframeEffect | null)?.target
                  ?.className ?? null,
              timing: animation.effect?.getComputedTiming(),
            }))
          : [],
      }
    },
    async unmount() {
      stage.current?.stop()
      flushSync(() => root.render(null))
      await frame()
    },
  },
})
