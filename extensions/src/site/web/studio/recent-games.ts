import type { ResultMeta } from "./Events"
import type { QuizMeta } from "./MyGames"

function timestamp(date: string | undefined) {
  const value = date ? Date.parse(date) : 0

  return Number.isFinite(value) ? value : 0
}

export function recentStudioGames(
  games: readonly QuizMeta[],
  _results: readonly ResultMeta[] = [],
) {
  return [...games].sort(
    (a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt),
  )
}
