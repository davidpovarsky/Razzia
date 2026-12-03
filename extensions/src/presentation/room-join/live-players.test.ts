import { describe, expect, it } from "vitest"
import { newLobbyConnections } from "./live-players"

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
