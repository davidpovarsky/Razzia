import { describe, expect, it } from "vitest"
import {
  generateSimpleShowWorkbookTemplate,
  parseTadaShowWorkbook,
  type AuthoredQuizCard,
} from "@razzia/extensions/core"
import {
  planQuestionLibraryExport,
  type QuestionLibraryEntry,
} from "./studio-question-library-export"

const fixture = (): QuestionLibraryEntry[] => {
  const card = parseTadaShowWorkbook(generateSimpleShowWorkbookTemplate())
    .cards[0] as AuthoredQuizCard

  return [
    {
      id: "one:a",
      gameId: "one",
      gameTitle: "Family / One",
      question: card.question,
      kind: "quiz",
      card,
    },
    {
      id: "two:b",
      gameId: "two",
      gameTitle: "Second game",
      question: "Second question",
      kind: "quiz",
      card: { ...card, key: "b", question: "Second question" },
    },
    {
      id: "one:linked",
      gameId: "one",
      gameTitle: "Family / One",
      question: "Needs a video",
      kind: "quiz",
      reason: "linked",
    },
    {
      id: "one:personal",
      gameId: "one",
      gameTitle: "Family / One",
      question: "Needs a verified family answer",
      kind: "quiz",
      reason: "personalise",
    },
  ]
}

describe("Question-library Excel scope", () => {
  it("preserves selections across game filters and keeps their original selection order", () => {
    const entries = fixture()
    const before = structuredClone(entries)
    const selectedIds = ["two:b", "one:a", "two:b", "private:unknown"]
    const result = planQuestionLibraryExport({
      entries,
      selectedIds,
      gameId: "one",
      scope: "selected",
    })
    expect(result.ready.map((entry) => entry.id)).toEqual(["two:b", "one:a"])
    expect(result.total).toBe(2)
    expect(result.excluded).toEqual([])
    expect(result.filename).toBe("Tadazz_Selected_Questions.xlsx")
    expect(entries).toEqual(before)
    expect(selectedIds).toEqual(["two:b", "one:a", "two:b", "private:unknown"])
  })

  it("reports every excluded question in the selected game's real count", () => {
    const result = planQuestionLibraryExport({
      entries: fixture(),
      selectedIds: [],
      gameId: "one",
      scope: "game",
    })
    expect(result.total).toBe(3)
    expect(result.ready).toHaveLength(1)
    expect(result.excluded.map((entry) => entry.reason)).toEqual([
      "linked",
      "personalise",
    ])
    expect(result.filename).toBe("Family_One_Questions.xlsx")
  })

  it("uses only the authenticated response for all-games scope and requires a selected game for game scope", () => {
    const entries = fixture()
    const all = planQuestionLibraryExport({
      entries,
      selectedIds: [],
      gameId: "one",
      scope: "all",
    })
    expect(all.total).toBe(4)
    expect(all.ready).toHaveLength(2)
    expect(all.excluded).toHaveLength(2)
    const noGame = planQuestionLibraryExport({
      entries,
      selectedIds: [],
      gameId: "",
      scope: "game",
    })
    expect(noGame.total).toBe(0)
    expect(noGame.ready).toEqual([])
  })
})
