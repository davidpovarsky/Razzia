import { describe, expect, it } from "vitest"
import { preflightShowImport } from "../../core/show-import-preflight"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"
import { readPublicQuestionLibrary } from "./public-question-library"

describe("public question library", () => {
  it("lists only the published catalogue, with unique identities and no selectable dependent questions", () => {
    const entries = readPublicQuestionLibrary()
    expect(entries.length).toBeGreaterThan(30)
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length)
    expect(
      entries.every((entry) =>
        publicDemoCatalogue.some((game) => game.id === entry.gameId),
      ),
    ).toBe(true)
    expect(entries.some((entry) => entry.reason === "linked")).toBe(true)
    expect(entries.some((entry) => entry.reason === "personalise")).toBe(true)
    expect(
      entries.filter((entry) => entry.reason).every((entry) => !entry.card),
    ).toBe(true)
  })
  it("imports the selectable cards using the existing authoring parser without rewriting answers", () => {
    const cards = readPublicQuestionLibrary().flatMap((entry) =>
      entry.card ? [{ ...entry.card, key: entry.id }] : [],
    )
    expect(cards.length).toBeGreaterThan(0)
    const result = preflightShowImport(
      JSON.stringify({
        format: "tada-show",
        version: 1,
        title: "Selected public questions",
        baseGameMode: "quiz",
        settings: [],
        cards,
      }),
      "questions.json",
    )
    expect(result.issues.filter((issue) => issue.severity === "error")).toEqual(
      [],
    )
    expect(result.ok).toBe(true)
    expect(result.summary?.questionCount).toBe(cards.length)
  })
})
