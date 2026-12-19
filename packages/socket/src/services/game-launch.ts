import type { QuizzWithId } from "@razzia/common/types/game"
import Game from "./game"
import { getIo } from "./io"
import Registry from "./registry"
import { assertRoomAdmission } from "./release-admission"

// Retry keys are scoped to a host principal and live only with their native room.
const creationRequests = new WeakMap<Game, Set<string>>()

export class GameCreationRequestConflict extends Error {
  constructor() {
    super("game-creation-request-conflict")
  }
}

interface NativeGameLaunchInput {
  managerId: string
  quiz: QuizzWithId
  requestId?: string
  mode?: "live" | "practice"
  resumeActive?: boolean
  delegation?: {
    contentOwnerId: string
    managedClientId: string
    sourceQuizId: string
  }
}

/** Retain the original direct creation interface for non-host callers. */
export function launchNativeGame(input: NativeGameLaunchInput): Game {
  return resolveNativeGameLaunch(input).game
}

/** The same synchronous creation/resume transaction serves owner and delegated hosts. */
export function resolveNativeGameLaunch(input: NativeGameLaunchInput) {
  const registry = Registry.getInstance()
  const mode = input.mode ?? "live"
  const scope = (game: Game) =>
    game.manager.clientId === input.managerId &&
    game.contentOwnerId ===
      (input.delegation?.contentOwnerId ?? input.managerId) &&
    game.managedClientId === input.delegation?.managedClientId &&
    game.sourceQuizId === input.quiz.id &&
    game.billingMode === mode
  const rememberRequest = (game: Game) => {
    if (input.requestId) {
      const requests = creationRequests.get(game) ?? new Set<string>()
      requests.add(input.requestId)
      creationRequests.set(game, requests)
    }
    return game
  }

  const games = registry.getAllGames()
  if (input.requestId) {
    const requestId = input.requestId
    const existing = games.find(
      (game) =>
        game.manager.clientId === input.managerId &&
        creationRequests.get(game)?.has(requestId),
    )

    if (existing) {
      if (!scope(existing)) {
        throw new GameCreationRequestConflict()
      }
      return { game: existing, resumed: true as const }
    }
  }

  if (input.resumeActive) {
    const active = games.filter(
      (game) => scope(game) && game.canResumeFromLibrary,
    )
    if (active.length > 1) {
      // Keep the exact live link authoritative when an older caller launched several rooms.
      throw new GameCreationRequestConflict()
    }
    if (active.length === 1) {
      return { game: rememberRequest(active[0]), resumed: true as const }
    }
  }

  assertRoomAdmission()
  const game = new Game(
    getIo(),
    input.managerId,
    input.quiz,
    input.delegation,
    mode,
  )
  registry.addGame(game)
  registry.markGameAsEmpty(game)
  game.recordActivityCreated()

  return { game: rememberRequest(game), resumed: false as const }
}
