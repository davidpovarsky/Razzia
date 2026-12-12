import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { StageIdentityV4 } from "./components"
import { normalizeData, type TadazzV4Data, type TadazzV4Scene } from "./types"

const render = (data: TadazzV4Data, scene: TadazzV4Scene = "leaderboard") =>
  renderToStaticMarkup(
    createElement(StageIdentityV4, {
      scene,
      data: normalizeData({
        ...data,
        labels: {
          storyRound: "Round",
          questionLabel: "Question",
          ...data.labels,
        },
      }),
      assetBase: "/native/",
    }),
  )

describe("leaderboard question identity", () => {
  it("keeps the brand but omits unavailable context on a direct seek or reconnect", () => {
    const html = render({
      round: undefined,
      number: undefined,
      totalQuestions: null,
    })
    expect(html).toContain('class="stage-brand-logo"')
    expect(html).not.toContain("stage-round-pill")
    expect(html).not.toContain("Round 01")
    expect(html).not.toContain("Question")
  })

  it("retains the actual periodic live round, question and isolated numeric range", () => {
    const html = render({ round: 3, number: 7, totalQuestions: 20 })
    expect(html).toContain("Round 03")
    expect(html).toContain('Question <bdi dir="ltr">07 / 20</bdi>')
  })

  it("does not hide a real first round and first question", () => {
    const html = render({ round: 1, number: 1, totalQuestions: 20 })
    expect(html).toContain("Round 01")
    expect(html).toContain('<bdi dir="ltr">01 / 20</bdi>')
  })

  it("keeps an available question without inventing an unavailable round", () => {
    const html = render({ number: 7, totalQuestions: null })
    expect(html).not.toContain("Round")
    expect(html).toContain('Question <bdi dir="ltr">07</bdi>')
    expect(html).not.toContain(" · ")
  })

  it("does not turn invalid or zero context into question one", () => {
    const html = render({ round: Number.NaN, number: 0 })
    expect(html).not.toContain("stage-round-pill")
  })

  it("preserves existing question and round-recap presentation", () => {
    const question = render({}, "question")
    expect(question).toContain("Round 01")
    expect(question).toContain('<bdi dir="ltr">01</bdi>')
    const recap = render(
      { round: 3, number: 7, showQuestionNumber: false },
      "round-recap",
    )
    expect(recap).toContain("Round 03")
    expect(recap).not.toContain("Question")
  })
})
