import type { QuizzWithId } from "@razzia/common/types/game"
import Game from "./game"
import { getIo } from "./io"
import Registry from "./registry"
import { assertRoomAdmission } from "./release-admission"

// Retry keys are scoped to a host principal and live only with their native room.
const creationRequests = new WeakMap<
  Game,
  { requestId: string; quizId: string; mode: "live" | "practice" }
>()

export class GameCreationRequestConflict extends Error {
  constructor() {
    super("game-creation-request-conflict")
  }
}

/** The same synchronous native creation path serves owner and delegated hosts. */
export function launchNativeGame(input: {
  managerId: string
  quiz: QuizzWithId
  requestId?: string
  mode?: "live" | "practice"
  delegation?: {
    contentOwnerId: string
    managedClientId: string
    sourceQuizId: string
  }
}): Game {
  const registry = Registry.getInstance()
  const mode = input.mode ?? "live"

  if (input.requestId) {
    const existing = registry
      .getAllGames()
      .find(
        (game) =>
          game.manager.clientId === input.managerId &&
          creationRequests.get(game)?.requestId === input.requestId,
      )

    if (existing) {
      if (
        creationRequests.get(existing)?.quizId !== input.quiz.id ||
        creationRequests.get(existing)?.mode !== mode ||
        existing.contentOwnerId !==
          (input.delegation?.contentOwnerId ?? input.managerId) ||
        existing.managedClientId !== input.delegation?.managedClientId
      ) {
        throw new GameCreationRequestConflict()
      }

      return existing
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

  if (input.requestId) {
    creationRequests.set(game, {
      requestId: input.requestId,
      quizId: input.quiz.id,
      mode,
    })
  }

  return game
}
