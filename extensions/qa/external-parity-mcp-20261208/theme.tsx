import {
  mount,
  ThemeStage,
  QuestionTitle,
  AnswerCard,
  AnswerContent,
  ResultFill,
  ThemeMedia,
  Timer,
  type ThemeSDK,
} from "../../src/presentation/package-runtime/sdk"

let latest: ThemeSDK | undefined = undefined
const identity = crypto.randomUUID()
let heading: Element | null = null
let answers: Element[] = []
Object.assign(window, {
  runtimeQA: {
    sample() {
      const currentHeading = document.querySelector("[data-preview-question]")
      heading ??= currentHeading
      const currentAnswers = Array.from(
        document.querySelectorAll("[data-preview-answer]"),
      )

      if (!answers.length && currentAnswers.length) {
        answers = currentAnswers
      }

      return {
        identity,
        snapshot: latest?.snapshot,
        sameHeading: heading === currentHeading,
        sameAnswers: currentAnswers.every(
          (node, index) => answers[index] === node,
        ),
        color: currentHeading && getComputedStyle(currentHeading).color,
        image: document.querySelector<HTMLImageElement>("[data-preview-image]")
          ?.src,
        imageComplete: document.querySelector<HTMLImageElement>(
          "[data-preview-image]",
        )?.naturalWidth,
        animations: document
          .getAnimations()
          .filter((animation) => animation.id === "tadazz-sdk-motion")
          .map((animation) => ({
            state: animation.playState,
            time: animation.currentTime,
          })),
      }
    },
    submit() {
      latest?.submitAnswer(["1"])
      latest?.submitEstimation(42)
      latest?.resolveStoryTie(0)
    },
  },
})
function Theme(sdk: ThemeSDK) {
  latest = sdk
  const s = sdk.snapshot

  return (
    <ThemeStage
      data-theme-layout="private-preview"
      style={{ padding: 24, height: "100%", color: "#faf5df" }}
    >
      <QuestionTitle data-preview-question />
      <Timer data-preview-timer />
      {s.questionImage && (
        <img
          data-preview-image
          src={s.questionImage}
          alt="Hydrated preview"
          style={{ width: 40, height: 40 }}
        />
      )}
      <section style={{ display: "flex", gap: 16 }}>
        {s.answers.map((answer) => (
          <AnswerCard
            key={answer.id}
            answerId={answer.id}
            data-preview-answer
            style={{
              position: "relative",
              flex: 1,
              padding: 24,
              border: "2px solid #dfa959",
              borderRadius: 12,
              minHeight: 100,
            }}
          >
            <ResultFill answerId={answer.id} />
            <AnswerContent answerId={answer.id} />
          </AnswerCard>
        ))}
      </section>
      {s.media && (
        <ThemeMedia
          data-preview-media
          style={{
            position: "absolute",
            left: 80,
            top: 400,
            width: 400,
            height: 80,
          }}
        />
      )}
    </ThemeStage>
  )
}
mount(Theme)
