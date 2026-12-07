import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import type {
  ClientToServerEvents,
  ExtensionCommandAck,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import {
  extensionStateEnvelopeSchema,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import { app, createSocketServer } from "@razzia/socket/app"
import { mintJoinTicket, mintToken } from "@razzia/socket/services/auth"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { io as connect, type Socket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, expect, it } from "vitest"

type NativeClient = Socket<ServerToClientEvents, ClientToServerEvents>
const server = createAdaptorServer({ fetch: app.fetch })
const io = createSocketServer(server)
let url = ""
const sockets: NativeClient[] = []
const games: Game[] = []

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(() => {
  for (const game of games.splice(0)) {
    Registry.getInstance().removeGame(game.gameId)
  }
  for (const socket of sockets.splice(0)) {
    socket.disconnect()
  }
})

afterAll(async () => {
  await io.close()
})

async function client(role: "manager" | "player") {
  const { token, clientId } = await mintToken(randomUUID(), role)
  const socket: NativeClient = connect(url, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
  })
  sockets.push(socket)
  const errors: string[] = []
  const states: ExtensionStateEnvelope[] = []
  socket.on(EVENTS.GAME.ERROR_MESSAGE, (message) => errors.push(message))
  socket.on(EVENTS.EXTENSIONS.STATE, (state: unknown) => {
    states.push(extensionStateEnvelopeSchema.parse(state))
  })
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve)
    socket.once("connect_error", reject)
    socket.connect()
  })

  return { socket, clientId, errors, states }
}

async function barrier(socket: NativeClient) {
  await socket.timeout(3000).emitWithAck("extensions:clock")
}

function latest(member: Awaited<ReturnType<typeof client>>) {
  const state = member.states.at(-1)

  if (!state) {
    throw new Error(
      "The real manager has not received an authoritative snapshot",
    )
  }

  return state
}

async function nextScreen(
  member: Awaited<ReturnType<typeof client>>,
  state: ExtensionStateEnvelope,
): Promise<ExtensionCommandAck> {
  return new Promise<ExtensionCommandAck>((resolve, reject) => {
    const deadline = setTimeout(() => {
      reject(
        new Error(
          "The authoritative host command did not acknowledge within 3 seconds",
        ),
      )
    }, 3000)
    member.socket.emit(
      EVENTS.EXTENSIONS.COMMAND,
      {
        v: 1,
        gameId: state.gameId,
        requestId: randomUUID(),
        action: "NEXT_SCREEN",
        payload: { phase: state.phase, epoch: state.epoch },
      },
      (ack) => {
        clearTimeout(deadline)
        resolve(ack)
      },
    )
  })
}

async function emptyLobby() {
  const manager = await client(SESSION_ROLES.MANAGER)
  const game = new Game(
    io,
    manager.clientId,
    Object.assign(createQuizz([createQuestion({ time: 60 })]), {
      id: randomUUID(),
    }),
  )
  Registry.getInstance().addGame(game)
  games.push(game)
  const connected = new Promise<void>((resolve) => {
    manager.socket.once(EVENTS.MANAGER.SUCCESS_RECONNECT, () => resolve())
  })
  manager.socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: game.gameId })
  await connected
  await barrier(manager.socket)
  // Use the same authoritative command path as the native Start button,
  // including the original platform opening and skip before the lobby.
  for (let count = 0; count < 2; count += 1) {
    const ack = await nextScreen(manager, latest(manager))
    expect(ack.success).toBe(true)
    await barrier(manager.socket)
  }
  expect(latest(manager).extras.presentationLaunch).toMatchObject({
    stage: "lobby",
  })
  expect(game.started).toBe(false)
  expect(game.players).toHaveLength(0)
  expect(manager.errors).toEqual([])

  return { game, manager }
}

it("the real empty-room host command keeps the lobby and explains the refusal, then permits a legitimate join", async () => {
  const { game, manager } = await emptyLobby()
  const unrelated = await client(SESSION_ROLES.MANAGER)
  const before = latest(manager)
  const ack = await nextScreen(manager, before)
  await barrier(manager.socket)
  await barrier(unrelated.socket)

  expect(ack).toEqual({
    success: false,
    error: "errors:game.noPlayersConnected",
  })
  expect(game.started).toBe(false)
  expect(game.players).toHaveLength(0)
  expect(latest(manager).phase).toBe(before.phase)
  expect(latest(manager).epoch).toBe(before.epoch)
  expect(manager.errors).toEqual(["errors:game.noPlayersConnected"])
  expect(unrelated.errors).toEqual([])

  const player = await client(SESSION_ROLES.PLAYER)
  const joined = new Promise<void>((resolve) => {
    player.socket.once(EVENTS.GAME.SUCCESS_JOIN, () => resolve())
  })
  player.socket.emit(EVENTS.PLAYER.LOGIN, {
    ticket: await mintJoinTicket(
      player.clientId,
      game.gameId,
      "Synthetic player",
    ),
  })
  await joined
  await barrier(manager.socket)
  const accepted = await nextScreen(manager, latest(manager))
  await barrier(manager.socket)

  expect(accepted.success).toBe(true)
  expect(game.started).toBe(true)
  expect(game.players).toHaveLength(1)
  expect(game.players[0]).toMatchObject({
    clientId: player.clientId,
    username: "Synthetic player",
    points: 0,
  })
  expect(manager.errors).toEqual(["errors:game.noPlayersConnected"])
  expect(player.errors).toEqual([])
})

it("a different manager cannot use the empty-room command to change state or generate feedback for the owner", async () => {
  const { game, manager } = await emptyLobby()
  const unrelated = await client(SESSION_ROLES.MANAGER)
  const before = latest(manager)
  // The canonical manager authorization gate emits an error before the command ACK handler.
  unrelated.socket.emit(EVENTS.EXTENSIONS.COMMAND, {
    v: 1,
    gameId: before.gameId,
    requestId: randomUUID(),
    action: "NEXT_SCREEN",
    payload: { phase: before.phase, epoch: before.epoch },
  })
  await barrier(manager.socket)
  await barrier(unrelated.socket)

  expect(unrelated.errors).toEqual(["errors:auth.unauthorized"])
  expect(game.started).toBe(false)
  expect(game.players).toHaveLength(0)
  expect(latest(manager).phase).toBe(before.phase)
  expect(latest(manager).epoch).toBe(before.epoch)
  expect(manager.errors).toEqual([])
  expect(unrelated.errors).not.toContain("errors:game.noPlayersConnected")
})
