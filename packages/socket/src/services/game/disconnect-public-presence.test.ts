import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, QUIZZ_MODES, SESSION_ROLES } from "@razzia/common/constants"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { STATUS } from "@razzia/common/types/game/status"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import { ExtensionGameSession } from "@razzia/extensions/server"
import { app, createSocketServer } from "@razzia/socket/app"
import { mintJoinTicket, mintToken } from "@razzia/socket/services/auth"
import { stopActivity } from "@razzia/socket/services/activity-runtime"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { io as connect, type Socket as ClientSocket } from "socket.io-client"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

interface Member {
  socket: ClientSocket
  clientId: string
  token: string
  states: ExtensionStateEnvelope[]
  statuses: string[]
}

interface Emitted {
  event: string
  value: unknown
  recipients: string[]
}

interface Fact {
  eventId: string
  roomId: string
  name: string
  metadata: { participantCount: number; transport: string }
}

const server = createAdaptorServer({ fetch: app.fetch })
const registry = Registry.getInstance()
const members: Member[] = []
const games: Game[] = []
const emitted: Emitted[] = []
const projections: Array<{
  gameId: string
  role: "manager" | "player"
  snapshot: ExtensionStateEnvelope
}> = []
const sessions = new Map<string, ExtensionGameSession>()
let io: Server | undefined = undefined
let origin = ""
let restoreObservers: (() => void) | undefined = undefined

function activeServer() {
  if (!io) {
    throw new Error("The owned native server has not started")
  }

  return io
}

function native(participant: Member): Socket {
  const socket = activeServer().sockets.sockets.get(participant.socket.id ?? "")

  if (!socket) {
    throw new Error("The expected real native socket is not connected")
  }

  return socket
}

async function until(predicate: () => boolean, label: string) {
  const deadline = Date.now() + 25_000

  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error(`Missing original native state: ${label}`)
    }

    await new Promise<void>((done) => {
      setTimeout(done, 20)
    })
  }
}

async function member(
  role: "manager" | "player" | "spectator" = SESSION_ROLES.PLAYER,
  identity?: Pick<Member, "clientId" | "token">,
): Promise<Member> {
  const auth = identity ?? (await mintToken(randomUUID(), role))
  const socket = connect(origin, {
    path: "/ws",
    auth: { token: auth.token },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    autoConnect: false,
  })
  const value: Member = { ...auth, socket, states: [], statuses: [] }
  members.push(value)
  socket.on(EVENTS.EXTENSIONS.STATE, (state: ExtensionStateEnvelope) => {
    value.states.push(state)
  })
  socket.on(EVENTS.GAME.STATUS, (status: { name: string }) => {
    value.statuses.push(status.name)
  })
  await new Promise<void>((done, fail) => {
    socket.once("connect", done)
    socket.once("connect_error", fail)
    socket.connect()
  })

  return value
}

