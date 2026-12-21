import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import type { Player } from "@razzia/common/types/game"
import type {
  Server,
  ServerToClientEvents,
  ClientToServerEvents,
} from "@razzia/common/types/game/socket"
import {
  createDefaultQuizExtrasV2,
  type HostPresenceSnapshot,
} from "@razzia/extensions/core"
import {
  ExtensionGameSession,
  broadcastSessionSnapshot,
} from "@razzia/extensions/server"
import { app, createSocketServer } from "@razzia/socket/app"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { mintJoinTicket, mintToken } from "@razzia/socket/services/auth"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { io as connect, type Socket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

const server = createAdaptorServer({ fetch: app.fetch })
let io: Server | undefined = undefined
let url = ""
type NativeClient = Socket<ServerToClientEvents, ClientToServerEvents>
const clients: NativeClient[] = []
function activeServer() {
  if (!io) {
    throw new Error("The isolated Socket.IO fixture has not started")
  }

  return io
}
async function client(
  role: "manager" | "player" | "spectator" = SESSION_ROLES.PLAYER,
) {
  const { token, clientId } = await mintToken(randomUUID(), role)
  const socket: NativeClient = connect(url, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    autoConnect: false,
  })
  clients.push(socket)
  const states: Array<{ phase: string; extras: Record<string, unknown> }> = []
  socket.on(
    EVENTS.EXTENSIONS.STATE,
    (state: { phase: string; extras: Record<string, unknown> }) =>
      states.push(state),
  )
  await new Promise<void>((done, fail) => {
    socket.once("connect", done)
    socket.once("connect_error", fail)
    socket.connect()
  })

  return { socket, states, clientId, token }
}
async function barrier() {
  await Promise.all(
    clients
      .filter((socket) => socket.connected)
      .map(
        (socket) =>
          new Promise<void>((done, fail) => {
            socket
              .timeout(3000)
              .emit("extensions:clock", (error: Error | null) =>
                error ? fail(error) : done(),
              )
          }),
      ),
  )
}
const asPlayer = (member: Awaited<ReturnType<typeof client>>): Player => ({
  id: member.socket.id!,
  clientId: member.clientId,
  username: "Synthetic",
  points: 0,
  streak: 0,
  connected: true,
})
const session = () =>
  new ExtensionGameSession(
    randomUUID(),
    createDefaultQuizExtrasV2("synthetic-quiz", ["question-1"], "a".repeat(64)),
  )
