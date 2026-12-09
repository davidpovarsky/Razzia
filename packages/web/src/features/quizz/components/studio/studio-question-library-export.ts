import {
  getSimpleQuestionExportIssue,
  type AuthoredQuizCard,
  type AuthoredSurveyCard,
  type SimpleQuestionExportIssue,
} from "@razzia/extensions/core"

export interface QuestionLibraryEntry {
  id: string
  gameId: string
  gameTitle: string
  question: string
  kind: "quiz" | "survey"
  reason?: "linked" | "personalise"
  card?: AuthoredQuizCard | AuthoredSurveyCard
}

export type QuestionLibraryExportScope = "selected" | "game" | "all"

export type QuestionLibraryExportReason =
  SimpleQuestionExportIssue | "linked" | "personalise"

export function planQuestionLibraryExport({
  entries,
  selectedIds,
  gameId,
  scope,
}: {
  entries: readonly QuestionLibraryEntry[]
  selectedIds: readonly string[]
  gameId: string
  scope: QuestionLibraryExportScope
}) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const requested =
    scope === "selected"
      ? [...new Set(selectedIds)].flatMap((id) => {
          const entry = byId.get(id)

          return entry ? [entry] : []
        })
      : entries.filter(
          (entry) =>
            scope === "all" || Boolean(gameId && entry.gameId === gameId),
        )
  const ready: Array<
    QuestionLibraryEntry & { card: AuthoredQuizCard | AuthoredSurveyCard }
  > = []
  const excluded: Array<{
    entry: QuestionLibraryEntry
    reason: QuestionLibraryExportReason
  }> = []

  for (const entry of requested) {
    const reason = entry.reason ?? getSimpleQuestionExportIssue(entry.card)

    if (reason || !entry.card) {
      excluded.push({ entry, reason: reason ?? "invalid" })
    } else {
      ready.push({ ...entry, card: entry.card })
    }
  }

  const games = new Set(requested.map((entry) => entry.gameId))
  const multiGameTitle =
    scope === "all" ? "Tadazz_All_Games" : "Tadazz_Selected"
  const title =
    games.size === 1 ? (requested[0]?.gameTitle ?? "Tadazz") : multiGameTitle
  const filename = `${
    title
      .replace(/[^\p{L}\p{N}_-]+/gu, "_")
      .replace(/^_+|_+$/gu, "")
      .slice(0, 80) || "Tadazz"
  }_Questions.xlsx`

  return { total: requested.length, ready, excluded, filename }
}
