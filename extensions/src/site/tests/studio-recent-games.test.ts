import { describe, expect, it } from "vitest"
import { recentStudioGames } from "../web/studio/recent-games"

describe("Studio dashboard games", () => {
  it("ranks actual edit time even when another game was hosted more recently", () => {
    const games = [
      { id: "1", subject: "Alpha", updatedAt: "2026-11-21T10:00:00Z" },
      { id: "2", subject: "Beta", updatedAt: "2026-11-24T10:00:00Z" },
      { id: "3", subject: "Renamed", updatedAt: "2026-11-22T10:00:00Z" },
    ]
    const results = [
      {
        id: "run-1",
        quizId: "3",
        subject: "Title before rename",
        date: "2026-11-25T10:00:00Z",
        playerCount: 3,
      },
      {
        id: "deleted-run",
        quizId: "deleted-quiz",
        subject: "Alpha",
        date: "2026-11-26T10:00:00Z",
        playerCount: 3,
      },
    ]

    expect(recentStudioGames(games, results).map(({ id }) => id)).toEqual([
      "2",
      "3",
      "1",
    ])
    expect(games.map(({ id }) => id)).toEqual(["1", "2", "3"])
  })

  it("keeps the incoming order when edit times are unknown, ignoring hosting history", () => {
    const games = [
      { id: "one", subject: "Duplicate" },
      { id: "two", subject: "Duplicate" },
      { id: "known", subject: "Unique" },
    ]
    const results = [
      {
        id: "a",
        subject: "Duplicate",
        date: "2026-11-26T10:00:00Z",
        playerCount: 1,
      },
      {
        id: "b",
        subject: "Unique",
        date: "2026-11-25T10:00:00Z",
        playerCount: 1,
      },
    ]

    expect(recentStudioGames(games, results).map(({ id }) => id)).toEqual([
      "one",
      "two",
      "known",
    ])
  })
  it("handles invalid dates without mutating the source", () => {
    const games = [
      { id: "unknown", subject: "Unknown", updatedAt: "bad date" },
      { id: "saved", subject: "Saved", updatedAt: "2026-11-29T10:00:00Z" },
    ]
    expect(recentStudioGames(games).map((game) => game.id)).toEqual([
      "saved",
      "unknown",
    ])
    expect(games[0].id).toBe("unknown")
  })
})
