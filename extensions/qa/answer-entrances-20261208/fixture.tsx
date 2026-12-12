import { createRef, useRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4StageHandle,
  TadazzV4Data,
} from "../../src/presentation/tadazz-v4/types"
import { useSharedAnswerEntrance } from "../../src/presentation/use-shared-answer-entrance"
import { sharedAnswerCards } from "../../src/presentation/answer-entrance-motion"
import AnswerButton from "../../../packages/web/src/features/game/components/AnswerButton"
import type { AnswerEntrancePreset } from "../../src/core/answer-entrances"

function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

const i18n = i18next.createInstance()
await i18n.init({ lng: "en", resources: { en: { translation: {} } } })
const root = createRoot(
  requireFixtureValue(
    document.getElementById("root"),
    "Missing answer entrance fixture root",
  ),
)
let ref = createRef<TadazzV4StageHandle>()
let serial = 0,
  data: TadazzV4Data = {}
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
const svg = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#849ac8"/><circle cx="200" cy="200" r="90" fill="#efce87"/></svg>',
)}`
function Legacy({
  preset,
  count,
  reduced,
}: {
  preset: AnswerEntrancePreset
  count: number
  reduced: boolean
}) {
  const element = useRef<HTMLDivElement>(null)
  useSharedAnswerEntrance(element, preset, {
    epoch: String(serial),
    reducedMotion: reduced,
  })

  return (
    <div
      ref={element}
      style={{
        width: "100%",
        height: "100%",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: "20px",
        padding: 20,
      }}
    >
      {Array.from({ length: count }, (_, i) => (
        <AnswerButton
          key={i}
          label={String(i + 1)}
          answerIndex={i}
          style={{ backgroundColor: "#53628a", color: "#fff", height: 110 }}
        >{`Answer ${i + 1}`}</AnswerButton>
      ))}
    </div>
  )
}
function cardTracks() {
  return document
    .getAnimations()
    .filter(
      (a) =>
        a.id === "tadazz-answer-entrance" && a.effect instanceof KeyframeEffect,
    )
}
function getCards() {
  return sharedAnswerCards(
    requireFixtureValue(
      document.getElementById("root"),
      "Missing answer entrance fixture root",
    ),
  )
}
function sample() {
  return getCards().map((card) => ({
    opacity: Number(getComputedStyle(card).opacity),
    transform: getComputedStyle(card).transform,
    clip: getComputedStyle(card).clipPath,
    text: card.textContent,
    geometry: [
      card.offsetWidth,
      card.offsetHeight,
      card.offsetLeft,
      card.offsetTop,
    ],
  }))
}
Object.assign(window, {
  entranceQA: {
    catalog: showThemeRegistry
      .list()
      .map((d) => ({ id: d.id, version: d.version, renderer: d.rendererId })),
    async load(config: {
      id: string
      version: string
      preset?: AnswerEntrancePreset
      count: number
      photo?: boolean
      images?: boolean
      reduced?: boolean
    }) {
      serial += 1
      ref = createRef()
      const theme = resolveShowTheme({
        selection: {
          id: config.id,
          version: config.version,
          overrides: config.preset ? { answerEntrance: config.preset } : {},
        },
        role: "manager",
      })
      data = {
        question: "Which is our favourite tradition?",
        questionKey: String(serial),
        answerCount: config.count,
        answers: Array.from({ length: config.count }, (_, i) => ({
          title: `Answer ${i + 1}`,
          ...(config.images ? { imageUrl: svg, display: "both" as const } : {}),
        })),
        ...(config.photo ? { questionImage: svg, photoLayout: true } : {}),
        questionAlreadyOnStage: true,
        mode: "quiz",
        showPercentages: true,
      }
      flushSync(() =>
        root.render(
          <I18nextProvider i18n={i18n}>
            <ShowThemeScope theme={theme}>
              {config.id === "razzia-original" ? (
                <Legacy
                  key={serial}
                  preset={requireFixtureValue(
                    theme.answerEntrance,
                    "Missing legacy answer entrance preset",
                  )}
                  count={config.count}
                  reduced={Boolean(config.reduced)}
                />
              ) : (
                <TadazzV4Stage
                  key={serial}
                  ref={ref}
                  initialScene={
                    config.photo ? "question-image" : "picture-answers"
                  }
                  initialData={data}
                  reducedMotion={Boolean(config.reduced)}
                />
              )}
            </ShowThemeScope>
          </I18nextProvider>,
        ),
      )
      await nextFrame()
      const tracks = cardTracks()
      for (const a of document.getAnimations()) {
        a.pause()
        a.currentTime = 0
      }
      await nextFrame()

      return {
        preset: theme.answerEntrance,
        cards: sample(),
        tracks: tracks.map((a) => {
          const effect = a.effect as KeyframeEffect

          return {
            card: getCards().includes(effect.target as HTMLElement),
            delay: effect.getTiming().delay,
            duration: effect.getTiming().duration,
            frames: effect.getKeyframes(),
          }
        }),
      }
    },
    async seek(ms: number) {
      for (const a of document.getAnimations()) {
        a.pause()
        a.currentTime = ms
      }
      await nextFrame()

      return sample()
    },
    async continue() {
      if (ref.current) {
        void ref.current.play("voting-open", {
          ...data,
          cardsAlreadyOnStage: true,
        })
        await nextFrame()
      }

      return cardTracks().length
    },
  },
})
