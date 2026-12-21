import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import type {
  ClientToServerEvents,
  Server,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import type {
  ExtensionStateEnvelope,
  HostPresenceSnapshot,
} from "@razzia/extensions/core"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { io as connect, type Socket } from "socket.io-client"
import { expect, it, vi } from "vitest"

type NativeClient = Socket<ServerToClientEvents, ClientToServerEvents>
type PlayerUpdate = Parameters<
  ServerToClientEvents[typeof EVENTS.MANAGER.PLAYER_UPDATED]
>[0]
interface Member {
  socket: NativeClient
  clientId: string
  token: string
  states: ExtensionStateEnvelope[]
}
interface ActivityFact {
  eventId: string
  name: string
}

const compareClientIds = (
  left: string | null | undefined,
  right: string | null | undefined,
) => String(left).localeCompare(String(right))

function nativeEvent<T>(
  install: (
    done: (value: T) => void,
    fail: (error: Error) => void,
  ) => () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let uninstall = () => {}
    const timer = setTimeout(() => {
      uninstall()
      reject(new Error("Missing native Socket.IO event"))
    }, 3000)
    const finish = (value: T) => {
      clearTimeout(timer)
      uninstall()
      resolve(value)
    }
    const fail = (error: Error) => {
      clearTimeout(timer)
      uninstall()
      reject(error)
    }

    uninstall = install(finish, fail)
  })
}

function facts(config: string, gameId: string, persistedOnly = false) {
  const db = new DatabaseSync(join(config, "tadazz-activity.sqlite"), {
    readOnly: true,
  })

  try {
    const query = persistedOnly
      ? "SELECT event_id AS eventId, name FROM activity_events WHERE json_extract(payload, '$.roomId') = ?"
      : `SELECT event_id AS eventId, name FROM activity_events
          WHERE json_extract(payload, '$.roomId') = ?
         UNION ALL
         SELECT event_id AS eventId, name FROM activity_outbox
          WHERE json_extract(payload, '$.roomId') = ?`
    const rows = persistedOnly
      ? db.prepare(query).all(gameId)
      : db.prepare(query).all(gameId, gameId)

    return rows.map((row): ActivityFact => ({
      eventId: String(row.eventId),
      name: String(row.name),
    }))
  } finally {
    db.close()
  }
}

