import { useState } from "react"
import {
  mount,
  ThemeStage,
  QuestionTitle,
  AnswerCard,
  AnswerBadge,
  AnswerContent,
  AnswerButton,
  SubmitButton,
  ResultMeter,
  RoomJoin,
  Timer,
  ThemeMedia,
  ThemeElement,
  ThemeDecorations,
  StoryTieChoices,
  EstimationInput,
  type ThemeSDK,
} from "../../src/presentation/package-runtime/sdk"

let latest: ThemeSDK | undefined = undefined
let serial = 0
// The wrapper invokes the captured native method with the original element receiver.
// oxlint-disable-next-line typescript/unbound-method
const originalAnimate = Element.prototype.animate
Element.prototype.animate = function animate(...args) {
  const animation = originalAnimate.apply(this, args)
  serial += 1
  Object.assign(animation, { qaSerial: serial })

  return animation
}
Object.assign(window, {
  sdkQA: {
    sample() {
      const cards = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-studio-element^="answer:"]',
        ),
      ).filter(
        (node) =>
          !node.parentElement?.closest('[data-studio-element^="answer:"]'),
      )

      return {
        phase: latest?.snapshot.phase,
        question: latest?.snapshot.questionId,
        cards: cards.map((node) => ({
          marker: node.dataset.studioElement,
          opacity: Number(getComputedStyle(node).opacity),
          transform: getComputedStyle(node).transform,
          width: node.offsetWidth,
          height: node.offsetHeight,
          color: getComputedStyle(node).color,
          background: getComputedStyle(node).backgroundColor,
        })),
        animations: document
          .getAnimations()
          .filter((animation) => animation.id === "tadazz-sdk-motion")
          .map((animation) => ({
            serial: (animation as Animation & { qaSerial: number }).qaSerial,
            marker: (animation.effect as KeyframeEffect).target?.getAttribute(
              "data-studio-element",
            ),
            state: animation.playState,
            time: animation.currentTime,
            delay: animation.effect?.getTiming().delay,
            duration: animation.effect?.getTiming().duration,
            easing: animation.effect?.getTiming().easing,
            frames: (animation.effect as KeyframeEffect).getKeyframes(),
          })),
      }
    },
    submit(ids: string[]) {
      latest?.submitAnswer(ids)
    },
    resolveTie(index: number) {
      latest?.resolveStoryTie(index)
    },
    estimate(value: number) {
      latest?.submitEstimation(value)
    },
  },
})

function Fixture(sdk: ThemeSDK) {
  latest = sdk
  const { snapshot } = sdk
  const [estimate, setEstimate] = useState(0)
  const manual = snapshot.scene?.preset === "markers"

  return (
    <ThemeStage
      className="my-stage"
      style={{
        height: "100vh",
        position: "relative",
        background: "#102030",
        color: "#ddeeff",
        padding: 24,
      }}
    >
      <QuestionTitle />
      <Timer />
      <ThemeElement
        elementId="theme:crest"
        image
        className="crest"
        style={{
          position: "absolute",
          top: 10,
          left: 10,
          width: 40,
          height: 40,
        }}
      />
      <ThemeDecorations />
      <StoryTieChoices />
      {snapshot.phase === "lobby" ? <RoomJoin /> : null}
      {snapshot.media ? (
        <ThemeMedia
          style={{
            position: "absolute",
            top: 20,
            right: 20,
            width: 320,
            height: 180,
          }}
        />
      ) : null}
      {snapshot.questionType === "estimation" ? (
        <div>
          <EstimationInput
            value={estimate}
            onChange={(event) => setEstimate(Number(event.target.value))}
          />
          <button
            id="estimate-submit"
            onClick={() => sdk.submitEstimation(estimate)}
          >
            Estimate
          </button>
        </div>
      ) : (
        <div
          data-studio-element="answers"
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}
        >
          {snapshot.answers.map((answer, index) =>
            manual ? (
              <article
                key={answer.id}
                className="custom-card"
                data-studio-element={`answer:${index}`}
                style={{
                  background: "#426487",
                  color: "#fbca89",
                  height: 120,
                  borderRadius: 23,
                  transform: "rotate(2deg)",
                }}
              >
                <i
                  className="answer-index"
                  data-studio-element={`answer-badge:${index}`}
                >
                  {index + 1}
                </i>
                <div className="answer-figure">
                  <span>{answer.label}</span>
                </div>
              </article>
            ) : (
              <AnswerCard
                key={answer.id}
                answerId={answer.id}
                className="my-card"
                style={{
                  background: "#426487",
                  color: "#fbca89",
                  height: 120,
                  borderRadius: 23,
                  transform: "rotate(2deg)",
                }}
              >
                <AnswerBadge answerId={answer.id} />
                <AnswerContent answerId={answer.id} />
                {snapshot.role === "player" ? (
                  <AnswerButton answerId={answer.id} id={`choose-${answer.id}`}>
                    Choose
                  </AnswerButton>
                ) : null}
                <ResultMeter answerId={answer.id} />
              </AnswerCard>
            ),
          )}
        </div>
      )}
      {snapshot.role === "player" ? <SubmitButton id="submit" /> : null}
    </ThemeStage>
  )
}
mount(Fixture)