beforeAll(async () => {
  io = createSocketServer(server)
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done)
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(() => {
  for (const game of liveGames.splice(0)) {
    Registry.getInstance().removeGame(game.gameId)
  }
  for (const socket of clients.splice(0)) {
    socket.disconnect()
  }
})
afterAll(async () => {
  await io?.close()
})

describe("TQL-11/13 exact audience delivery over real Socket.IO", () => {
  it("sends each audience socket once, preserving manager-only fields and excluding unrelated clients", async () => {
    const manager = await client("manager"),
      first = await client(),
      second = await client()
    const display = await client("spectator"),
      unrelated = await client()
    broadcastSessionSnapshot({
      session: session(),
      io: activeServer(),
      managerId: manager.socket.id!,
      players: [asPlayer(first), asPlayer(second)],
      spectatorIds: [display.socket.id!, first.socket.id!, display.socket.id!],
    })
    await barrier()
    expect(manager.states).toHaveLength(1)
    expect(manager.states[0].extras).toHaveProperty("hostLobbyPresentation")
    expect(manager.states[0].extras).toHaveProperty("hostAudioLibrary")
    for (const member of [first, second, display]) {
      expect(member.states).toHaveLength(1)
      expect(member.states[0].extras).not.toHaveProperty(
        "hostLobbyPresentation",
      )
      expect(member.states[0].extras).not.toHaveProperty("hostAudioLibrary")
    }
    expect(first.states[0]).toEqual(second.states[0])
    expect(first.states[0]).toEqual(display.states[0])
    expect(unrelated.states).toHaveLength(0)
  })
  it("never turns an empty recipient list into a server-wide audience broadcast", async () => {
    const manager = await client("manager"),
      unrelated = await client()
    broadcastSessionSnapshot({
      session: session(),
      io: activeServer(),
      managerId: manager.socket.id!,
      players: [],
      spectatorIds: [],
    })
    await barrier()
    expect(manager.states).toHaveLength(1)
    expect(manager.states[0].extras).toHaveProperty("hostAudioLibrary")
    expect(unrelated.states).toHaveLength(0)
  })
  it("delivers to the current connection after replacement without widening the audience", async () => {
    const old = await client(),
      unrelated = await client()
    const oldId = old.socket.id!
    old.socket.disconnect()
    const replacement: NativeClient = connect(url, {
      path: "/ws",
      auth: { token: old.token },
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
    })
    clients.push(replacement)
    const states: unknown[] = []
    replacement.on(EVENTS.EXTENSIONS.STATE, (state) => states.push(state))
    await new Promise<void>((done, fail) => {
      replacement.once("connect", done)
      replacement.once("connect_error", fail)
      replacement.connect()
    })
    expect(replacement.id).not.toBe(oldId)
    broadcastSessionSnapshot({
      session: session(),
      io: activeServer(),
      managerId: "",
      players: [{ ...asPlayer(old), id: replacement.id! }],
      spectatorIds: [],
    })
    await barrier()
    expect(states).toHaveLength(1)
    expect(old.states).toHaveLength(0)
    expect(unrelated.states).toHaveLength(0)
  })
})

const liveGames: Game[] = []
async function untilLive(predicate: () => boolean, label: string) {
  const deadline = Date.now() + 25_000

  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out: ${label}`)
    }

    await new Promise<void>((done) => {
      setTimeout(done, 20)
    })
  }
}
async function originalRoom() {
  const manager = await client("manager")
  const members = [await client(), await client(), await client()]
  const quiz = Object.assign(
    createQuizz([
      createQuestion({ time: 60, cooldown: 2 }),
      createQuestion({ time: 60, cooldown: 2 }),
    ]),
    { id: randomUUID() },
  )
  const game = new Game(activeServer(), manager.clientId, quiz)
  Registry.getInstance().addGame(game)
  liveGames.push(game)
  const presence: HostPresenceSnapshot[] = []
  const cardinality: number[] = []
  const answerCounts: number[] = []
  manager.socket.on(EVENTS.GAME.TOTAL_PLAYERS, (value) =>
    cardinality.push(value),
  )
  manager.socket.on(EVENTS.GAME.PLAYER_ANSWER, (value) =>
    answerCounts.push(value),
  )
  manager.socket.on(
    EVENTS.MANAGER.HOST_PRESENCE,
    (value: HostPresenceSnapshot) => presence.push(value),
  )
  const reconnected = new Promise<void>((done) => {
    manager.socket.once(EVENTS.MANAGER.SUCCESS_RECONNECT, () => done())
  })
  manager.socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: game.gameId })
  await reconnected
  for (const [index, member] of members.entries()) {
    const joined = new Promise<void>((done) => {
      member.socket.once(EVENTS.GAME.SUCCESS_JOIN, () => done())
    })
    member.socket.emit(EVENTS.PLAYER.LOGIN, {
      ticket: await mintJoinTicket(
        member.clientId,
        game.gameId,
        `Test ${index}`,
      ),
    })
    await joined
  }
  // Original host opening, skip, then start, in the native protocol order.
  for (let i = 0; i < 3; i += 1) {
    manager.socket.emit(EVENTS.MANAGER.START_GAME, { gameId: game.gameId })
  }
  await untilLive(
    () => game.roundManager.isCurrentlyAcceptingAnswers,
    "original voting window",
  )
  await barrier()

  return { game, manager, members, presence, cardinality, answerCounts }
}

describe("TQL-11 real observers for coalesced answer presence", () => {
  it("preserves ordered answer progress for host, native players and display without cross-room delivery", async () => {
    const { game, members, answerCounts } = await originalRoom()
    const display = await client("spectator")
    const displayJoined = new Promise<void>((done) => {
      display.socket.once(EVENTS.SPECTATOR.SUCCESS_JOIN, () => done())
    })
    display.socket.emit(EVENTS.SPECTATOR.JOIN, { gameId: game.gameId })
    await displayJoined

    const unrelated = await client()
    const otherGame = new Game(
      activeServer(),
      randomUUID(),
      Object.assign(createQuizz([createQuestion()]), { id: randomUUID() }),
    )
    Registry.getInstance().addGame(otherGame)
    liveGames.push(otherGame)
    const unrelatedJoined = new Promise<void>((done) => {
      unrelated.socket.once(EVENTS.GAME.SUCCESS_JOIN, () => done())
    })
    unrelated.socket.emit(EVENTS.PLAYER.LOGIN, {
      ticket: await mintJoinTicket(
        unrelated.clientId,
        otherGame.gameId,
        "Other room",
      ),
    })
    await unrelatedJoined
    await barrier()

    const playerCounts = members.map((): number[] => [])
    const displayCounts: number[] = []
    const unrelatedCounts: number[] = []
    members.forEach((member, index) => {
      member.socket.on(EVENTS.GAME.PLAYER_ANSWER, (count) =>
        playerCounts[index].push(count),
      )
    })
    display.socket.on(EVENTS.GAME.PLAYER_ANSWER, (count) =>
      displayCounts.push(count),
    )
    unrelated.socket.on(EVENTS.GAME.PLAYER_ANSWER, (count) =>
      unrelatedCounts.push(count),
    )

    const submit = (member: (typeof members)[number]) =>
      member.socket.timeout(3000).emitWithAck(EVENTS.PLAYER.SELECTED_ANSWER, {
        gameId: game.gameId,
        data: { answerKeys: [0] },
      })
    expect(await submit(members[0])).toEqual({ accepted: true })
    await barrier()
    expect.soft(answerCounts).toEqual([1])
    expect.soft(displayCounts).toEqual([1])
    // The existing socket.to(room) contract excludes the submitting socket
    // from its own progress event; its accepted ACK and WAIT status are direct.
    expect.soft(playerCounts).toEqual([[], [1], [1]])
    expect.soft(unrelatedCounts).toEqual([])

    expect(await submit(members[1])).toEqual({ accepted: true })
    await barrier()
    expect.soft(answerCounts).toEqual([1, 2])
    expect.soft(displayCounts).toEqual([1, 2])
    // Both answering sockets still receive progress submitted by their peers.
    expect.soft(playerCounts).toEqual([[2], [1], [1, 2]])
    expect.soft(unrelatedCounts).toEqual([])
    expect(
      game
        .getHostPresenceSnapshot()
        .players.filter((player) => player.answeredCurrentQuestion),
    ).toHaveLength(2)

    expect(await submit(members[0])).toEqual({
      accepted: false,
      reason: "duplicate_answer",
    })
    await barrier()
    expect.soft(answerCounts).toEqual([1, 2])
    expect.soft(displayCounts).toEqual([1, 2])
    expect.soft(playerCounts).toEqual([[2], [1], [1, 2]])
    expect.soft(unrelatedCounts).toEqual([])
  }, 40_000)

  it("publishes membership counts only on membership changes while answer ACKs and progress stay immediate", async () => {
    const { game, manager, members, cardinality, answerCounts } =
      await originalRoom()
    expect(cardinality.at(-1)).toBe(3)
    const before = cardinality.length
    for (const member of members.slice(0, 2)) {
      const result: unknown = await member.socket
        .timeout(3000)
        .emitWithAck(EVENTS.PLAYER.SELECTED_ANSWER, {
          gameId: game.gameId,
          data: { answerKeys: [0] },
        })
      expect(result).toEqual(expect.objectContaining({ accepted: true }))
    }
    await barrier()
    expect(answerCounts).toEqual([1, 2])
    expect(cardinality).toHaveLength(before)
    manager.socket.emit(EVENTS.MANAGER.KICK_PLAYER, {
      gameId: game.gameId,
      playerId: members[2].socket.id!,
    })
    await untilLive(
      () => cardinality.at(-1) === 2,
      "membership count after actual kick",
    )
    expect(cardinality).toHaveLength(before + 1)
  }, 40_000)

  it("delivers the latest answer state once and never replays an earlier phase after completion", async () => {
    const { game, manager, members, presence } = await originalRoom()
    const before = presence.length
    for (const member of members.slice(0, 2)) {
      expect(
        game.selectAnswer(
          activeServer().sockets.sockets.get(member.socket.id!)!,
          [0],
        ).accepted,
      ).toBe(true)
    }
    expect(
      game
        .getHostPresenceSnapshot()
        .players.filter((p) => p.answeredCurrentQuestion),
    ).toHaveLength(2)
    await barrier()
    expect(presence.length - before).toBe(1)
    expect(
      presence.at(-1)!.players.filter((p) => p.answeredCurrentQuestion),
    ).toHaveLength(2)
    expect(
      game.selectAnswer(
        activeServer().sockets.sockets.get(members[2].socket.id!)!,
        [0],
      ).accepted,
    ).toBe(true)
    game.advance()
    await untilLive(
      () => manager.states.some((state) => state.phase === "responses"),
      "first result phase",
    )
    await barrier()
    const firstResponse = manager.states.findIndex(
      (state) => state.phase === "responses",
    )
    expect(
      manager.states
        .slice(firstResponse)
        .some((state) => state.phase === "question"),
    ).toBe(false)
    for (
      let step = 0;
      step < 8 && game.roundManager.currentQuestionIndex === 0;
      step += 1
    ) {
      game.advance()
      await new Promise<void>((done) => {
        setTimeout(done, 40)
      })
    }
    await untilLive(
      () =>
        game.roundManager.currentQuestionIndex === 1 &&
        game.roundManager.isCurrentlyAcceptingAnswers,
      "second voting window",
    )
    for (const member of members) {
      expect(
        game.selectAnswer(
          activeServer().sockets.sockets.get(member.socket.id!)!,
          [0],
        ).accepted,
      ).toBe(true)
    }
    game.advance()
    await untilLive(
      () => !game.roundManager.isCurrentlyAcceptingAnswers,
      "second voting closed",
    )
    for (
      let step = 0;
      step < 12 && !manager.states.some((state) => state.phase === "finished");
      step += 1
    ) {
      game.advance()
      await new Promise<void>((done) => {
        setTimeout(done, 100)
      })
    }
    await untilLive(
      () => manager.states.some((state) => state.phase === "finished"),
      "original finish",
    )
    await barrier()
    const firstFinished = manager.states.findIndex(
      (state) => state.phase === "finished",
    )
    expect(
      manager.states
        .slice(firstFinished)
        .every((state) => state.phase === "finished"),
    ).toBe(true)
  }, 40_000)

  it("cancels an outstanding answer presence notification when the real room is disposed", async () => {
    const { game, manager, members, presence } = await originalRoom()
    const presenceBefore = presence.length,
      stateBefore = manager.states.length
    expect(
      game.selectAnswer(
        activeServer().sockets.sockets.get(members[0].socket.id!)!,
        [0],
      ).accepted,
    ).toBe(true)
    game.dispose()
    await barrier()
    expect(presence).toHaveLength(presenceBefore)
    expect(manager.states).toHaveLength(stateBefore)
  }, 40_000)
})
