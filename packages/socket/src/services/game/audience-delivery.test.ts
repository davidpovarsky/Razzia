import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import type { Player } from "@razzia/common/types/game"
import type { Server } from "@razzia/common/types/game/socket"
import { createDefaultQuizExtrasV2 } from "@razzia/extensions/core"
import {
  ExtensionGameSession,
  broadcastSessionSnapshot,
} from "@razzia/extensions/server"
import { app, createSocketServer } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { io as connect, type Socket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

const server = createAdaptorServer({ fetch: app.fetch })
let io: Server
let url: string
const clients: Socket[] = []
async function client(
  role: "manager" | "player" | "spectator" = SESSION_ROLES.PLAYER,
) {
  const { token, clientId } = await mintToken(randomUUID(), role)
  const socket = connect(url, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    autoConnect: false,
  })
  clients.push(socket)
  const states: Array<{ extras: Record<string, unknown> }> = []
  socket.on(EVENTS.EXTENSIONS.STATE, (state) => states.push(state))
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
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(() => {
  for (const socket of clients.splice(0)) socket.disconnect()
})
afterAll(async () => {
  await io.close()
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
      io,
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
      io,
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
    const replacement = connect(url, {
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
      io,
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
