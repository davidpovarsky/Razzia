import { createRef } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { resolveShowTheme } from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4Data,
  TadazzV4Scene,
  TadazzV4StageHandle,
} from "../../src/presentation/tadazz-v4/types"

export interface PlatformRuleCase {
  theme: string
  version: string
  scene: TadazzV4Scene
  titles: string[]
  imageAnswers?: boolean
  photo?: boolean
  survey?: boolean
}

const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#849ac8"/></svg>',
)}`
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const container = document.getElementById("root")
if (!container) {
  throw new Error("Missing fixture root")
}

const root = createRoot(container)
let serial = 0

function visible(element: Element) {
  const box = element.getBoundingClientRect()

  return (
    box.width > 0 &&
    box.height > 0 &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
}

function textBox(element: Element) {
  const range = document.createRange()
  range.selectNodeContents(element)
  const { left, top, right, bottom } = range.getBoundingClientRect()

  return { left, top, right, bottom }
}

function overlaps(
  a: ReturnType<typeof textBox>,
  b: ReturnType<typeof textBox>,
) {
  return (
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
  )
}

const api = {
  catalog: showThemeRegistry
    .list()
    .map(({ id, version, rendererId, kind }) => ({ id, version, rendererId, kind })),
  async load(next: PlatformRuleCase) {
    const definition = showThemeRegistry.get(next.theme, next.version)
    if (!definition) {
      throw new Error(`Missing theme ${next.theme}@${next.version}`)
    }

    serial += 1
    const theme = resolveShowTheme({
      selection: { id: next.theme, version: next.version, overrides: {} },
      role: "spectator",
    })
    const shares = [55, 25, 12, 5, 3].slice(0, next.titles.length)
    const data: TadazzV4Data = {
      question: "Which answer matches this question?",
      questionKey: `rules:${serial}`,
      number: 1,
      answerCount: next.titles.length,
      answers: next.titles.map((title) => ({
        title,
        ...(next.imageAnswers
          ? { imageUrl: picture, display: "both" as const }
          : {}),
      })),
      counts: shares,
      percentages: shares,
      solutions: next.survey ? undefined : [0],
      mode: next.survey ? "survey" : "quiz",
      cardsAlreadyOnStage: true,
      questionAlreadyOnStage: true,
      resultElapsedMs: 9000,
      ...(next.photo ? { photoLayout: true, questionImage: picture } : {}),
    }
    const stage = createRef<TadazzV4StageHandle>()
    flushSync(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ShowThemeScope theme={theme}>
            <TadazzV4Stage
              key={serial}
              ref={stage}
              initialScene={next.scene}
              initialData={data}
              reducedMotion
            />
          </ShowThemeScope>
        </I18nextProvider>,
      )
    })
    await document.fonts.ready
    await new Promise((resolve) => {
      setTimeout(resolve, 120)
    })
    stage.current?.skipToEnd()
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    })
  },
  measure() {
    const copies = [
      ...document.querySelectorAll<HTMLElement>("[data-stage-answer-copy]"),
    ].filter(visible)
    const glows = [...document.querySelectorAll(".tzv4-stage *")]
      .filter(
        (element) =>
          visible(element) &&
          [...element.childNodes].some(
            (node) => node.nodeType === 3 && node.textContent?.trim(),
          ) &&
          /(?:^|\) )0px 0px (?!0px)/u.test(getComputedStyle(element).textShadow),
      )
      .map(
        (element) =>
          `${element.className}: ${getComputedStyle(element).textShadow}`,
      )

    return {
      answers: copies.map((copy) => {
        const frame = copy.parentElement ?? copy
        const card = copy.closest("[data-v4-choice], .sb-track, .fm-answer, article")
        const box = textBox(copy)
        const metrics = [
          ...(card?.querySelectorAll(
            ".result-percentage, .photo-choice-result, [data-studio-element='results'], .answer-index, .photo-choice-label, .answer-result-badge",
          ) ?? []),
        ].filter((element) => visible(element) && element.textContent?.trim())

        return {
          text: copy.textContent,
          font: Number.parseFloat(getComputedStyle(copy).fontSize),
          theme: Number.parseFloat(getComputedStyle(frame).fontSize),
          frame: [frame.clientWidth, frame.clientHeight],
          content: [copy.scrollWidth, copy.scrollHeight],
          clipped:
            copy.scrollHeight > frame.clientHeight + 1 ||
            copy.scrollWidth > frame.clientWidth + 1,
          collisions: metrics
            .filter((element) => overlaps(box, textBox(element)))
            .map((element) => element.className),
        }
      }),
      fills: document.querySelectorAll(
        "[data-full-card-result-fill], .sb-fill",
      ).length,
      glows: [...new Set(glows)],
    }
  },
}

declare global {
  interface Window {
    platformRules: typeof api
  }
}
window.platformRules = api
