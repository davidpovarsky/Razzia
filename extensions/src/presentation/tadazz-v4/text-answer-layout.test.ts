import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, it, expect } from "vitest"
import { FivePictureAnswersV4, QuestionImageV4, TopPickV4 } from "./components"
const answers = [
  "Just one more thing…",
  "Technical problems",
  "Off-topic conversations",
  "Someone arriving late",
].map((title) => ({ title }))
const images = answers.map((a, i) => ({
  ...a,
  imageUrl: `/image-${i}.png`,
}))
describe("answer layout uses real content, never numeral artwork", () => {
  it("uses text cards without image placeholders", () => {
    const html = renderToString(
      createElement(FivePictureAnswersV4, { data: { answers } }),
    )
    expect(html).toContain('data-answer-layout="text"')
    expect(html).not.toContain("answer-monogram")
    expect(html).not.toContain("tz-photo-frame")
    for (const answer of answers) {
      expect(html).toContain(answer.title)
    }
  })
  it("uses image cards for a complete image set", () => {
    const html = renderToString(
      createElement(FivePictureAnswersV4, { data: { answers: images } }),
    )
    expect(html).toContain('data-answer-layout="image"')
    expect(html.match(/class="answer-image"/g)).toHaveLength(4)
    expect(html).not.toContain("answer-monogram")
  })
  it("keeps real images and text fallbacks together in mixed answer sets", () => {
    for (const list of [
      [...images.slice(0, 3), answers[3]],
      [...images.slice(0, 3), { ...images[3], imageUrl: null }],
    ]) {
      const html = renderToString(
        createElement(FivePictureAnswersV4, { data: { answers: list } }),
      )
      expect(html).toContain('data-answer-layout="image"')
      expect(html.match(/class="answer-image"/g)).toHaveLength(3)
      expect(html).toContain('data-answer-layout="text"')
      expect(html).toContain(answers[3].title)
    }
  })
  it("honours text-only display even when an earlier image is retained", () => {
    const html = renderToString(
      createElement(FivePictureAnswersV4, {
        data: {
          answers: images.map((a) => ({ ...a, display: "text" as const })),
        },
      }),
    )
    expect(html).not.toContain("tz-photo-frame")
    for (const answer of answers) {
      expect(html).toContain(answer.title)
    }
  })
  it("retains result semantics on text cards", () => {
    const html = renderToString(
      createElement(FivePictureAnswersV4, {
        data: { answers, mode: "quiz", solutions: [2], counts: [0, 1, 3, 0] },
        results: true,
      }),
    )
    expect(html).toContain("is-correct")
    expect(html).toContain("is-incorrect")
    expect(html).toContain('data-result="true"')
  })
  it("keeps question illustrations independent from text answers", () => {
    const html = renderToString(
      createElement(QuestionImageV4, {
        data: {
          answers,
          question: "Which one?",
          questionImage: "/question.png",
        },
      }),
    )
    expect(html).toContain('data-answer-layout="text"')
    expect(html).toContain('src="/question.png"')
    expect(html).not.toContain("photo-answer-image")
  })
  it("keeps photo-question percentages separate from the correct badge, including when percentages are hidden", () => {
    for (const showPercentages of [true, false]) {
      const html = renderToString(
        createElement(QuestionImageV4, {
          data: {
            answers,
            questionImage: "/question.png",
            mode: "quiz",
            solutions: [2],
            counts: [0, 1, 3, 0],
            showPercentages,
          },
        }),
      )
      expect(
        html.match(
          /class="answer-result-badge[^"]*"[^>]*aria-hidden="false"/gu,
        ),
      ).toHaveLength(1)
      expect(html).toContain("Correct answer")
      expect(html).toContain('src="/question.png"')
      const labels = [
        ...html.matchAll(/class="photo-choice-result"[^>]*>/gu),
      ].map((match) => match[0])
      expect(labels).toHaveLength(4)
      for (const label of labels) {
        expect(label).toContain(
          'aria-hidden="' + String(!showPercentages) + '"',
        )
        expect(label).toContain(
          "visibility:" + (showPercentages ? "visible" : "hidden"),
        )
      }
      for (const result of html.matchAll(
        /class="photo-choice-result"[^>]*>(.*?)<\/span>/gu,
      )) {
        expect(result[1]).not.toContain("Correct answer")
      }
    }
  })
  it("does not expose a photo-question verdict or fill before results", () => {
    const html = renderToString(
      createElement(QuestionImageV4, {
        data: {
          answers,
          mode: "quiz",
          solutions: [2],
          counts: [0, 1, 3, 0],
          questionImage: "/question.png",
        },
        results: false,
      }),
    )
    expect(html).not.toContain("is-correct")
    expect(html).not.toContain("is-incorrect")
    const labels = [...html.matchAll(/class="photo-choice-result"[^>]*>/gu)]
    expect(labels).toHaveLength(4)
    for (const [label] of labels) {
      expect(label).toContain('aria-hidden="true"')
      expect(label).toContain("visibility:hidden")
    }
    expect(
      html.match(
        /data-full-card-result-fill="" aria-hidden="true" style="opacity:0"/g,
      ),
    ).toHaveLength(4)
    expect(html.match(/scaleX\(0\)/g)).toHaveLength(4)
  })
  it("does not replace a text winner with a giant number", () => {
    const html = renderToString(
      createElement(TopPickV4, { data: { answers, topIndex: 0 } }),
    )
    expect(html).toContain("spotlight-text-only")
    expect(html).not.toContain("answer-monogram")
  })
})
