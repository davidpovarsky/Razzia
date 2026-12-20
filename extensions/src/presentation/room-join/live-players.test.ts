import { describe, expect, it } from "vitest"
import {
  lobbyPlayerPage,
  newLobbyConnections,
  uniqueLobbyPlayers,
} from "./live-players"

describe("lobby arrival animations", () => {
  it("lights up only a stable registered identity changing to connected", () => {
    const old = [
      { id: "a", label: "Same", connected: false },
      { id: "b", label: "Same", connected: true },
    ]
    const next = old.map((person, index) =>
      index === 0 ? { ...person, connected: true } : person,
    )

    expect(newLobbyConnections(old, next)).toEqual(["a"])
    expect(newLobbyConnections(next, next)).toEqual([])
  })
  it("animates newly admitted connected guests, but the initial mount has no prior snapshot", () => {
    expect(
      newLobbyConnections([], [{ id: "new", label: "Guest", connected: true }]),
    ).toEqual(["new"])
    expect(
      newLobbyConnections(
        [{ id: "a", label: "A", connected: true }],
        [{ id: "a", label: "A", connected: false }],
      ),
    ).toEqual([])
  })
})

describe("public stage roster pages", () => {
  const players = Array.from({ length: 100 }, (_, index) => ({
    id: String(index + 1),
    label: `Player ${index + 1}`,
    connected: true,
  }))

  it("shows 30/30/30/10 without dropping duplicate labels or repeating identities", () => {
    const roster = uniqueLobbyPlayers([
      ...players.slice(0, 99),
      { ...players[99], connected: false },
      { ...players[99], label: players[98].label },
    ])
    const pages = [0, 1, 2, 3].map((index) => lobbyPlayerPage(roster, index))
    expect(pages.map(({ rows }) => rows.length)).toEqual([30, 30, 30, 10])
    expect(pages.map(({ start, end }) => [start, end])).toEqual([
      [0, 30],
      [30, 60],
      [60, 90],
      [90, 100],
    ])
    expect(
      new Set(pages.flatMap(({ rows }) => rows.map(({ id }) => id))).size,
    ).toBe(100)
    expect(roster.at(-1)?.connected).toBe(true)
  })

  it("clamps a shrunken page after callers leave and keeps genuine reconnects", () => {
    expect(lobbyPlayerPage(players.slice(0, 30), 3)).toMatchObject({
      page: 0,
      pages: 1,
    })
    expect(lobbyPlayerPage([], 3)).toEqual({
      page: 0,
      pages: 1,
      start: 0,
      end: 0,
      rows: [],
    })
    expect(
      newLobbyConnections(
        [{ ...players[0], connected: false }],
        players.slice(0, 1),
      ),
    ).toEqual(["1"])
  })
})
