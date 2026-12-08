import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { tadaShowV1Schema } from "../show-authoring-schema"
import { getAuthoredDemo } from "./public-demo-catalogue"

const games = [
  ["royal-quiz", "Venice"],
  ["neon-arcade", "Banana"],
  ["retro-tv", "A VCR"],
  ["magic-storybook", "Dragon"],
  ["sports-arena", "11"],
  ["mystery-noir", "Golden key"],
] as const

describe("six retained design samples", () => {
  it.each(games)(
    "%s starts with the approved scene's real answer and contains three playable acts",
    (id, firstAnswer) => {
      const demo = getAuthoredDemo(id)!
      const show = tadaShowV1Schema.parse(demo.show)
      const rounds = show.cards.filter(
        (card) => card.kind === "quiz" || card.kind === "survey",
      )
      const scored = rounds.filter((round) => round.kind === "quiz")
      const votes = rounds.filter((round) => round.kind === "survey")
      expect(rounds).toHaveLength(18)
      expect(scored).toHaveLength(id === "magic-storybook" ? 6 : 15)
      expect(votes).toHaveLength(id === "magic-storybook" ? 12 : 3)
      expect(rounds[0].kind).toBe("quiz")
      expect(
        rounds[0].answers[(rounds[0].correctAnswers?.[0] ?? 0) - 1].text,
      ).toBe(firstAnswer)
      expect(show.cards[0].kind).toBe("opening")
      expect(show.cards.at(-1)?.kind).toBe("closing")
      expect(
        show.cards.filter((card) => card.kind === "leaderboard"),
      ).toHaveLength(3)
      expect(show.defaults?.showTheme).toEqual({
        id,
        version: "1.1.0",
        overrides: {},
      })

      for (let act = 0; act < 3; act += 1) {
        const chapter = rounds.slice(act * 6, act * 6 + 6)
        expect(chapter.filter((round) => round.kind === "quiz")).toHaveLength(
          id === "magic-storybook" ? 2 : 5,
        )
        expect(chapter.filter((round) => round.kind === "survey")).toHaveLength(
          id === "magic-storybook" ? 4 : 1,
        )
      }
      for (const round of scored) {
        expect(round.correctAnswers).toHaveLength(1)
        expect(round.correctAnswers[0]).toBeGreaterThanOrEqual(1)
        expect(round.correctAnswers[0]).toBeLessThanOrEqual(
          round.answers.length,
        )
        expect(round.maxPoints).toBe(1000)
      }
      for (const round of votes) {
        expect(round.correctAnswers).toEqual([])
        expect(round.maxPoints).toBe(0)
      }
      const pictures = rounds.flatMap((round) =>
        round.answers.filter((answer) => answer.imageUrl),
      )
      expect(pictures.length).toBeGreaterThanOrEqual(4)
      for (const answer of pictures) {
        expect(answer.display).toBe("both")
        expect(answer.alt).toBe(answer.text)
        expect(
          existsSync(
            join(
              import.meta.dirname,
              "../../../../packages/web/public",
              answer.imageUrl!,
            ),
          ),
          answer.imageUrl,
        ).toBe(true)
      }
    },
  )

  it("provides the evidence needed to answer the opening mystery, without relying on artwork", () => {
    const first = getAuthoredDemo("mystery-noir")!.show.cards.find(
      (card) => card.kind === "quiz",
    )!
    expect(first.kind).toBe("quiz")

    if (first.kind === "quiz") {
      expect(first.question).toContain(
        "Use the metal key, not the code, coin or lever",
      )
    }
  })
})
