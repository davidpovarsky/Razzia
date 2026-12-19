import { expect, it } from "vitest"
import { getAuthoredDemo, getPublicDemo } from "./public-demo-catalogue"
import { usesAtelierLaunch } from "../platform-opening"

it("publishes Office Plot Twist with its editable native theme", () => {
  const id = "office-plot-twist"
  expect(getPublicDemo(id)).toEqual(getAuthoredDemo(id))
  const draft = getAuthoredDemo(id)!
  const { cards, defaults } = draft.show
  expect(defaults.showTheme.id).toBe("office-plot-twist-atelier")
  expect(usesAtelierLaunch(defaults.showTheme.id, true, true)).toBe(true)
  expect(JSON.stringify(draft)).not.toMatch(
    /yhs|staff-logo|school-logo|mrs |brush with chaos/i,
  )
  const questions = cards.filter((c) => c.kind === "survey")
  expect(questions).toHaveLength(15)
  for (const [n, q] of questions.entries()) {
    expect(q.timeSeconds).toBe(25)
    expect(q.answers).toHaveLength(4)
    q.answers.forEach((a, i) =>
      expect(a.imageUrl).toBe(
        "/tadazz-show/office-plot-twist/R" +
          (Math.floor(n / 5) + 1) +
          "-Q" +
          ((n % 5) + 1) +
          "-A" +
          (i + 1) +
          ".webp",
      ),
    )
  }
  for (const n of [1, 2, 3]) {
    const sequence = cards
      .slice(cards.findIndex((c) => c.key === "r" + n + "-q5") + 1)
      .slice(0, 4)
    expect(sequence.map((c) => c.kind)).toEqual([
      "answerRecap",
      "animation",
      "animation",
      "animation",
    ])
    expect(sequence.map((c) => ("durationMs" in c ? c.durationMs : 0))).toEqual(
      [8000, 30000, 60000, 9600],
    )
  }
  for (const card of [cards[0], cards.at(-2)]) {
    expect(card).toMatchObject({
      title: "The Office Plot Twist",
      subtitle: "One team. Three disasters. Endless possibilities.",
      textOverlay: true,
      durationMs: 10000,
      audio: {
        mode: "custom",
        url: "/tadazz-show/office-plot-twist/canvas.mp3",
      },
    })
  }
})
