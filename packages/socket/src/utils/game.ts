import { MAX_POINTS } from "@razzia/common/constants"
import type { Question } from "@razzia/common/types/game"
import type { Socket } from "@razzia/common/types/game/socket"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { getClientId } from "@razzia/socket/utils/socket"
import { canSocketHostGame } from "@razzia/socket/services/managed-client-authorization"

type GameCallback = (_game: Game) => void | Promise<void>

const resolveGame = (gameId: string | undefined): Game | undefined =>
  gameId ? Registry.getInstance().getGameById(gameId) : undefined

export const withManagerGame = (
  gameId: string | undefined,
  socket: Socket,
  handler:
    GameCallback | { allow: GameCallback; deny: (error: string) => void },
): void => {
  const { allow: callback, deny } =
    typeof handler === "function"
      ? { allow: handler, deny: undefined }
      : handler
  const game = resolveGame(gameId)

  if (!game) {
    deny?.("errors:game.notFound")
    socket.emit("game:errorMessage", "errors:game.notFound")

    return
  }

  if (!game.hasManagerSocket(socket.id) || !canSocketHostGame(socket, game)) {
    deny?.("errors:auth.unauthorized")
    socket.emit("game:errorMessage", "errors:auth.unauthorized")

    return
  }

  callback(game)
}

export const withPlayerGame = (
  gameId: string | undefined,
  socket: Socket,
  callback: GameCallback,
): void => {
  const game = resolveGame(gameId)

  if (!game) {
    socket.emit("game:errorMessage", "errors:game.notFound")

    return
  }

  if (!game.players.some((p) => p.clientId === getClientId(socket))) {
    socket.emit("game:errorMessage", "errors:auth.unauthorized")

    return
  }

  callback(game)
}

export { createInviteCode } from "./invite-code"

export const orderToPoint = (
  index: number,
  totalPlayers: number,
  maxPoints = MAX_POINTS,
): number => {
  if (totalPlayers <= 1) {
    return maxPoints
  }

  return Math.round(maxPoints - (index / (totalPlayers - 1)) * (maxPoints / 2))
}

export const timeToPoint = (startTime: number, question: Question): number => {
  const maxPoints = question.maxPoints ?? MAX_POINTS
  let points = maxPoints

  const actualTime = Date.now()
  const tempsPasseEnSecondes = (actualTime - startTime) / SECOND_MS

  points -= (maxPoints / question.time) * tempsPasseEnSecondes
  points = Math.max(0, points)

  return points
}
