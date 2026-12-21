import type { QuizMeta } from "../studio/MyGames"
import { recentStudioGames } from "../studio/recent-games"

export const HOMEPAGE_RECENT_GAMES_LIMIT = 3

export function homepageRecentGames(games: readonly QuizMeta[]) {
  return recentStudioGames(games).slice(0, HOMEPAGE_RECENT_GAMES_LIMIT)
}

export function homepageGameLinks(gameId: string) {
  const id = encodeURIComponent(gameId)

  return {
    edit: `/manager/quizz/${id}`,
    prepare: `/studio/prepare?quiz=${id}`,
  }
}

export class HomepageAccountChangedError extends Error {
  constructor() {
    super("homepage-account-changed")
    this.name = "HomepageAccountChangedError"
  }
}

/** Do not cache a response under an account that stopped owning this request. */
export async function readForHomepageAccount<T>(
  accountId: string,
  currentAccountId: () => string,
  read: () => Promise<T>,
): Promise<T> {
  const requireAccount = () => {
    if (!accountId || currentAccountId() !== accountId) {
      throw new HomepageAccountChangedError()
    }
  }
  requireAccount()
  const value = await read()
  requireAccount()

  return value
}