async function settle() {
  // A real check-phase boundary, followed by real per-connection transport ACKs.
  // No fake timers or altered Game clocks are used.
  await new Promise<void>((done) => {
    setImmediate(done)
  })
  await Promise.all(
    members
      .filter(
        ({ socket }) =>
          socket.connected &&
          activeServer().sockets.sockets.has(socket.id ?? ""),
      )
      .map(
        ({ socket }) =>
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

function clearObservations() {
  emitted.length = 0
  projections.length = 0

  for (const value of members) {
    value.states.length = 0
    value.statuses.length = 0
  }
}

function publicFrames(game: Game) {
  return emitted.filter(({ event, value }) => {
    if (event !== EVENTS.EXTENSIONS.STATE) {
      return false
    }

    const state = value as ExtensionStateEnvelope

    return (
      state.gameId === game.gameId &&
      !Object.hasOwn(state.extras, "hostLobbyPresentation")
    )
  })
}

function disconnectFacts(game: Game): Fact[] {
  const config = process.env.CONFIG_PATH

  if (!config) {
    throw new Error("The original socket test setup did not own a config")
  }

  const db = new DatabaseSync(join(config, "tadazz-activity.sqlite"), {
    readOnly: true,
  })

  try {
    return db
      .prepare(
        `SELECT payload FROM activity_events
         WHERE name='player.disconnected' AND json_extract(payload,'$.roomId')=?
         UNION ALL
         SELECT payload FROM activity_outbox
         WHERE name='player.disconnected' AND json_extract(payload,'$.roomId')=?`,
      )
      .all(game.gameId, game.gameId)
      .map((row) => JSON.parse(String(row.payload)) as Fact)
  } finally {
    db.close()
  }
}

async function room(mode: "quiz" | "survey" = QUIZZ_MODES.QUIZ) {
  const manager = await member(SESSION_ROLES.MANAGER)
  const players = [await member(), await member(), await member()]
  const display = await member(SESSION_ROLES.SPECTATOR)
  const quiz = Object.assign(
    createQuizz(
      [
        createQuestion({
          time: 60,
          cooldown: 2,
          solutions: mode === QUIZZ_MODES.SURVEY ? undefined : [0],
        }),
      ],
      mode,
    ),
    { id: randomUUID() },
  )
  const game = new Game(activeServer(), manager.clientId, quiz)
  registry.addGame(game)
  games.push(game)
  game.updateSettings({
    endOnAllAnswered: false,
    autoAdvance: { ...game.settings.autoAdvance, enable: false },
  })
  manager.socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: game.gameId })
  await until(() => game.manager.id === manager.socket.id, "host reconnect")

  for (const [index, player] of players.entries()) {
    player.socket.emit(EVENTS.PLAYER.LOGIN, {
      ticket: await mintJoinTicket(
        player.clientId,
        game.gameId,
        `Synthetic participant ${index + 1}`,
      ),
    })
    await until(
      () => game.players.some((p) => p.id === player.socket.id),
      "genuine player login",
    )
  }

  display.socket.emit(EVENTS.SPECTATOR.JOIN, { gameId: game.gameId })
  await until(() => game.getSpectatorCount() === 1, "spectator join")
  await settle()

  return { game, manager, players, display }
}

type Room = Awaited<ReturnType<typeof room>>

async function voting(value: Room) {
  for (let i = 0; i < 3; i += 1) {
    value.manager.socket.emit(EVENTS.MANAGER.START_GAME, {
      gameId: value.game.gameId,
    })
  }

  await until(
    () => value.game.roundManager.isCurrentlyAcceptingAnswers,
    "original voting window",
  )
  await settle()
}

async function responses(value: Room) {
  await voting(value)

  for (const player of value.players) {
    expect(
      await player.socket
        .timeout(3000)
        .emitWithAck(EVENTS.PLAYER.SELECTED_ANSWER, {
          gameId: value.game.gameId,
          data: { answerKeys: [0] },
        }),
    ).toEqual({ accepted: true })
  }

  value.manager.socket.emit(EVENTS.MANAGER.ADVANCE, {
    gameId: value.game.gameId,
  })
  await until(
    () => value.manager.states.at(-1)?.phase === "responses",
    "actual result phase",
  )
  await settle()
}

async function finished(mode: "quiz" | "survey" = QUIZZ_MODES.QUIZ) {
  const value = await room(mode)
  await responses(value)

  for (let i = 0; i < 12 && value.game.started; i += 1) {
    value.manager.socket.emit(EVENTS.MANAGER.ADVANCE, {
      gameId: value.game.gameId,
    })
    await new Promise<void>((done) => {
      setTimeout(done, 100)
    })
  }

  const status = mode === QUIZZ_MODES.QUIZ ? STATUS.FINISHED : STATUS.SUMMARY
  await until(
    () =>
      !value.game.started &&
      value.manager.statuses.includes(status) &&
      value.manager.states.at(-1)?.phase === "finished",
    "original completed game",
  )
  await settle()
  clearObservations()

  return value
}

beforeAll(async () => {
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "false")
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "false")
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACTIVITY_ENVIRONMENT", "test")
  io = createSocketServer(server)
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done)
  })
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  console.info(
    "TQL_FINISHED_NATIVE_BOUNDARY",
    JSON.stringify({
      stage: "listening",
      loopbackOrigin: origin,
      httpListening: server.listening,
    }),
  )
})

beforeEach(() => {
  clearObservations()
  sessions.clear()
  const originalProjection = Object.getOwnPropertyDescriptor(
    ExtensionGameSession.prototype,
    "getStateSnapshot",
  )?.value as ExtensionGameSession["getStateSnapshot"] | undefined

  if (typeof originalProjection !== "function") {
    throw new Error("Expected original native snapshot projection")
  }

  const projection = vi
    .spyOn(ExtensionGameSession.prototype, "getStateSnapshot")
    .mockImplementation(function observeProjection(
      this: ExtensionGameSession,
      role,
      players,
    ) {
      const snapshot = originalProjection.call(this, role, players)
      sessions.set(this.gameId, this)
      projections.push({
        gameId: this.gameId,
        role,
        snapshot: structuredClone(snapshot),
      })

      return snapshot
    })
  const { adapter } = activeServer().sockets
  const originalBroadcast = adapter.broadcast.bind(adapter)
  const broadcast = vi
    .spyOn(adapter, "broadcast")
    .mockImplementation((packet: { data?: unknown }, options) => {
      const data: unknown = packet.data

      if (Array.isArray(data)) {
        const value: unknown = data[1]
        emitted.push({
          event: String(data[0]),
          value: structuredClone(value),
          recipients: [...options.rooms],
        })
      }

      originalBroadcast(packet, options)
    })
  restoreObservers = () => {
    projection.mockRestore()
    broadcast.mockRestore()
  }
})

