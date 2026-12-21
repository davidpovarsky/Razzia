import { EVENTS } from "@razzia/common/constants"
import { describe, expect, it } from "vitest"
import { createFakeIo } from "./fake-io"

describe("shared fake transport connection contract", () => {
  it("registers connected sockets in its own namespace without phantom IDs", () => {
    const first = createFakeIo()
    const second = createFakeIo()
    expect(first.io.sockets.sockets.size).toBe(0)
    expect(first.io.sockets.sockets.get("missing")).toBeUndefined()

    const manager = first.createSocket("manager", "manager-client")
    const unrelated = second.createSocket("unrelated")
    expect(first.io.sockets.sockets.get(manager.id)).toBe(manager)
    expect(manager.connected).toBe(true)
    expect(manager.data.clientId).toBe("manager-client")
    expect([...manager.rooms]).toEqual(["manager"])
    expect(first.io.sockets.sockets.has(unrelated.id)).toBe(false)
    expect(second.io.sockets.sockets.has(manager.id)).toBe(false)
  })

  it("removes a disconnected target while preserving other connected sockets", () => {
    const fake = createFakeIo()
    const manager = fake.createSocket("manager")
    const player = fake.createSocket("player")
    manager.join("game")
    player.join("game")

    fake.io.in(manager.id).disconnectSockets(true)
    expect(manager.connected).toBe(false)
    expect(manager.rooms.size).toBe(0)
    expect(fake.io.sockets.sockets.has(manager.id)).toBe(false)
    expect(fake.io.sockets.sockets.get(player.id)).toBe(player)
    expect(player.connected).toBe(true)

    fake.io.in(manager.id).disconnectSockets(true)
    manager.join("late-room")
    expect(manager.rooms.size).toBe(0)
    expect(fake.disconnected).toEqual(["manager", "manager"])
  })

  it("retains a fresh socket for a reconnecting client when the old socket closes", () => {
    const fake = createFakeIo()
    const old = fake.createSocket("old-id", "same-client")
    const current = fake.createSocket("new-id", "same-client")
    expect(fake.io.sockets.sockets.size).toBe(2)

    fake.io.in(old.id).disconnectSockets(true)
    expect(old.connected).toBe(false)
    expect(fake.io.sockets.sockets.has(old.id)).toBe(false)
    expect(fake.io.sockets.sockets.get(current.id)).toBe(current)
    expect(current.connected).toBe(true)
    expect(current.data.clientId).toBe(old.data.clientId)
    expect(fake.disconnected).toEqual(["old-id"])

    current.disconnect()
    expect(current.connected).toBe(false)
    expect(fake.io.sockets.sockets.size).toBe(0)
  })

  it("selects disconnect recipients by their current room membership", () => {
    const fake = createFakeIo()
    const manager = fake.createSocket("manager")
    const player = fake.createSocket("player")
    const other = fake.createSocket("other-room")
    manager.join("game")
    player.join(["game", "secondary"])
    other.join("different")

    fake.io.in("secondary").socketsLeave("game")
    expect(manager.rooms.has("game")).toBe(true)
    expect(player.rooms.has("game")).toBe(false)
    expect(player.rooms.has("secondary")).toBe(true)

    fake.io.in("game").disconnectSockets(true)
    expect(manager.connected).toBe(false)
    expect(player.connected).toBe(true)
    expect(other.connected).toBe(true)
    expect([...fake.io.sockets.sockets.keys()]).toEqual([
      "player",
      "other-room",
    ])
    expect(fake.disconnected).toEqual(["game"])
  })

  it("preserves requested union and direct emission records without claiming wire delivery", () => {
    const fake = createFakeIo()
    const manager = fake.createSocket("manager")
    fake.io
      .to(["room-a", "room-a", "room-b"])
      .emit(EVENTS.GAME.TOTAL_PLAYERS, 2)
    manager.emit(EVENTS.GAME.TOTAL_PLAYERS, 3)
    expect(fake.emitted).toEqual([
      { room: "room-a", event: EVENTS.GAME.TOTAL_PLAYERS, data: 2 },
      { room: "room-b", event: EVENTS.GAME.TOTAL_PLAYERS, data: 2 },
      { room: "manager", event: EVENTS.GAME.TOTAL_PLAYERS, data: 3 },
    ])
    expect(fake.lastEvent("manager", EVENTS.GAME.TOTAL_PLAYERS)?.data).toBe(3)
  })
})
