import { EVENTS } from "@razzia/common/constants"
import type { Player, QuizzMode } from "@razzia/common/types/game"
import type {
  GamePresentationMode,
  Server,
  Socket,
} from "@razzia/common/types/game/socket"
import { usernameValidator } from "@razzia/common/validators/auth"
import { getClientId } from "@razzia/socket/utils/socket"

const usernameKey = (username: string) =>
  username
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .toLowerCase()

export interface PlayerManagerOptions {
  io: Server
  gameId: string
  gameMode: QuizzMode
  presentationMode?: GamePresentationMode
  getManagerId: () => string
  isStarted: () => boolean
}

export class PlayerManager {
  private readonly io: Server
  private readonly gameId: string
  private readonly gameMode: QuizzMode
  private readonly presentationMode: GamePresentationMode
  private readonly getManagerId: () => string
  private readonly isStarted: () => boolean
  private players: Player[] = []
  private countTask: ReturnType<typeof setImmediate> | null = null
  private canPublishQueuedCount: (() => boolean) | null = null

  constructor({
    io,
    gameId,
    gameMode,
    presentationMode = "legacy",
    getManagerId,
    isStarted,
  }: PlayerManagerOptions) {
    this.io = io
    this.gameId = gameId
    this.gameMode = gameMode
    this.presentationMode = presentationMode
    this.getManagerId = getManagerId
    this.isStarted = isStarted
  }

  join(socket: Socket, username: string): string | null {
    const clientId = getClientId(socket)

    if (this.findByClientId(clientId)) {
      return "errors:game.playerAlreadyConnected"
    }

    const result = usernameValidator.safeParse(username)

    if (result.error) {
      return result.error.issues[0].message
    }

    if (this.isUsernameTaken(result.data)) {
      return "errors:auth.usernameTaken"
    }
    return this.addPlayer(socket, result.data, clientId)
  }

  isUsernameTaken(username: string): boolean {
    const key = usernameKey(username)
    return this.players.some((p) => usernameKey(p.username) === key)
  }

  // Internal native admission only. The phone controller resolves and rechecks
  // the actual roster row; ordinary callers always use join/usernameValidator.
  joinResolvedRoster(socket: Socket, displayName: string): string | null {
    const clientId = getClientId(socket)

    if (this.findByClientId(clientId)) {
      return "errors:game.playerAlreadyConnected"
    }

    if (typeof displayName !== "string") {
      return "errors:invalidRequest"
    }

    const { length } = displayName.trim()

    if (length < 1) {
      return "errors:auth.usernameTooShort"
    }

    if (length > 40) {
      return "errors:auth.usernameTooLong"
    }

    return this.addPlayer(socket, displayName, clientId)
  }

  private addPlayer(socket: Socket, username: string, clientId: string): null {
    socket.join(this.gameId)

    const player: Player = {
      id: socket.id,
      clientId,
      connected: true,
      username,
      points: 0,
      streak: 0,
    }

    this.players.push(player)
    this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.NEW_PLAYER, player)
    this.broadcastCount()
    socket.emit(EVENTS.GAME.SUCCESS_JOIN, {
      gameId: this.gameId,
      username,
      gameMode: this.gameMode,
      presentationMode: this.presentationMode,
    })

    return null
  }

  kick(playerId: string): boolean {
    const player = this.findById(playerId)

    if (!player) {
      return false
    }

    this.players = this.players.filter((p) => p.id !== playerId)

    this.io.in(playerId).socketsLeave(this.gameId)
    this.io.to(player.id).emit(EVENTS.GAME.RESET, "errors:game.kickedByManager")
    this.io
      .to(this.getManagerId())
      .emit(EVENTS.MANAGER.PLAYER_KICKED, player.id)
    this.broadcastCount()

    return true
  }

  remove(socketId: string): Player | undefined {
    const player = this.findById(socketId)

    if (!player) {
      return undefined
    }

    this.players = this.players.filter((p) => p.id !== socketId)

    return player
  }

  setDisconnected(socketId: string): void {
    const player = this.findById(socketId)

    if (player) {
      player.connected = false
    }
  }

  updateSocketId(oldId: string, newId: string): void {
    const player = this.findById(oldId)

    if (player) {
      player.id = newId
    }
  }

  updateClientId(socketId: string, newClientId: string): void {
    const player = this.findById(socketId)

    if (player) {
      player.clientId = newClientId
    }
  }

  replace(players: Player[]): void {
    this.players = players
  }

  findById(socketId: string): Player | undefined {
    return this.players.find((p) => p.id === socketId)
  }

  findByClientId(clientId: string): Player | undefined {
    return this.players.find((p) => p.clientId === clientId)
  }

  getAll(): Player[] {
    return this.players
  }

  count(): number {
    return this.players.length
  }

  joinedCount(): number {
    if (this.isStarted()) {
      return this.players.length
    }

    return this.players.filter((p) => p.connected).length
  }

  queueCount(canPublish: () => boolean): void {
    this.canPublishQueuedCount = canPublish

    if (this.countTask) {
      return
    }

    this.countTask = setImmediate(() => this.flushQueuedCount())
    this.countTask.unref()
  }

  cancelQueuedCount(): void {
    if (this.countTask) {
      clearImmediate(this.countTask)
    }

    this.countTask = null
    this.canPublishQueuedCount = null
  }

  flushQueuedCount(): void {
    if (!this.countTask) {
      return
    }

    const canPublish = this.canPublishQueuedCount
    this.cancelQueuedCount()

    if (canPublish?.()) {
      this.broadcastCount()
    }
  }

  broadcastCount(): void {
    // Every immediate membership update supersedes a queued terminal snapshot.
    this.cancelQueuedCount()
    this.io.to(this.gameId).emit(EVENTS.GAME.TOTAL_PLAYERS, this.joinedCount())
  }
}