afterEach(async () => {
  restoreObservers?.()

  for (const game of games.splice(0)) {
    if (!registry.removeGame(game.gameId)) {
      // Registry-cleanup guard cases deliberately removed registration first.
      // Dispose the owned fixture only after their no-new-fact assertions.
      game.dispose()
    }
  }

  for (const value of members.splice(0)) {
    value.socket.disconnect()
  }

  await new Promise<void>((done) => {
    setImmediate(done)
  })
  stopActivity()
})

afterAll(async () => {
  registry.cleanup()
  const closed: { callbackObserved: boolean; error?: Error } = {
    callbackObserved: false,
  }

  try {
    await io?.close((error?: Error) => {
      closed.callbackObserved = true
      closed.error = error
    })
  } finally {
    stopActivity()
    vi.unstubAllEnvs()
  }

  console.info(
    "TQL_FINISHED_NATIVE_BOUNDARY",
    JSON.stringify({
      stage: "closed",
      loopbackOrigin: origin,
      closeCallbackObserved: closed.callbackObserved,
      httpListening: server.listening,
      closeError: closed.error?.message ?? null,
    }),
  )
  expect(closed.callbackObserved).toBe(true)
  expect(closed.error).toBeUndefined()
  expect(server.listening).toBe(false)
})

describe("FINISHED native public presence over real Socket.IO", () => {
  it("projects one final public frame while every count, private update and durable fact remains", async () => {
    const value = await finished()
    const unrelated = await room()
    await settle()
    clearObservations()
    const first = native(value.players[0])
    const second = native(value.players[1])
    expect(disconnectFacts(value.game)).toHaveLength(0)
    first.disconnect(true)
    const firstFacts = disconnectFacts(value.game)
    console.info(
      "TQL_FINISHED_PRESENCE_OBSERVATION",
      JSON.stringify({
        control: "first-genuine-fact",
        observed: firstFacts.length,
        expected: 1,
      }),
    )
    expect(firstFacts).toHaveLength(1)
    expect(firstFacts[0]?.metadata).toMatchObject({
      participantCount: 2,
      transport: "web",
    })
    second.disconnect(true)
    const factsBeforeFlush = disconnectFacts(value.game)
    expect(factsBeforeFlush).toHaveLength(2)
    expect(
      factsBeforeFlush.find((fact) => fact.eventId === firstFacts[0]?.eventId),
    ).toEqual(firstFacts[0])
    expect(
      factsBeforeFlush.find((fact) => fact.eventId !== firstFacts[0]?.eventId)
        ?.metadata,
    ).toMatchObject({
      participantCount: 1,
      transport: "web",
    })
    const publicBeforeFlush = publicFrames(value.game).length
    const immediate = emitted.filter(
      (packet) =>
        packet.recipients.includes(value.game.gameId) ||
        packet.recipients.includes(value.manager.socket.id ?? ""),
    )
    expect(
      immediate
        .filter((packet) => packet.event === EVENTS.GAME.TOTAL_PLAYERS)
        .map((packet) => packet.value),
    ).toEqual([2, 1])
    expect(
      immediate.filter(
        (packet) => packet.event === EVENTS.MANAGER.PLAYER_UPDATED,
      ),
    ).toHaveLength(2)
    expect(
      immediate.filter(
        (packet) => packet.event === EVENTS.MANAGER.HOST_PRESENCE,
      ),
    ).toHaveLength(2)
    expect(
      projections
        .filter((projection) => projection.gameId === value.game.gameId)
        .map((projection) => projection.role),
    ).toEqual(["manager", "manager"])
    await settle()
    // Public projection now follows the existing coalesced publication boundary.
    // Every original wire, private-update and durable-fact assertion stays intact.
    expect(
      projections
        .filter((projection) => projection.gameId === value.game.gameId)
        .map((projection) => projection.role),
    ).toEqual(["manager", "manager", "player"])
    // Original source produces two distinct frames here; this is the preimage oracle.
    console.info(
      "TQL_FINISHED_PRESENCE_OBSERVATION",
      JSON.stringify({
        control: "coalesced-frame",
        observed: publicFrames(value.game).length,
        expected: 1,
      }),
    )
    expect(publicFrames(value.game)).toHaveLength(1)
    expect(publicBeforeFlush).toBe(0)
    expect(value.manager.states).toHaveLength(2)
    expect(
      value.manager.states.every((state) =>
        Object.hasOwn(state.extras, "hostLobbyPresentation"),
      ),
    ).toBe(true)

    for (const observer of [value.players[2], value.display]) {
      expect(observer.states).toHaveLength(1)
      expect(observer.states[0]?.phase).toBe("finished")
      expect(observer.states[0]?.extras.participation).toMatchObject({
        connected: 1,
      })
      expect(observer.states[0]?.seq).toBe(value.manager.states.at(-1)?.seq)
      expect(observer.states[0]?.extras).not.toHaveProperty(
        "hostLobbyPresentation",
      )
      expect(observer.states[0]?.extras).not.toHaveProperty("hostAudioLibrary")
    }

    expect(value.players[2].states).toEqual(value.display.states)
    expect(unrelated.manager.states).toHaveLength(0)
    expect(
      unrelated.players.every((player) => player.states.length === 0),
    ).toBe(true)
    expect(disconnectFacts(value.game)).toEqual(factsBeforeFlush)
  }, 40_000)

  it.each(["lobby", "question", "responses"] as const)(
    "keeps each %s disconnect public frame immediate",
    async (phase) => {
      const value = await room()

      if (phase === "question") {
        await voting(value)
      } else if (phase === "responses") {
        await responses(value)
      }

      clearObservations()
      native(value.players[0]).disconnect(true)
      native(value.players[1]).disconnect(true)
      console.info(
        "TQL_FINISHED_PRESENCE_OBSERVATION",
        JSON.stringify({
          control: "active-immediate",
          phase,
          observed: publicFrames(value.game).length,
          expected: 2,
        }),
      )
      expect(publicFrames(value.game)).toHaveLength(2)
      expect(
        publicFrames(value.game).map(
          (packet) => (packet.value as ExtensionStateEnvelope).phase,
        ),
      ).toEqual([phase, phase])
      await settle()
      expect(publicFrames(value.game)).toHaveLength(2)
    },
    40_000,
  )

  it("keeps direct finished calls and native survey SUMMARY disconnects synchronous", async () => {
    const scored = await finished()
    scored.game.setPlayerDisconnected(native(scored.players[0]).id)
    scored.game.setPlayerDisconnected(native(scored.players[1]).id)
    expect(publicFrames(scored.game)).toHaveLength(2)
    const survey = await finished(QUIZZ_MODES.SURVEY)
    native(survey.players[0]).disconnect(true)
    native(survey.players[1]).disconnect(true)
    expect(publicFrames(survey.game)).toHaveLength(2)
    await settle()
    expect(publicFrames(survey.game)).toHaveLength(2)
  }, 40_000)

  it("projects only the final same-turn public presence when no manager is connected", async () => {
    const value = await finished()
    native(value.manager).disconnect(true)
    await settle()
    clearObservations()
    native(value.players[0]).disconnect(true)
    native(value.players[1]).disconnect(true)
    const factsBeforeFlush = disconnectFacts(value.game)
    expect(factsBeforeFlush).toHaveLength(2)
    expect(
      factsBeforeFlush
        .map((fact) => fact.metadata.participantCount)
        .sort((left, right) => right - left),
    ).toEqual([2, 1])
    expect(
      emitted
        .filter((packet) => packet.event === EVENTS.GAME.TOTAL_PLAYERS)
        .map((packet) => packet.value),
    ).toEqual([2, 1])
    expect(projections).toHaveLength(0)
    expect(publicFrames(value.game)).toHaveLength(0)
    await settle()
    expect(projections.map((projection) => projection.role)).toEqual(["player"])
    expect(publicFrames(value.game)).toHaveLength(1)
    expect(value.display.states).toHaveLength(1)
    expect(value.display.states[0]?.extras.participation).toMatchObject({
      connected: 1,
    })
    expect(value.players[2].states).toEqual(value.display.states)
    expect(value.display.states[0]?.extras).not.toHaveProperty(
      "hostLobbyPresentation",
    )
    expect(value.display.states[0]?.extras).not.toHaveProperty(
      "hostAudioLibrary",
    )
    expect(disconnectFacts(value.game)).toEqual(factsBeforeFlush)
  }, 40_000)

  it("retains the real paused closing clock when a resume command flushes pending presence", async () => {
    const value = await finished()
    expect(
      value.game.handleExtensionCommand({
        v: 1,
        gameId: value.game.gameId,
        requestId: randomUUID(),
        action: "PAUSE_GAME",
      }),
    ).toMatchObject({ success: true })
    await settle()
    const paused = value.display.states.at(-1)
    expect(paused?.phase).toBe("finished")
    expect(paused?.extras.presentationLaunch).toMatchObject({
      stage: "closing",
    })
    expect(paused?.pause).toMatchObject({ paused: true, deadline: null })
    expect(paused?.pause?.remainingMs).toBeGreaterThan(0)
    clearObservations()
    native(value.players[0]).disconnect(true)
    native(value.players[1]).disconnect(true)
    expect(publicFrames(value.game)).toHaveLength(0)
    expect(projections.map((projection) => projection.role)).toEqual([
      "manager",
      "manager",
    ])
    expect(
      value.game.handleExtensionCommand({
        v: 1,
        gameId: value.game.gameId,
        requestId: randomUUID(),
        action: "RESUME_GAME",
      }),
    ).toMatchObject({ success: true })
    await settle()
    const [flushed] = value.display.states
    expect(flushed.pause).toEqual(paused?.pause)
    expect(flushed.extras.presentationLaunch).toEqual(
      paused?.extras.presentationLaunch,
    )
    expect(flushed.extras.participation).toMatchObject({ connected: 1 })
    const firstResumed = value.display.states.findIndex(
      (state) => state.pause?.paused === false,
    )
    expect(firstResumed).toBeGreaterThan(0)
    expect(
      value.display.states
        .slice(firstResumed)
        .every((state) => state.pause?.paused === false),
    ).toBe(true)
    const delivered = value.display.states.length
    await settle()
    expect(value.display.states).toHaveLength(delivered)
    expect(disconnectFacts(value.game)).toHaveLength(2)
  }, 40_000)

  it("delivers separate-turn latest presence with no manager, retaining every genuine disconnect", async () => {
    const value = await finished()
    native(value.manager).disconnect(true)
    await settle()
    clearObservations()
    native(value.players[0]).disconnect(true)
    await settle()
    expect(value.display.states).toHaveLength(1)
    expect(value.display.states[0]?.extras.participation).toMatchObject({
      connected: 2,
    })
    native(value.players[1]).disconnect(true)
    await settle()
    expect(value.display.states).toHaveLength(2)
    expect(value.display.states[1]?.extras.participation).toMatchObject({
      connected: 1,
    })
    expect(disconnectFacts(value.game)).toHaveLength(2)
    expect(
      projections
        .filter((projection) => projection.gameId === value.game.gameId)
        .map((projection) => projection.role),
    ).toEqual(["player", "player"])
  }, 40_000)

  it("flushes before real manager replacement and spectator bootstrap without overwriting private state", async () => {
    const value = await finished()
    const replacement = await member(SESSION_ROLES.MANAGER, value.manager)
    const display = await member(SESSION_ROLES.SPECTATOR)
    const returningPlayer = await member(SESSION_ROLES.PLAYER, value.players[0])
    clearObservations()
    native(value.players[0]).disconnect(true)
    value.game.reconnect(native(replacement))
    native(value.players[1]).disconnect(true)
    value.game.joinSpectator(native(display))
    value.game.reconnect(native(returningPlayer))
    await settle()
    expect(value.game.manager.id).toBe(replacement.socket.id)
    expect(value.manager.socket.connected).toBe(false)
    expect(replacement.states.length).toBeGreaterThan(0)
    expect(
      replacement.states.every((state) =>
        Object.hasOwn(state.extras, "hostLobbyPresentation"),
      ),
    ).toBe(true)
    expect(replacement.states.at(-1)?.extras.participation).toMatchObject({
      connected: 2,
    })
    expect(display.states.at(-1)?.extras.participation).toMatchObject({
      connected: 2,
    })
    expect(returningPlayer.states.at(-1)?.extras.participation).toMatchObject({
      connected: 2,
    })

    for (const observer of [
      replacement,
      display,
      returningPlayer,
      value.display,
    ]) {
      const sequences = observer.states.map((state) => state.seq)
      expect(sequences).toEqual(
        [...sequences].sort((left, right) => left - right),
      )
    }

    expect(
      display.states.every(
        (state) => !Object.hasOwn(state.extras, "hostLobbyPresentation"),
      ),
    ).toBe(true)
    const statesAfterBootstrap = replacement.states.length
    await settle()
    expect(replacement.states).toHaveLength(statesAfterBootstrap)
  }, 40_000)

  it("never sends a pending finished frame after a genuine host replay command", async () => {
    const value = await finished()
    const epoch = sessions.get(value.game.gameId)?.currentEpoch
    native(value.players[0]).disconnect(true)
    expect(
      value.game.handleExtensionCommand({
        v: 1,
        gameId: value.game.gameId,
        requestId: randomUUID(),
        action: "REPLAY_FROM_CHECKPOINT",
        payload: { questionIndex: 0, confirmed: true },
      }),
    ).toMatchObject({ success: true })
    await until(
      () => value.game.roundManager.isCurrentlyAcceptingAnswers,
      "real checkpoint replay",
    )
    await settle()
    const firstActive = value.display.states.findIndex(
      (state) => state.phase !== "finished",
    )
    expect(firstActive).toBeGreaterThanOrEqual(0)
    expect(
      value.display.states
        .slice(firstActive)
        .every((state) => state.phase !== "finished"),
    ).toBe(true)
    expect(sessions.get(value.game.gameId)?.currentEpoch).toBeGreaterThan(
      epoch ?? -1,
    )
    expect(value.display.states.at(-1)?.phase).toBe("question")
  }, 40_000)

  it("rejects an invalidated real session epoch even without a later publication", async () => {
    const value = await finished()
    const session = sessions.get(value.game.gameId)

    if (!session) {
      throw new Error("No actual Game session was observed")
    }

    native(value.players[0]).disconnect(true)
    const originalEpoch = session.currentEpoch
    const projected = projections.length
    // A guard control through the real session API, not an injected wire packet.
    session.onQuestionStart(0)
    session.setPhase("finished")
    expect(session.currentEpoch).toBeGreaterThan(originalEpoch)
    await settle()
    expect(projections).toHaveLength(projected)
    console.info(
      "TQL_FINISHED_PRESENCE_OBSERVATION",
      JSON.stringify({
        control: "epoch-invalidation",
        observed: publicFrames(value.game).length,
        expected: 0,
      }),
    )
    expect(publicFrames(value.game)).toHaveLength(0)
    expect(disconnectFacts(value.game)).toHaveLength(1)
  }, 40_000)

  it("rejects a later sequence in the same real session epoch without a later publication", async () => {
    const value = await finished()
    const session = sessions.get(value.game.gameId)

    if (!session) {
      throw new Error("No actual Game session was observed")
    }

    native(value.players[0]).disconnect(true)
    const queuedEpoch = session.currentEpoch
    const queuedSeq = session.currentSeq
    const projected = projections.length
    expect(publicFrames(value.game)).toHaveLength(0)
    // Independently invalidate only seq through the real session API. No
    // ordinary publication, epoch change, or phase transition cancels the task.
    session.onPresenceChanged()
    expect(session.currentEpoch).toBe(queuedEpoch)
    expect(session.currentPhase).toBe("finished")
    expect(session.currentSeq).toBe(queuedSeq + 1)
    expect(projections).toHaveLength(projected)
    await settle()
    expect(projections).toHaveLength(projected)
    console.info(
      "TQL_FINISHED_PRESENCE_OBSERVATION",
      JSON.stringify({
        control: "sequence-invalidation",
        observed: publicFrames(value.game).length,
        expected: 0,
        sameEpoch: session.currentEpoch === queuedEpoch,
        seqDelta: session.currentSeq - queuedSeq,
      }),
    )
    expect(publicFrames(value.game)).toHaveLength(0)
    expect(value.display.states).toHaveLength(0)
    expect(disconnectFacts(value.game)).toHaveLength(1)
  }, 40_000)

  it.each(["dispose", "registry-cleanup"] as const)(
    "does not publish after %s or manufacture service-close facts",
    async (boundary) => {
      const value = await finished()
      native(value.players[0]).disconnect(true)
      const before = disconnectFacts(value.game)
      const projected = projections.length
      expect(before).toHaveLength(1)

      if (boundary === "dispose") {
        value.game.dispose()
      } else {
        registry.cleanup()
      }

      await settle()
      console.info(
        "TQL_FINISHED_PRESENCE_OBSERVATION",
        JSON.stringify({
          control: "registration-or-disposal",
          boundary,
          observed: publicFrames(value.game).length,
          expected: 0,
        }),
      )
      expect(publicFrames(value.game)).toHaveLength(0)
      expect(projections).toHaveLength(projected)
      expect(disconnectFacts(value.game)).toEqual(before)

      if (boundary === "registry-cleanup") {
        native(value.players[1]).disconnect(true)
        native(value.players[2]).disconnect(true)
        await settle()
        expect(disconnectFacts(value.game)).toEqual(before)
      }
    },
    40_000,
  )
})

