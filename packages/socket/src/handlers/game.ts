import { registerGameExtensionHandlers } from "./game-extensions"
import { EVENTS } from "@razzia/common/constants"
import type { SocketContext } from "@razzia/socket/handlers/types"
import { verifyJoinTicket } from "@razzia/socket/services/auth"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { withManagerGame, withPlayerGame } from "@razzia/socket/utils/game"
import { getClientId } from "@razzia/socket/utils/socket"
import { canSocketHostGame } from "@razzia/socket/services/managed-client-authorization"

export const gameSocketHandlers = ({ io, socket }: SocketContext) => {
  const registry = Registry.getInstance()
  const clientId = getClientId(socket)
  registerGameExtensionHandlers(socket, registry)

  const closeLobby = (game: Game) => {
    game.abortCooldown()
    io.to(game.gameId).emit(
      EVENTS.GAME.RESET,
      "errors:game.managerDisconnected",
    )
    registry.removeGame(game.gameId)
  }

  const handleManagerLeave = (game: Game) => {
    void socket.leave(game.gameId)
    if (!game.setManagerDisconnected(socket.id)) {
      return
    }
    registry.markGameAsEmpty(game)

    if (!game.started) {
      closeLobby(game)
    }
  }

  const handleManagerDisconnect = (game: Game) => {
    if (!game.setManagerDisconnected(socket.id)) {
      return
    }
    registry.markGameAsEmpty(game)

    if (!game.started) {
      game.waitForManager(() => closeLobby(game))
    }
  }

  const handlePlayerLeave = (game: Game) => {
    if (!game.started) {
      const player = game.removePlayer(socket.id)

      if (player) {
        console.log(`Player ${player.username} left game ${game.gameId}`)
      }

      return
    }

    game.setPlayerDisconnected(socket.id)
  }

  socket.on(EVENTS.PLAYER.RECONNECT, ({ gameId }) => {
    const game = registry.getPlayerGame(gameId, clientId)

    if (game) {
      game.reconnect(socket)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")
  })

  socket.on(EVENTS.MANAGER.RECONNECT, ({ gameId }) => {
    const game = registry.getManagerGame(gameId, clientId)

    if (game && canSocketHostGame(socket, game)) {
      game.reconnect(socket)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.expired")
  })

  socket.on(EVENTS.PLAYER.LOGIN, ({ ticket }) => {
    verifyJoinTicket(ticket)
      .then((claims) => {
        if (claims.sub !== clientId) {
          socket.emit(EVENTS.GAME.RESET, "errors:auth.unauthorized")

          return
        }

        const game = registry.getGameById(claims.gameId)

        if (!game) {
          socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

          return
        }

        const error = game.join(socket, claims.username, {
          rosterPlayerId: claims.rosterPlayerId,
          phoneE164: claims.phoneE164,
          source: claims.source,
        })

        if (error) {
          socket.emit(EVENTS.GAME.RESET, error)
        }
      })
      .catch(() => {
        socket.emit(EVENTS.GAME.RESET, "errors:auth.joinTicketInvalid")
      })
  })

  socket.on(EVENTS.MANAGER.KICK_PLAYER, ({ gameId, playerId }) =>
    withManagerGame(gameId, socket, (game) => game.kickPlayer(playerId)),
  )

  socket.on(EVENTS.MANAGER.SET_LOCK, ({ gameId, locked }) =>
    withManagerGame(gameId, socket, (game) => game.setLocked(locked)),
  )

  socket.on(EVENTS.MANAGER.START_GAME, ({ gameId, hostControlRevision }) =>
    withManagerGame(gameId, socket, (game) => {
      if (
        !game.runHostProgress(hostControlRevision, () => game.start(socket))
      ) {
        socket.emit(
          EVENTS.GAME.ERROR_MESSAGE,
          "errors:extensions.staleHostControl",
        )
      }
    }),
  )

  socket.on(EVENTS.PLAYER.SELECTED_ANSWER, ({ gameId, data }, ack) => {
    let result: { accepted: boolean; reason?: string } = {
      accepted: false,
      reason: "unauthorized",
    }
    withPlayerGame(gameId, socket, (game) => {
      result = game.selectAnswer(socket, data.answerKeys, data)
    })
    ack?.(result)
  })

  socket.on(EVENTS.MANAGER.ADVANCE, ({ gameId, hostControlRevision }) =>
    withManagerGame(gameId, socket, (game) => {
      if (!game.runHostProgress(hostControlRevision, () => game.advance())) {
        socket.emit(
          EVENTS.GAME.ERROR_MESSAGE,
          "errors:extensions.staleHostControl",
        )
      }
    }),
  )

  socket.on(EVENTS.MANAGER.LEAVE, ({ gameId }) => {
    const game = registry.getManagerGame(gameId, clientId)

    if (
      game &&
      game.hasManagerSocket(socket.id) &&
      canSocketHostGame(socket, game)
    ) {
      console.log(`Manager left game ${game.inviteCode}`)
      handleManagerLeave(game)
    }
  })

  socket.on(EVENTS.PLAYER.LEAVE, ({ gameId }) => {
    const game = registry.getPlayerGame(gameId, clientId)

    if (game) {
      handlePlayerLeave(game)
    }
  })

  socket.on("disconnect", (reason) => {
    console.log(`A user disconnected : ${socket.id}`)

    const managerGame = registry.getGameByManagerSocketId(socket.id)

    if (managerGame) {
      console.log(`Manager disconnected from game ${managerGame.inviteCode}`)
      handleManagerDisconnect(managerGame)

      return
    }

    const playerGame = registry.getGameByPlayerSocketId(socket.id)

    if (playerGame) {
      playerGame.setPlayerDisconnected(
        socket.id,
        reason === "ping timeout",
        "native-disconnect",
      )

      return
    }

    const spectatorGame = registry.getGameBySpectatorSocketId(socket.id)

    if (spectatorGame) {
      spectatorGame.leaveSpectator(socket)
    }
  })
}
