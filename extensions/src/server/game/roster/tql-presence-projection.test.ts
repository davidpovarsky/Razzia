import type { Player } from "@razzia/common/types/game"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createPlayer } from "@razzia/socket/test/fixtures"
import { afterEach, expect, it, vi } from "vitest"
import { projectHostPresence } from "./presence"
import { GameRoster } from "./index"
import type { RosterEntry, RosterPorts, RosterState } from "./types"

const NOW = 1_796_600_000_000
const input = {
  gameId: "tql-presence-room",
  seq: 41,
  phoneInviteOnly: true,
  answeredIds: new Set<string>(),
}

function fixture(players: Player[], entries: RosterEntry[] = []) {
  const manager = new PlayerManager({
    io: createFakeIo().io,
    gameId: input.gameId,
    gameMode: "quiz",
    getManagerId: () => "host",
    isStarted: () => true,
  })
  manager.replace(players)
  const state: RosterState = {
    entries: new Map(entries.map((entry) => [entry.rosterPlayerId, entry])),
    clientIndex: new Map(
      entries
        .filter((entry) => entry.clientId !== null)
        .map((entry) => [entry.clientId!, entry.rosterPlayerId]),
    ),
    phoneIndex: new Map(
      entries
        .filter((entry) => entry.phoneE164 !== null)
        .map((entry) => [entry.phoneE164!, entry.rosterPlayerId]),
    ),
  }
  const callbacks = {
    onPlayerRenamed: vi.fn(),
    kickPlayer: vi.fn(),
    onChange: vi.fn(),
    setPhoneInviteOnly: vi.fn(),
  }
  const ports: RosterPorts = { players: manager, ...callbacks }

  return { manager, state, ports, callbacks }
}

function makeEntry(overrides: Partial<RosterEntry> = {}): RosterEntry {
  return {
    rosterPlayerId: "registered",
    clientId: null,
    displayName: "Invited",
    phoneE164: null,
    source: "web",
    status: "not_joined",
    points: 0,
    preRegistered: true,
    ...overrides,
  }
}

function row(overrides: Record<string, unknown>) {
  return {
    rosterPlayerId: "registered",
    clientId: null,
    displayName: "Invited",
    phoneE164: null,
    tableNumber: undefined,
    phoneNeedsReview: undefined,
    source: "web",
    status: "not_joined",
    timedOut: undefined,
    points: 0,
    answeredCurrentQuestion: false,
    lastSeenAt: undefined,
    ...overrides,
  }
}

afterEach(() => vi.restoreAllMocks())

it("bounds real PlayerManager array visits for a 250-person presence projection", () => {
  let visits = 0
  const count = 250
  const players = Array.from({ length: count }, (_, index) =>
    createPlayer({
      id: `socket-${index}`,
      clientId: `client-${index}`,
      username: `Player ${index}`,
      points: index * 7,
    }),
  )
  const tracked = new Proxy(players, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/u.test(key)) {
        visits += 1
      }

      const value: unknown = Reflect.get(target, key, receiver)

      return value
    },
  })
  const entries = players.map((player, index) =>
    makeEntry({
      rosterPlayerId: `roster-${index}`,
      clientId: player.clientId,
    }),
  )
  const f = fixture(tracked, entries)
  const snapshot = projectHostPresence(f.state, f.ports, input)
  const measuredVisits = visits
  expect(snapshot.players.map((player) => player.points)).toStrictEqual(
    Array.from({ length: count }, (_, index) => index * 7),
  )
  expect(snapshot.players.map((player) => player.clientId)).toStrictEqual(
    Array.from({ length: count }, (_, index) => `client-${index}`),
  )
  expect(snapshot).toMatchObject({
    registeredTotal: 250,
    connectedNow: 250,
    disconnectedNow: 0,
    notJoinedNow: 0,
  })
  console.log(
    JSON.stringify({
      type: "tql-presence-array-work",
      participants: count,
      arrayVisits: measuredVisits,
      maximum: count * 4,
    }),
  )
  // A few linear passes are allowed; a fresh linear search per roster row is not.
  expect(measuredVisits).toBeLessThanOrEqual(count * 4)
})

