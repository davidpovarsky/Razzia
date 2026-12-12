import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import {
  TadazzStage,
  type TadazzStageHandle,
} from "../../src/presentation/tadazz-show/TadazzStage"
import SingleAnswers from "../../../packages/web/src/features/questions/single/components/SingleAnswers"
import PreparedAnswers from "../../../packages/web/src/features/game/components/PreparedAnswers"
import PhotoCardGrid from "../../../packages/web/src/features/game/components/PhotoCardGrid"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "../../../packages/web/src/features/game/utils/answer-style"

function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

await i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const node = requireFixtureValue(
  document.getElementById("root"),
  "Missing answer digit fixture root",
)
const root = createRoot(node)
const names = [
  "First choice",
  "Second choice",
  "Third choice",
  "Fourth choice",
  "Fifth choice",
]
const photo = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#133878"/><circle cx="160" cy="120" r="80" fill="#ffc851"/></svg>',
)}`
let generation = 0
const selections: Array<{ mode: string; indices: number[] }> = []
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })

async function load(mode: string, result = false, count = 4) {
  const answers = names.slice(0, count)
  const select = (indices: number[]) => selections.push({ mode, indices })

  generation += 1

  const key = generation
  const legacy = createRef<TadazzStageHandle>()
  const data = {
    question: "Choose the matching telephone key",
    questionKey: "digits-qa/1",
    number: 1,
    totalQuestions: 1,
    answers: answers.map((title) => ({ title })),
    mode: "quiz" as const,
    interactive: !result,
    onSelectOption: (index: number) => select([index]),
    seconds: 30,
    ...(result
      ? {
          counts: answers.map((_, i) => (i === count - 1 ? 3 : 0)),
          solutions: [count - 1],
        }
      : {}),
  }
  flushSync(() => {
    if (mode.startsWith("v4")) {
      const resultScene = result ? "survey-results" : "voting-open"
      root.render(
        <TadazzV4Stage
          key={key}
          reducedMotion
          initialScene={mode === "v4-photo" ? "question-image" : resultScene}
          initialData={{
            ...data,
            ...(mode === "v4-photo" ? { questionImage: photo } : {}),
          }}
        />,
      )
    } else if (mode === "motion") {
      root.render(
        <TadazzStage
          key={key}
          ref={legacy}
          reducedMotion
          interactive={!result}
          onSelectOption={(index) => select([index])}
          backdropUrl={photo}
        />,
      )
    } else if (mode === "razzia-prepared") {
      root.render(<PreparedAnswers key={key} totalAnswers={count} />)
    } else if (mode === "razzia-photo") {
      root.render(
        <PhotoCardGrid
          key={key}
          answers={answers}
          onSubmit={(index) => select([index])}
          readOnly={result}
        />,
      )
    } else {
      root.render(
        <SingleAnswers
          key={key}
          answers={answers}
          onSubmit={select}
          readOnly={result}
          fill={false}
        />,
      )
    }
  })

  if (mode === "motion") {
    const question = {
      key: "digits-qa/1",
      question: data.question,
      number: 1,
      totalQuestions: 1,
      options: answers.map((label) => ({ label })),
    }
    await requireFixtureValue(
      legacy.current,
      "Legacy answer stage has not committed",
    ).showQuestion(question)
    await requireFixtureValue(
      legacy.current,
      "Legacy answer stage has not committed",
    ).openVoting(30, undefined, question)

    if (result) {
      await requireFixtureValue(
        legacy.current,
        "Legacy answer stage has not committed",
      ).lockVoting()
      await requireFixtureValue(
        legacy.current,
        "Legacy answer stage has not committed",
      ).revealResults({
        mode: "quiz",
        solutions: [count - 1],
        counts: answers.map((_, i) => (i === count - 1 ? 3 : 0)),
      })
    }
  }

  await nextFrame()
  await nextFrame()

  return { mode, result, answers }
}

Object.assign(window, {
  answerDigits: {
    load,
    selections: () => selections.slice(),
    styles: () => ({ colors: ANSWERS_COLORS, labels: ANSWERS_LABELS }),
  },
})
