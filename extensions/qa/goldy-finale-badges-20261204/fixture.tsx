import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import type { TadazzStageHandle } from "../../src/presentation/tadazz-show/TadazzStage"
import { FamilyShowTitleProvider } from "../../src/presentation/family-mixup/FamilyMixupScene"

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const root = createRoot(document.getElementById("root")!)
const photo =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#233e7d"/><circle cx="160" cy="120" r="80" fill="#ffc851"/></svg>',
  )
let generation = 0
let stage = createRef<TadazzStageHandle>()
let config: Record<string, any> = {}
const themeFor = (id: string) => {
  const definition = showThemeRegistry
    .listLatest()
    .find((theme) => theme.id === id)

  if (!definition) {
    throw new Error("Unknown test theme: " + id)
  }

  return resolveShowTheme({
    selection: { id, version: definition.version, overrides: {} },
    role: "manager",
  })
}
let theme = themeFor("family-mixup")
const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

function render() {
  const count = config.count ?? 4
  const percentages =
    count === 3
      ? [9, 0, 91]
      : count === 5
        ? [1, 0, 0, 0, 99]
        : [0, 0, 0, 100].slice(0, count)

  if (count === 2) {
    percentages.splice(0, 2, 0, 100)
  }

  const data = {
    question: "Which family moment should we celebrate?",
    title: config.mode === "interlude" ? "The Freunds Up Close" : undefined,
    teams: [
      { id: "first", name: "QA First", score: 4200 },
      { id: "second", name: "QA Second", score: 3600 },
    ],
    number: 1,
    totalQuestions: 25,
    questionKey: "local-finale-qa/1",
    mode: config.survey ? ("survey" as const) : ("quiz" as const),
    answers: Array.from({ length: count }, (_, i) => ({
      title:
        i === count - 1 && config.long
          ? "A long answer that must remain readable without overlapping the result badge"
          : "Answer " + (i + 1),
      ...(config.images ? { imageUrl: photo } : {}),
    })),
    counts: percentages,
    percentages,
    solutions: config.survey ? undefined : [count - 1],
    ...(config.questionImage ? { questionImage: photo } : {}),
    showPercentages: true,
  }
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ShowThemeScope theme={theme}>
          <FamilyShowTitleProvider value="Family celebration QA">
            {config.mode === "winner" ? (
              <TadazzV4StageAdapter
                key={generation}
                ref={stage}
                themeSlot="closing"
                reducedMotion={Boolean(config.reduced)}
                livePlayback={{ paused: Boolean(config.paused) }}
              />
            ) : (
              <TadazzV4Stage
                key={generation}
                reducedMotion
                initialScene={
                  config.mode === "interlude"
                    ? "interlude"
                    : config.mode === "leaderboard"
                      ? "leaderboard"
                      : "survey-results"
                }
                initialData={data}
              />
            )}
          </FamilyShowTitleProvider>
        </ShowThemeScope>
      </I18nextProvider>,
    ),
  )
}

async function load(next: Record<string, any>) {
  config = { theme: "family-mixup", ...next }
  generation++
  stage = createRef<TadazzStageHandle>()
  theme = themeFor(config.theme)

  if (theme.definition.id !== config.theme) {
    throw new Error(
      "Theme fell back: " + config.theme + " -> " + theme.definition.id,
    )
  }

  render()

  if (config.mode === "winner") {
    await stage.current!.showFinale(
      config.name === null
        ? null
        : { name: config.name ?? "QA Champion", score: config.score ?? 4800 },
      { title: "And the winner is…" },
    )
  }

  await frame()
  await frame()

  return { theme: theme.definition.id, mode: config.mode }
}
async function paused(value: boolean) {
  config.paused = value
  render()
  await frame()
  await frame()
}
async function finale() {
  await stage.current!.showFullShowScene!("grand-finale", {})
  await frame()
  await frame()
}

Object.assign(window, { goldyFinale: { load, paused, finale } })