it("preserves complete original payload and roster identity side effects for mixed entries", () => {
  vi.spyOn(Date, "now").mockReturnValue(NOW)
  const phone = createPlayer({
    id: "phone-first",
    clientId: "phone-client",
    username: "First phone",
    points: 77,
  })
  const guest = createPlayer({
    id: "guest-first",
    clientId: "guest-client",
    username: "First guest",
    points: 12,
    connected: false,
  })
  const entries = [
    makeEntry({
      rosterPlayerId: "phone-row",
      clientId: "phone-client",
      displayName: "Stored phone",
      phoneE164: "+972500000001",
      source: "phone",
      status: "disconnected",
      points: 11,
      tableNumber: 7,
      phoneNeedsReview: true,
      timedOut: true,
      lastSeenAt: 15,
    }),
    makeEntry({
      rosterPlayerId: "stale-row",
      clientId: "no-live-client",
      displayName: "Stored stale",
      status: "disconnected",
      points: 25,
      lastSeenAt: 16,
    }),
    makeEntry(),
    makeEntry({
      rosterPlayerId: "empty-row",
      clientId: "",
      displayName: "Stored empty",
      points: 31,
    }),
  ]
  const f = fixture(
    [
      phone,
      { ...phone, id: "phone-duplicate", username: "Wrong phone", points: 999 },
      guest,
      { ...guest, id: "guest-duplicate", username: "Wrong guest", points: 998 },
      createPlayer({ id: "empty-socket", clientId: "", points: 997 }),
      createPlayer({ id: "orphan-socket", clientId: "orphan-client" }),
    ],
    entries,
  )
  f.state.clientIndex.set("orphan-client", "missing-roster-row")
  const beforeEntries = structuredClone([...f.state.entries])
  const beforeClients = [...f.state.clientIndex]
  const beforePhones = [...f.state.phoneIndex]
  const originalPlayers = structuredClone(f.manager.getAll())
  const snapshot = projectHostPresence(f.state, f.ports, {
    ...input,
    answeredIds: new Set(["phone-first", "guest-first"]),
  })
  const guestId = f.state.clientIndex.get("guest-client")
  expect(guestId).toMatch(/^[0-9a-f-]{36}$/u)
  expect(f.state.entries.size).toBe(5)
  expect([...f.state.entries].slice(0, 4)).toStrictEqual(beforeEntries)
  expect([...f.state.clientIndex]).toStrictEqual([
    ...beforeClients,
    ["guest-client", guestId],
  ])
  expect([...f.state.phoneIndex]).toStrictEqual(beforePhones)
  expect(f.manager.getAll()).toStrictEqual(originalPlayers)
  expect(f.state.entries.get(guestId!)).toStrictEqual({
    rosterPlayerId: guestId,
    clientId: "guest-client",
    displayName: "First guest",
    phoneE164: null,
    source: "web",
    status: "disconnected",
    points: 12,
    lastSeenAt: NOW,
    preRegistered: false,
  })
  expect(snapshot).toStrictEqual({
    v: 1,
    gameId: input.gameId,
    seq: 41,
    phoneInviteOnly: true,
    registeredTotal: 5,
    connectedNow: 1,
    disconnectedNow: 2,
    notJoinedNow: 2,
    players: [
      row({
        rosterPlayerId: "phone-row",
        clientId: "phone-client",
        displayName: "First phone",
        phoneE164: "+972500000001",
        tableNumber: 7,
        phoneNeedsReview: true,
        source: "phone",
        status: "connected",
        timedOut: true,
        points: 77,
        answeredCurrentQuestion: true,
        lastSeenAt: 15,
      }),
      row({
        rosterPlayerId: "stale-row",
        clientId: "no-live-client",
        displayName: "Stored stale",
        status: "disconnected",
        points: 25,
        lastSeenAt: 16,
      }),
      row({}),
      row({
        rosterPlayerId: "empty-row",
        clientId: "",
        displayName: "Stored empty",
        points: 31,
      }),
      row({
        rosterPlayerId: guestId,
        clientId: "guest-client",
        displayName: "First guest",
        status: "disconnected",
        points: 12,
        answeredCurrentQuestion: true,
        lastSeenAt: NOW,
      }),
    ],
  })
  expect(f.callbacks.onChange).not.toHaveBeenCalled()
  expect(f.callbacks.onPlayerRenamed).not.toHaveBeenCalled()
  expect(f.callbacks.kickPlayer).not.toHaveBeenCalled()
  expect(f.callbacks.setPhoneInviteOnly).not.toHaveBeenCalled()
})