it("skips only absent-manager snapshots and delivery while preserving native player presence, durable facts and reconnect replay", async () => {
  const config = mkdtempSync(join(tmpdir(), "tql-manager-delivery-"))
  const clients: NativeClient[] = []
  let io: Server | undefined = undefined
  let game: import("@razzia/socket/services/game").default | undefined =
    undefined
  let registry: import("@razzia/socket/services/registry").default | undefined =
    undefined
  let stopActivity: (() => void) | undefined = undefined

  vi.stubEnv("CONFIG_PATH", config)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "false")
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACTIVITY_ENVIRONMENT", "test")

  try {
    const { app, createSocketServer } = await import("@razzia/socket/app")
    const { default: Game } = await import("@razzia/socket/services/game")
    const { default: Registry } =
      await import("@razzia/socket/services/registry")
    const { mintJoinTicket, mintToken } =
      await import("@razzia/socket/services/auth")
    const { createQuestion, createQuizz } =
      await import("@razzia/socket/test/fixtures")
    const { extensionStateEnvelopeSchema, lobbyPresentationSchema } =
      await import("@razzia/extensions/core")
    const { ExtensionGameSession } = await import("@razzia/extensions/server")
    const activity = await import("@razzia/socket/services/activity-runtime")

    ;({ stopActivity } = activity)
    registry = Registry.getInstance()
    const server = createAdaptorServer({ fetch: app.fetch })

    io = createSocketServer(server)
    const nativeServer = io

    await new Promise<void>((done) => {
      server.listen(0, "127.0.0.1", done)
    })
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const open = async (
      role: "manager" | "player",
      previous?: Pick<Member, "clientId" | "token">,
    ): Promise<Member> => {
      const identity = previous ?? (await mintToken(randomUUID(), role))
      const socket: NativeClient = connect(url, {
        path: "/ws",
        auth: { token: identity.token },
        transports: ["websocket"],
        reconnection: false,
        forceNew: true,
        autoConnect: false,
      })
      const states: ExtensionStateEnvelope[] = []

      clients.push(socket)
      socket.on(EVENTS.EXTENSIONS.STATE, (state: ExtensionStateEnvelope) => {
        states.push(state)
      })
      await nativeEvent<undefined>((done, fail) => {
        const connected = () => done(undefined)

        socket.once("connect", connected)
        socket.once("connect_error", fail)
        socket.connect()

        return () => {
          socket.off("connect", connected)
          socket.off("connect_error", fail)
        }
      })

      return {
        socket,
        states,
        clientId: identity.clientId,
        token: identity.token,
      }
    }
    const barrier = async () => {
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
    const disconnect = async (socket: NativeClient) => {
      const serverSocket = nativeServer.sockets.sockets.get(socket.id!)

      expect(serverSocket?.connected).toBe(true)
      const ended = nativeEvent<undefined>((done) => {
        const onDisconnect = () => done(undefined)

        serverSocket!.once("disconnect", onDisconnect)

        return () => serverSocket!.off("disconnect", onDisconnect)
      })

      socket.disconnect()
      await ended
    }
    const snapshotCalls = vi.spyOn(
      ExtensionGameSession.prototype,
      "getStateSnapshot",
    )
    const broadcasts = vi.spyOn(nativeServer.sockets.adapter, "broadcast")
    // Observe the real adapter encoder without replacing its implementation.
    const adapterEncoder = nativeServer.sockets.adapter as unknown as {
      _encode: (packet: { data?: unknown }, options: unknown) => unknown
    }
    const encodes = vi.spyOn(adapterEncoder, "_encode")
    const manager = await open(SESSION_ROLES.MANAGER)

    vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", manager.clientId)
    const members = [
      await open(SESSION_ROLES.PLAYER),
      await open(SESSION_ROLES.PLAYER),
      await open(SESSION_ROLES.PLAYER),
    ]
    const outsider = await open(SESSION_ROLES.PLAYER)
    const quiz = Object.assign(
      createQuizz([createQuestion({ time: -1, cooldown: 2 })]),
      { id: randomUUID() },
    )

    game = new Game(nativeServer, manager.clientId, quiz)
    const currentGame = game

    registry.addGame(currentGame)
    currentGame.updateSettings(
      {},
      lobbyPresentationSchema.parse({ playerDisplay: "connected" }),
    )
    const firstManagerReady = nativeEvent<undefined>((done) => {
      const joined = () => done(undefined)

      manager.socket.once(EVENTS.MANAGER.SUCCESS_RECONNECT, joined)

      return () => manager.socket.off(EVENTS.MANAGER.SUCCESS_RECONNECT, joined)
    })

    manager.socket.emit(EVENTS.MANAGER.RECONNECT, {
      gameId: currentGame.gameId,
    })
    await firstManagerReady

    for (const [index, member] of members.entries()) {
      const joined = nativeEvent<undefined>((done) => {
        const onJoin = () => done(undefined)

        member.socket.once(EVENTS.GAME.SUCCESS_JOIN, onJoin)

        return () => member.socket.off(EVENTS.GAME.SUCCESS_JOIN, onJoin)
      })

      member.socket.emit(EVENTS.PLAYER.LOGIN, {
        ticket: await mintJoinTicket(
          member.clientId,
          currentGame.gameId,
          `Synthetic member ${index}`,
        ),
      })
      await joined
    }

    const [, , survivor] = members

    await barrier()
    expect(snapshotCalls.mock.calls.some(([role]) => role === "manager")).toBe(
      true,
    )
    const initialPresence = currentGame.getHostPresenceSnapshot()

    expect(initialPresence.connectedNow).toBe(3)
    const oldManagerId = manager.socket.id!

    await disconnect(manager.socket)
    expect(nativeServer.sockets.sockets.has(oldManagerId)).toBe(false)
    expect(currentGame.manager.connected).toBe(false)
    expect(currentGame.manager.id).toBe(oldManagerId)

    snapshotCalls.mockClear()
    broadcasts.mockClear()
    encodes.mockClear()
    const projections = vi.spyOn(currentGame, "getHostPresenceSnapshot")
    const publicEvents: Array<
      { event: "count"; total: number } | { event: "state"; seq: number }
    > = []

    survivor.socket.on(EVENTS.GAME.TOTAL_PLAYERS, (total) => {
      publicEvents.push({ event: "count", total })
    })
    survivor.socket.on(EVENTS.EXTENSIONS.STATE, (raw: unknown) => {
      const state = extensionStateEnvelopeSchema.parse(raw)

      publicEvents.push({ event: "state", seq: state.seq })
    })
    let lastSequence = survivor.states.at(-1)!.seq

    for (const [index, departing] of members.slice(0, 2).entries()) {
      const eventOffset = publicEvents.length
      const updated = nativeEvent<ExtensionStateEnvelope>((done) => {
        survivor.socket.once(EVENTS.EXTENSIONS.STATE, done)

        return () => survivor.socket.off(EVENTS.EXTENSIONS.STATE, done)
      })

      await disconnect(departing.socket)
      const state = await updated

      await barrier()
      expect(state.seq).toBe(lastSequence + 1)
      lastSequence = state.seq
      expect(publicEvents.slice(eventOffset)).toEqual([
        { event: "count", total: 2 - index },
        { event: "state", seq: state.seq },
      ])
      expect(state.extras.participation).toEqual({
        connected: 2 - index,
        answered: 0,
      })
      expect(state.extras).not.toHaveProperty("hostLobbyPresentation")
      expect(state.extras).not.toHaveProperty("hostAudioLibrary")
      expect.soft(projections).toHaveBeenCalledTimes(0)
      expect(state.extras.lobbyFullShow).toMatchObject({
        playerDisplay: "connected",
        roster: initialPresence.players.slice(index + 1).map((player) => ({
          id: player.rosterPlayerId,
          label: player.displayName,
          connected: true,
        })),
      })
      expect(
        facts(config, currentGame.gameId).filter(
          (event) => event.name === "player.disconnected",
        ),
      ).toHaveLength(index + 1)
    }

    expect
      .soft(snapshotCalls.mock.calls.filter(([role]) => role === "manager"))
      .toHaveLength(0)
    expect(
      snapshotCalls.mock.calls.filter(([role]) => role === "player"),
    ).toHaveLength(2)
    expect
      .soft(
        broadcasts.mock.calls.filter(([packet, options]) => {
          const { data } = packet as { data: unknown }

          return (
            options.rooms.has(oldManagerId) &&
            Array.isArray(data) &&
            (data[0] === EVENTS.EXTENSIONS.STATE ||
              data[0] === EVENTS.MANAGER.HOST_PRESENCE ||
              data[0] === EVENTS.MANAGER.PLAYER_UPDATED)
          )
        }),
      )
      .toHaveLength(0)
    expect
      .soft(
        encodes.mock.calls.filter(
          ([packet]) =>
            Array.isArray(packet.data) &&
            packet.data[0] === EVENTS.MANAGER.PLAYER_UPDATED,
        ),
      )
      .toHaveLength(0)
    expect(outsider.states).toHaveLength(0)
    expect(
      currentGame.players.map((player) => ({
        clientId: player.clientId,
        connected: player.connected,
        points: player.points,
      })),
    ).toEqual(
      members.map((member, index) => ({
        clientId: member.clientId,
        connected: index === 2,
        points: 0,
      })),
    )

    const returningManager = await open(SESSION_ROLES.MANAGER, manager)
    const replayPresence = nativeEvent<HostPresenceSnapshot>((done) => {
      returningManager.socket.once(EVENTS.MANAGER.HOST_PRESENCE, done)

      return () =>
        returningManager.socket.off(EVENTS.MANAGER.HOST_PRESENCE, done)
    })
    const replayState = nativeEvent<ExtensionStateEnvelope>((done) => {
      returningManager.socket.once(EVENTS.EXTENSIONS.STATE, done)

      return () => returningManager.socket.off(EVENTS.EXTENSIONS.STATE, done)
    })

    returningManager.socket.emit(EVENTS.MANAGER.RECONNECT, {
      gameId: currentGame.gameId,
    })
    const [presence, state] = await Promise.all([replayPresence, replayState])

    await barrier()
    expect(
      nativeServer.sockets.sockets.get(returningManager.socket.id!)?.connected,
    ).toBe(true)
    expect(currentGame.manager.id).toBe(returningManager.socket.id)
    expect(presence).toMatchObject({
      connectedNow: 1,
      disconnectedNow: 2,
      registeredTotal: 3,
    })
    expect(
      presence.players.map((player) => player.clientId).sort(compareClientIds),
    ).toEqual(members.map((member) => member.clientId).sort(compareClientIds))
    expect(
      presence.players.map((player) => ({
        rosterPlayerId: player.rosterPlayerId,
        clientId: player.clientId,
        displayName: player.displayName,
        phoneE164: player.phoneE164,
        source: player.source,
        points: player.points,
      })),
    ).toEqual(
      initialPresence.players.map((player) => ({
        rosterPlayerId: player.rosterPlayerId,
        clientId: player.clientId,
        displayName: player.displayName,
        phoneE164: player.phoneE164,
        source: player.source,
        points: player.points,
      })),
    )
    expect(state.seq).toBe(lastSequence)
    expect(state.extras).toHaveProperty("hostLobbyPresentation")
    expect(state.extras).toHaveProperty("hostAudioLibrary")
    expect(state.extras.participation).toEqual({ connected: 1, answered: 0 })
    expect(outsider.states).toHaveLength(0)

    // A real replacement connection still sends the exact private update to
    // the current connected manager, without adding a player-disconnect fact.
    const previousId = survivor.socket.id!
    const replacement = await open(SESSION_ROLES.PLAYER, survivor)

    broadcasts.mockClear()
    encodes.mockClear()
    const privateUpdate = nativeEvent<PlayerUpdate>((done) => {
      returningManager.socket.once(EVENTS.MANAGER.PLAYER_UPDATED, done)

      return () =>
        returningManager.socket.off(EVENTS.MANAGER.PLAYER_UPDATED, done)
    })
    const replacementReady = nativeEvent<undefined>((done) => {
      const ready = () => done(undefined)

      replacement.socket.once(EVENTS.PLAYER.SUCCESS_RECONNECT, ready)

      return () =>
        replacement.socket.off(EVENTS.PLAYER.SUCCESS_RECONNECT, ready)
    })
    const replacedDisconnected = nativeEvent<undefined>((done) => {
      const closed = () => done(undefined)

      survivor.socket.once("disconnect", closed)

      return () => survivor.socket.off("disconnect", closed)
    })

    replacement.socket.emit(EVENTS.PLAYER.RECONNECT, {
      gameId: currentGame.gameId,
    })
    const [update] = await Promise.all([
      privateUpdate,
      replacementReady,
      replacedDisconnected,
    ])

    await barrier()
    const currentPlayer = currentGame.players.find(
      (player) => player.clientId === survivor.clientId,
    )

    expect(currentPlayer).toBeDefined()
    expect(currentPlayer?.connected).toBe(true)
    expect(currentPlayer?.id).toBe(replacement.socket.id)
    expect(nativeServer.sockets.sockets.has(previousId)).toBe(false)
    expect(update).toEqual({
      previousId,
      player: currentPlayer,
      timedOut: false,
    })
    expect(
      broadcasts.mock.calls.filter(([packet, options]) => {
        const { data } = packet as { data: unknown }

        return (
          options.rooms.has(returningManager.socket.id!) &&
          Array.isArray(data) &&
          data[0] === EVENTS.MANAGER.PLAYER_UPDATED
        )
      }),
    ).toHaveLength(1)
    expect(
      encodes.mock.calls.filter(
        ([packet]) =>
          Array.isArray(packet.data) &&
          packet.data[0] === EVENTS.MANAGER.PLAYER_UPDATED,
      ),
    ).toHaveLength(1)
    expect(outsider.states).toHaveLength(0)

    const beforeClose = facts(config, currentGame.gameId)
    const disconnectIds = beforeClose
      .filter((event) => event.name === "player.disconnected")
      .map((event) => event.eventId)
      .sort()

    expect(
      beforeClose.filter((event) => event.name === "player.joined"),
    ).toHaveLength(3)
    expect(disconnectIds).toHaveLength(2)
    expect(new Set(disconnectIds).size).toBe(2)
    const reconnectIds = beforeClose
      .filter((event) => event.name === "player.reconnected")
      .map((event) => event.eventId)
      .sort()

    expect(reconnectIds).toHaveLength(1)
    activity.flushActivity()
    registry.removeGame(currentGame.gameId)

    for (const socket of clients) {
      socket.disconnect()
    }

    await nativeServer.close()
    io = undefined
    activity.stopActivity()
    const persisted = facts(config, currentGame.gameId, true)

    expect(
      persisted
        .filter((event) => event.name === "player.disconnected")
        .map((event) => event.eventId)
        .sort(),
    ).toEqual(disconnectIds)
    expect(
      persisted.filter((event) => event.name === "player.joined"),
    ).toHaveLength(3)
    expect(
      persisted
        .filter((event) => event.name === "player.reconnected")
        .map((event) => event.eventId)
        .sort(),
    ).toEqual(reconnectIds)
  } finally {
    if (game) {
      registry?.removeGame(game.gameId)
    }

    registry?.cleanup()

    for (const socket of clients) {
      socket.disconnect()
    }

    await io?.close()
    stopActivity?.()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    rmSync(config, { recursive: true, force: true })
  }
})
