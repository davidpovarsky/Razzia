import type {
  TadazzV4Data,
  TadazzV4Answer,
  TadazzV4Scene,
} from "../../src/presentation/tadazz-v4/types"
import React from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import "@fontsource-variable/rubik/wght.css"
import "./fixture.css"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import AnswerButton from "../../../packages/web/src/features/game/components/AnswerButton"
import "../../src/presentation/tadazz-show/guess-off-stage.css"
interface NativeReadabilityConfig {
  titles?: string[]
  rtl?: boolean
  large?: boolean
  images?: boolean
  results?: boolean
}
interface ReadabilityConfig extends NativeReadabilityConfig {
  id: string
  version: string
  broken?: boolean
  scene?: TadazzV4Scene
  question?: string
  page?: number
  mode?: TadazzV4Data["mode"]
  picture?: boolean
  guessOff?: boolean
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
const img = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="380"><rect width="500" height="380" fill="#b4d7ec"/><circle cx="250" cy="180" r="120" fill="#e4a13e"/><text x="250" y="340" text-anchor="middle" font-size="36">Answer image</text></svg>',
)}`
let revision = 0
Object.assign(window, {
  readabilityThemes: showThemeRegistry
    .list()
    .filter((x) => x.rendererId !== "razzia-native-stage")
    .map((x) => ({ id: x.id, version: x.version, renderer: x.rendererId })),
  runReadability: (config: ReadabilityConfig) => {
    const theme = resolveShowTheme({
      selection: { id: config.id, version: config.version },
      role: "manager",
    })
    const titles = config.titles ?? [
      "Getting everyone ready",
      "Finding missing things",
      "Last-minute changes",
      "Actually getting out the door",
    ]
    const answers = titles.map<TadazzV4Answer>(
      (title: string, index: number) => ({
        title,
        ...(config.images
          ? {
              imageUrl:
                config.broken && index === 0 ? "/readability-missing.png" : img,
              display: "both",
            }
          : {}),
      }),
    )
    const results = config.scene === "survey-results" || config.results
    const data: TadazzV4Data = {
      question:
        config.question ||
        "What causes the biggest delay when the whole family is going out?",
      number: 1,
      round: 1,
      totalQuestions: 5,
      answers,
      winners: answers,
      page: config.page || 0,
      seconds: 20,
      remainingSeconds: 20,
      interactive: true,
      mode: config.mode || "survey",
      selectedIndex: 1,
      ...(results
        ? {
            counts: titles.map((_: string, i: number) => i + 1),
            percentages: titles.map((_: string, i: number) => (i + 1) * 10),
            solutions: [1],
          }
        : {}),
      ...(config.picture ? { questionImage: img } : {}),
      labels: {
        correctAnswer: "Correct answer",
        audienceFavourite: "Audience favourite",
        jointAudienceFavourite: "Joint favourite",
      },
    }
    document.documentElement.dir = config.rtl ? "rtl" : "ltr"
    flushSync(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ShowThemeScope theme={theme}>
            <div
              className={`readability-fixture ${config.guessOff ? "ggo-native" : ""}`}
              data-ggo-media={config.images ? "image" : "text"}
            >
              <TadazzV4Stage
                key={(revision += 1)}
                initialScene={config.scene || "voting-open"}
                initialData={data}
                reducedMotion
                motionScale={0}
              />
            </div>
          </ShowThemeScope>
        </I18nextProvider>,
      )
    })
  },
  runNativeReadability: (config: NativeReadabilityConfig) => {
    const answers = config.titles ?? [
      "Getting everyone ready",
      "Finding missing things",
      "Last-minute changes",
      "Actually getting out the door",
    ]
    document.documentElement.dir = config.rtl ? "rtl" : "ltr"
    flushSync(() =>
      root.render(
        <div className="native-fixture">
          {answers.map((title: string, index: number) => (
            <AnswerButton
              key={index}
              answerIndex={index}
              label={String(index + 1).padStart(2, "0")}
              large={config.large !== false}
              className="bg-blue-700 text-white"
              visual={
                config.images
                  ? {
                      answerIndex: index,
                      display: "both",
                      url: img,
                      alt: "Answer illustration",
                    }
                  : undefined
              }
              percentage={config.results ? 20 : undefined}
            >
              {title}
            </AnswerButton>
          ))}
        </div>,
      ),
    )
  },
})