it("rebuilds lookup after reconnect replacement, duplicate reorder and player removal", () => {
  vi.spyOn(Date, "now").mockReturnValue(NOW)
  const original = createPlayer({
    clientId: "__proto__",
    id: "old-socket",
    username: "Original guest",
    points: 7,
  })
  const f = fixture([original])
  const first = projectHostPresence(f.state, f.ports, input)
  const [initialRow] = first.players
  const originalEntry = structuredClone(
    f.state.entries.get(initialRow.rosterPlayerId),
  )
  const replacement = {
    ...original,
    id: "new-socket",
    username: "Reconnected guest",
    points: 88,
    connected: false,
  }
  const duplicate = {
    ...original,
    id: "duplicate-socket",
    username: "Duplicate second",
    points: 900,
  }
  f.manager.replace([replacement, duplicate])
  const rebound = projectHostPresence(f.state, f.ports, {
    ...input,
    seq: 42,
    answeredIds: new Set(["new-socket"]),
  })
  expect(rebound.players).toStrictEqual([
    {
      ...initialRow,
      displayName: "Reconnected guest",
      status: "disconnected",
      points: 88,
      answeredCurrentQuestion: true,
    },
  ])
  expect(rebound.seq).toBe(42)
  f.manager.replace([duplicate, replacement])
  const reordered = projectHostPresence(f.state, f.ports, {
    ...input,
    seq: 43,
  })
  expect(reordered.players).toStrictEqual([
    {
      ...initialRow,
      displayName: "Duplicate second",
      status: "connected",
      points: 900,
    },
  ])
  f.manager.replace([])
  const removed = projectHostPresence(f.state, f.ports, {
    ...input,
    seq: 44,
  })
  expect(removed.players).toStrictEqual([initialRow])
  expect(f.state.entries.get(initialRow.rosterPlayerId)).toStrictEqual(
    originalEntry,
  )
  expect([...f.state.clientIndex]).toStrictEqual([
    ["__proto__", initialRow.rosterPlayerId],
  ])
  expect(f.state.entries.size).toBe(1)
})

it("keeps empty projections and unattached registered rows unchanged", () => {
  const f = fixture([])
  expect(projectHostPresence(f.state, f.ports, input)).toStrictEqual({
    v: 1,
    gameId: input.gameId,
    seq: 41,
    phoneInviteOnly: true,
    registeredTotal: 0,
    connectedNow: 0,
    disconnectedNow: 0,
    notJoinedNow: 0,
    players: [],
  })
  const registered = makeEntry()
  f.state.entries.set(registered.rosterPlayerId, registered)
  const before = structuredClone(registered)
  expect(projectHostPresence(f.state, f.ports, input).players).toStrictEqual([
    row({}),
  ])
  expect(f.state.entries.get(registered.rosterPlayerId)).toStrictEqual(before)
  expect(f.state.clientIndex.size).toBe(0)
  expect(f.state.phoneIndex.size).toBe(0)
})

it("preserves GameRoster score synchronization and its first-match projected payload", () => {
  const first = createPlayer({
    id: "first-socket",
    clientId: "duplicate-client",
    username: "First live player",
    points: 7,
  })
  const second = {
    ...first,
    id: "second-socket",
    username: "Second live player",
    points: 900,
    connected: false,
  }
  const f = fixture([first, second])
  const roster = new GameRoster(f.ports)
  roster.entries.set("registered", makeEntry({ clientId: "duplicate-client" }))
  roster.clientIndex.set("duplicate-client", "registered")
  roster.sequence = 71
  const snapshot = roster.snapshot(
    input.gameId,
    true,
    new Set(["first-socket"]),
  )
  expect(snapshot.players).toStrictEqual([
    row({
      clientId: "duplicate-client",
      displayName: "First live player",
      status: "connected",
      points: 7,
      answeredCurrentQuestion: true,
    }),
  ])
  expect(snapshot.seq).toBe(71)
  // Existing syncScores visits all native players; the final duplicate owns the
  // stored score, while the projected live fields retain Array.find semantics.
  expect(roster.entries.get("registered")).toStrictEqual(
    makeEntry({
      clientId: "duplicate-client",
      status: "disconnected",
      points: 900,
    }),
  )
  f.manager.replace([{ ...first, id: "replacement", points: 91 }])
  expect(roster.snapshot(input.gameId, false, new Set()).players).toStrictEqual(
    [
      row({
        clientId: "duplicate-client",
        displayName: "First live player",
        status: "connected",
        points: 91,
      }),
    ],
  )
  expect(roster.entries.get("registered")).toStrictEqual(
    makeEntry({
      clientId: "duplicate-client",
      status: "connected",
      points: 91,
    }),
  )
})