describe("FINISHED participant-only COUNT snapshots", () => {
  function counts(game: Game) {
    return emitted
      .filter(
        (packet) =>
          packet.event === EVENTS.GAME.TOTAL_PLAYERS &&
          packet.recipients.includes(game.gameId),
      )
      .map((packet) => packet.value)
  }

  async function leaveObservers(value: Room) {
    native(value.display).disconnect(true)
    native(value.manager).disconnect(true)
    await settle()
    expect(value.game.getSpectatorCount()).toBe(0)
    expect(value.game.manager.connected).toBe(false)
    clearObservations()
  }

  it("delivers the latest terminal count while retaining every immediate durable disconnect", async () => {
    const value = await finished()
    await leaveObservers(value)
    const received: number[] = []
    const publicationOrder: string[] = []
    value.players[2].socket.on(EVENTS.GAME.TOTAL_PLAYERS, (count: number) => {
      received.push(count)
      publicationOrder.push("count")
    })
    value.players[2].socket.on(EVENTS.EXTENSIONS.STATE, () => {
      publicationOrder.push("state")
    })
    native(value.players[0]).disconnect(true)
    const first = disconnectFacts(value.game)
    expect(first).toHaveLength(1)
    expect(first[0]?.metadata.participantCount).toBe(2)
    native(value.players[1]).disconnect(true)
    const facts = disconnectFacts(value.game)
    expect(facts).toHaveLength(2)
    expect(facts.find((fact) => fact.eventId === first[0]?.eventId)).toEqual(
      first[0],
    )
    expect(
      facts
        .map((fact) => fact.metadata.participantCount)
        .sort((left, right) => right - left),
    ).toEqual([2, 1])
    expect(
      value.game.players.filter((player) => player.connected),
    ).toHaveLength(1)
    expect(counts(value.game)).toEqual([])
    expect(publicFrames(value.game)).toHaveLength(0)
    await settle()
    expect(counts(value.game)).toEqual([1])
    expect(received).toEqual([1])
    expect(publicationOrder).toEqual(["count", "state"])
    expect(value.players[2].states).toHaveLength(1)
    expect(value.players[2].states[0]?.extras.participation).toMatchObject({
      connected: 1,
    })
    expect(disconnectFacts(value.game)).toEqual(facts)
  }, 40_000)

  it("supersedes a queued count at the unchanged real PLAYER.LEAVE handler", async () => {
    const value = await finished()
    await leaveObservers(value)
    const first = native(value.players[0])
    const leaving = native(value.players[1])
    const leavingId = leaving.id
    const received: number[] = []
    value.players[2].socket.on(EVENTS.GAME.TOTAL_PLAYERS, (count: number) => {
      received.push(count)
    })
    const existingHandlers = leaving.listeners(EVENTS.PLAYER.LEAVE)
    expect(existingHandlers.length).toBeGreaterThan(0)
    let queuedInsideLeave = false
    // Arrange a genuine disconnect immediately before the unchanged production
    // handler processes the real client's authorized LEAVE packet.
    leaving.prependOnceListener(EVENTS.PLAYER.LEAVE, () => {
      first.disconnect(true)
      queuedInsideLeave = true
      expect(counts(value.game)).toEqual([])
      expect(disconnectFacts(value.game)).toHaveLength(1)
    })
    value.players[1].socket.emit(EVENTS.PLAYER.LEAVE, {
      gameId: value.game.gameId,
    })
    await until(
      () => !value.game.players.some((player) => player.id === leavingId),
      "original participant LEAVE handler",
    )
    await settle()
    expect(queuedInsideLeave).toBe(true)
    expect(leaving.listeners(EVENTS.PLAYER.LEAVE)).toEqual(existingHandlers)
    expect(counts(value.game)).toEqual([1])
    expect(received).toEqual([1])
    const facts = disconnectFacts(value.game)
    expect(facts).toHaveLength(2)
    expect(
      facts
        .map((fact) => fact.metadata.participantCount)
        .sort((left, right) => right - left),
    ).toEqual([2, 1])
    expect(value.players[2].states.at(-1)?.extras.participation).toMatchObject({
      connected: 1,
    })
    await settle()
    expect(counts(value.game)).toEqual([1])
    expect(received).toEqual([1])
    expect(disconnectFacts(value.game)).toEqual(facts)
  }, 40_000)

  it("delivers each later-turn terminal count and preserves both durable facts", async () => {
    const value = await finished()
    await leaveObservers(value)
    const received: number[] = []
    value.players[2].socket.on(EVENTS.GAME.TOTAL_PLAYERS, (count: number) => {
      received.push(count)
    })
    native(value.players[0]).disconnect(true)
    expect(disconnectFacts(value.game)).toHaveLength(1)
    await settle()
    expect(counts(value.game)).toEqual([2])
    expect(received).toEqual([2])
    native(value.players[1]).disconnect(true)
    expect(disconnectFacts(value.game)).toHaveLength(2)
    await settle()
    expect(counts(value.game)).toEqual([2, 1])
    expect(received).toEqual([2, 1])
    expect(value.players[2].states).toHaveLength(2)
    expect(value.players[2].states[1]?.seq).toBeGreaterThan(
      value.players[2].states[0]?.seq ?? -1,
    )
    expect(value.players[2].states[1]?.extras.participation).toMatchObject({
      connected: 1,
    })
  }, 40_000)

  it.each(["player", "manager", "spectator"] as const)(
    "flushes a pending terminal count before the real %s reconnect/bootstrap",
    async (role) => {
      const value = await finished()
      let identity: Member | undefined = undefined

      if (role === "manager") {
        identity = value.manager
      } else if (role === "player") {
        ;[identity] = value.players
      }

      const returning = await member(role, identity)
      await leaveObservers(value)
      const received: number[] = []
      value.players[2].socket.on(EVENTS.GAME.TOTAL_PLAYERS, (count: number) => {
        received.push(count)
      })
      native(value.players[0]).disconnect(true)
      expect(counts(value.game)).toEqual([])
      const firstFact = disconnectFacts(value.game)
      expect(firstFact).toHaveLength(1)

      if (role === "spectator") {
        value.game.joinSpectator(native(returning))
      } else {
        value.game.reconnect(native(returning))
      }

      expect(counts(value.game)[0]).toBe(2)
      const atBoundary = counts(value.game)
      const connected = role === "player" ? 3 : 2
      await settle()
      expect(counts(value.game)).toEqual(atBoundary)
      expect(received.at(-1)).toBe(connected)
      expect(returning.states.at(-1)?.extras.participation).toMatchObject({
        connected,
      })
      expect(disconnectFacts(value.game)).toEqual(firstFact)
      expect(
        value.game.players.filter((player) => player.connected),
      ).toHaveLength(connected)
    },
    40_000,
  )

  it.each(["native-then-direct", "native-summary", "native-active"] as const)(
    "keeps %s COUNT events immediate without a host or audience",
    async (scope) => {
      const value =
        scope === "native-active"
          ? await room()
          : await finished(
              scope === "native-summary"
                ? QUIZZ_MODES.SURVEY
                : QUIZZ_MODES.QUIZ,
            )

      if (scope === "native-active") {
        await voting(value)
      }

      await leaveObservers(value)

      for (const [index, player] of value.players.slice(0, 2).entries()) {
        const socket = native(player)

        if (scope === "native-then-direct" && index === 1) {
          value.game.setPlayerDisconnected(socket.id)
        } else {
          socket.disconnect(true)
        }
      }

      expect(counts(value.game)).toEqual(
        scope === "native-active" ? [3, 3] : [2, 1],
      )
      expect(disconnectFacts(value.game)).toHaveLength(2)
      const immediate = counts(value.game)
      await settle()
      expect(counts(value.game)).toEqual(immediate)
    },
    40_000,
  )

  it("flushes a pending terminal count before replay and publishes no stale finished state", async () => {
    function canonicalDisconnectFacts(
      game: Game,
    ): Array<Fact & { receivedAt: string }> {
      const config = process.env.CONFIG_PATH

      if (!config) {
        throw new Error("The original socket test setup did not own a config")
      }

      const db = new DatabaseSync(join(config, "tadazz-activity.sqlite"), {
        readOnly: true,
      })

      try {
        return db
          .prepare(
            `SELECT event_id, payload, received_at AS accepted_at, 'events' AS storage
             FROM activity_events
             WHERE name='player.disconnected' AND json_extract(payload,'$.roomId')=?
             UNION ALL
             SELECT event_id, payload, accepted_at, 'outbox' AS storage
             FROM activity_outbox
             WHERE name='player.disconnected' AND json_extract(payload,'$.roomId')=?
             ORDER BY event_id`,
          )
          .all(game.gameId, game.gameId)
          .map((row) => {
            const fact = JSON.parse(String(row.payload)) as Fact & {
              receivedAt?: string
            }
            const acceptedAt = Number(row.accepted_at)
            expect(Number.isSafeInteger(acceptedAt)).toBe(true)
            expect(fact.eventId).toBe(row.event_id)
            const receivedAt = new Date(acceptedAt).toISOString()

            // Promotion materializes the receipt from the already-durable timestamp.
            if (row.storage === "events") {
              expect(fact.receivedAt).toBe(receivedAt)
            } else {
              expect(fact).not.toHaveProperty("receivedAt")
            }

            return { ...fact, receivedAt }
          })
      } finally {
        db.close()
      }
    }

    const value = await finished()
    await leaveObservers(value)
    const epoch = sessions.get(value.game.gameId)?.currentEpoch
    native(value.players[0]).disconnect(true)
    const facts = canonicalDisconnectFacts(value.game)
    expect(facts).toHaveLength(1)
    expect(counts(value.game)).toEqual([])
    expect(
      value.game.handleExtensionCommand({
        v: 1,
        gameId: value.game.gameId,
        requestId: randomUUID(),
        action: "REPLAY_FROM_CHECKPOINT",
        payload: { questionIndex: 0, confirmed: true },
      }),
    ).toMatchObject({ success: true })
    expect(counts(value.game)[0]).toBe(2)
    const atBoundary = counts(value.game)
    await settle()
    expect(counts(value.game)).toEqual(atBoundary)
    await until(
      () => value.game.roundManager.isCurrentlyAcceptingAnswers,
      "participant-only checkpoint replay",
    )
    await settle()
    const [, , { states }] = value.players
    const firstActive = states.findIndex((state) => state.phase !== "finished")
    expect(firstActive).toBeGreaterThanOrEqual(0)
    expect(
      states.slice(firstActive).every((state) => state.phase !== "finished"),
    ).toBe(true)
    expect(sessions.get(value.game.gameId)?.currentEpoch).toBeGreaterThan(
      epoch ?? -1,
    )
    expect(states.at(-1)?.phase).toBe("question")
    expect(canonicalDisconnectFacts(value.game)).toEqual(facts)
  }, 40_000)

  it.each(["dispose", "registry-cleanup"] as const)(
    "cancels a participant-only terminal count at %s and preserves the real fact",
    async (boundary) => {
      const value = await finished()
      await leaveObservers(value)
      native(value.players[0]).disconnect(true)
      const facts = disconnectFacts(value.game)
      expect(facts).toHaveLength(1)
      expect(counts(value.game)).toEqual([])

      if (boundary === "dispose") {
        value.game.dispose()
      } else {
        registry.cleanup()
      }

      await settle()
      expect(counts(value.game)).toEqual([])
      expect(publicFrames(value.game)).toHaveLength(0)
      expect(disconnectFacts(value.game)).toEqual(facts)
    },
    40_000,
  )
})
