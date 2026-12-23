import { describe, expect, it, vi } from "vitest"
import {
  createDefaultQuizExtrasV2,
  defaultLobbyPresentation,
  lobbyPresentationSchema,
  PLATFORM_CLOSING_DURATION_MS,
  type AnyQuizExtras,
  type LobbyPresentation,
} from "../../core/index"
import { buildLobbyDirectory } from "./public-directory"
import { PresentationLaunch } from "./presentation-launch"
import { GameRoster } from "./roster"
import type { RosterEntry } from "./roster/types"
import { ExtensionGameSession } from "./session"
import {
  createSessionDelegate,
  type SessionBridgeContext,
} from "./session-bridge"

const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`
const noOperation = () => undefined
const emptyLobby = {
  isLive: true,
  gameTitle: "Projection quiz",
  joinMode: "phone-only",
  showPin: true,
  roster: [],
  playerDisplay: "registered",
}

function nativeExtras(count = 2) {
  return createDefaultQuizExtrasV2(
    id(1),
    Array.from({ length: count }, (_, index) => id(index + 10)),
    "a".repeat(64),
  )
}

function participant(index: number, changes: Partial<RosterEntry> = {}) {
  return {
    rosterPlayerId: id(index + 100),
    clientId: `client-${index}`,
    displayName: `Player ${index}`,
    phoneE164: null,
    source: "web",
    status: "connected",
    points: 0,
    preRegistered: false,
    ...changes,
  } satisfies RosterEntry
}

// Actual session -> actual delegate -> original directory functions. Only the
// input roster and dial resolvers are synthetic; there is no Game/Socket run.
function fixture(
  extras: AnyQuizExtras | null,
  entries: RosterEntry[],
  policy: LobbyPresentation = defaultLobbyPresentation,
) {
  const session = new ExtensionGameSession(id(2), extras)
  session.setLobbyPresentation(policy)
  const roster = new GameRoster({
    players: { getAll: () => [], findByClientId: noOperation },
    onPlayerRenamed: noOperation,
    kickPlayer: noOperation,
    onChange: noOperation,
    setPhoneInviteOnly: noOperation,
  })
  for (const entry of entries) {
    roster.entries.set(entry.rosterPlayerId, entry)
  }

  const context = {
    extensionSession: session,
    roster,
    quizz: { subject: "Projection quiz" },
  } as SessionBridgeContext
  const { getFullShowData } = createSessionDelegate(context)

  if (!getFullShowData) {
    throw new Error("Full-show projection is unavailable")
  }

  session.setDelegate({ getFullShowData })

  return {
    session,
    context,
    getFullShowData,
    snapshot: () => session.getStateSnapshot("player", []).extras.lobbyFullShow,
  }
}

function directory(extras: ReturnType<typeof nativeExtras>) {
  const scene = {
    id: id(3),
    kind: "animation" as const,
    preset: "representative-directory",
    durationMs: 3000,
    advance: "manual" as const,
  }
  extras.scenes[scene.id] = scene

  return scene
}

describe("lobby directory projection", () => {
  it("projects saved join copy and only approved masked labels for the optional footer", () => {
    const entries = [
      participant(1, { displayName: "+44 (0)7700 900123", lastSeenAt: 2 }),
      participant(2, {
        displayName: "Leah",
        phoneE164: "+972500001234",
        lastSeenAt: 1,
      }),
      participant(3, {
        displayName: "Offline",
        status: "disconnected",
        lastSeenAt: 3,
      }),
    ]
    const settings = lobbyPresentationSchema.parse({
      playerDisplay: "connected",
      lobbyTitle: "Join our game",
      instructions: ["Choose a name."],
      showRecentPlayers: true,
      showConnectionStrip: true,
    })
    const live = fixture(nativeExtras(), entries, settings)
    expect(live.snapshot()).toMatchObject({
      lobbyTitle: "Join our game",
      instructions: ["Choose a name."],
      showConnectionStrip: true,
      recentPlayers: ["•••• 0123", "Leah"],
      roster: [
        { id: entries[0].rosterPlayerId, label: "•••• 0123", connected: true },
        { id: entries[1].rosterPlayerId, label: "Leah", connected: true },
      ],
    })
    expect(JSON.stringify(live.snapshot())).not.toContain("+972500001234")
    live.session.setLobbyPresentation({
      ...settings,
      showConnectionStrip: false,
    })
    expect(live.snapshot()).toMatchObject({ showConnectionStrip: false })
    expect(live.snapshot()).not.toHaveProperty("recentPlayers")
    live.session.setLobbyPresentation({ ...settings, playerDisplay: "hidden" })
    expect(live.snapshot()).not.toHaveProperty("recentPlayers")
    expect(live.snapshot()).not.toHaveProperty("roster")
  })
  it("omits unused native table work", () => {
    let nameReads = 0
    let tableReads = 0
    const entries = Array.from({ length: 250 }, (_, index) => ({
      ...participant(index),
      get displayName() {
        nameReads += 1

        return `Player ${index}`
      },
      get tableNumber() {
        tableReads += 1

        return undefined
      },
    }))
    const extras = nativeExtras()
    // With a saved register the default room publishes registered rows only.
    extras.roster.participants = [
      { rosterPlayerId: id(1), displayName: "Saved", phoneE164: null },
    ]
    const live = fixture(extras, entries)
    live.session.setPhase("finished")

    expect(live.snapshot()).toEqual(emptyLobby)
    // These are actual input reads by the production projection chain, not
    // helper-name spies, a reconstructed algorithm or a wall-clock threshold.
    expect({ nameReads, tableReads }).toEqual({ nameReads: 0, tableReads: 0 })
  })

  it("keeps empty lobby fields", () => {
    expect(fixture(null, []).snapshot()).toEqual(emptyLobby)
    expect(buildLobbyDirectory(null)).toEqual({
      isLive: false,
      joinMode: "phone-only",
      showPin: true,
    })
  })

  it("keeps full scene directory", () => {
    const entries = [
      participant(0, { tableNumber: 4 }),
      participant(1, { status: "disconnected" }),
    ]
    const { getFullShowData } = fixture(nativeExtras(), entries)
    const expected = {
      ...emptyLobby,
      roster: [{ id: id(100), label: "Player 0", connected: true }],
      connectedTables: [4],
      representatives: [
        { table: 4, name: "Player 0" },
        { table: 2, name: "Player 1" },
      ],
    }

    expect(getFullShowData()).toEqual(expected)
    expect(getFullShowData("full")).toEqual(expected)
  })

  it("keeps connected attendance fresh", () => {
    const entries = [participant(0), participant(1)]
    const live = fixture(nativeExtras(), entries, {
      ...defaultLobbyPresentation,
      playerDisplay: "connected",
    })
    const row = (index: number) => ({
      id: id(index + 100),
      label: `Player ${index}`,
      connected: true,
    })

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      playerDisplay: "connected",
      roster: [row(0), row(1)],
    })
    entries[1].status = "disconnected"
    live.session.onPresenceChanged()
    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      playerDisplay: "connected",
      roster: [row(0)],
    })
    entries[0].status = "disconnected"
    live.session.onPresenceChanged()
    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      playerDisplay: "connected",
    })
  })

  it("keeps registered attendance private", () => {
    const live = fixture(nativeExtras(), [
      participant(0, {
        preRegistered: true,
        phoneE164: "+441632960001",
        activeCallId: "private-call-canary",
      }),
      participant(1),
    ])

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      roster: [{ id: id(100), label: "Player 0", connected: true }],
    })
  })

  // Every game starts in registered mode. Without this rule a room with no
  // register shows a count and an empty board for the whole lobby.
  it("names connected callers while the room has no register", () => {
    const entries = [
      participant(0, { displayName: "Caller_4821", source: "phone" }),
      participant(1, { displayName: "Left", status: "disconnected" }),
    ]
    const live = fixture(nativeExtras(), entries)

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      roster: [{ id: id(100), label: "•••• 4821", connected: true }],
    })
    live.session.setLobbyPresentation({
      ...defaultLobbyPresentation,
      playerDisplay: "hidden",
    })
    expect(live.snapshot()).not.toHaveProperty("roster")
  })

  it("keeps guests private when only a saved register exists", () => {
    const extras = nativeExtras()
    extras.roster.participants = [
      { rosterPlayerId: id(100), displayName: "Saved name", phoneE164: null },
    ]

    expect(fixture(extras, [participant(1)]).snapshot()).toEqual(emptyLobby)
  })

  it("keeps authored seating tables", () => {
    const extras = nativeExtras()
    const scene = directory(extras)
    extras.scenes[scene.id] = {
      ...scene,
      seatingPlan: true,
      representatives: [{ table: 4, name: "Authored name" }],
    }
    const live = fixture(extras, [participant(0, { tableNumber: 4 })])

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      seatingPlan: true,
      representatives: [{ table: 4, name: "Authored name" }],
      connectedTables: [4],
    })
  })

  it("keeps legacy ten-question directory", () => {
    const extras = nativeExtras(10)
    directory(extras)
    extras.roster.participants = [
      { rosterPlayerId: id(100), displayName: "Saved name", phoneE164: null },
    ]
    const live = fixture(extras, [participant(0, { tableNumber: 7 })])

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      representatives: [{ table: 7, name: "Player 0" }],
      connectedTables: [7],
    })

    const seating = nativeExtras(10)
    directory(seating)
    seating.roster.participants = Array.from({ length: 31 }, (_, index) => ({
      rosterPlayerId: id(index + 100),
      displayName: `Table ${index + 1}`,
      phoneE164: null,
      tableNumber: index + 1,
    }))

    expect(fixture(seating, []).snapshot()).toEqual({
      ...emptyLobby,
      seatingPlan: true,
      representatives: Array.from({ length: 31 }, (_, index) => ({
        table: index + 1,
        name: `Table ${index + 1}`,
      })),
      connectedTables: [],
    })
  })

  it("omits tables after explicit lobby", () => {
    const extras = nativeExtras(10)
    directory(extras)
    extras.roster.participants = [
      { rosterPlayerId: id(100), displayName: "Saved name", phoneE164: null },
    ]
    extras.defaults.lobby = {
      ...lobbyPresentationSchema.parse({ playerDisplay: "registered" }),
      showRoster: true,
    }

    expect(fixture(extras, [participant(0)]).snapshot()).toEqual(emptyLobby)
  })

  it("keeps routed shared line and PIN", () => {
    const live = fixture(nativeExtras(), [], {
      ...defaultLobbyPresentation,
      showPin: false,
    })
    live.context.getAssignedDialNumber = () => "+441632960002"
    live.context.getSharedDialNumber = (region) =>
      region === "uk" ? "+441632960001" : undefined

    expect(live.snapshot()).toEqual({
      ...emptyLobby,
      dialNumber: "+441632960001",
      pinRequired: true,
    })
  })

  it("keeps immediate closing clocks", () => {
    vi.useFakeTimers()
    const startedAt = Date.UTC(2026, 11, 8)
    vi.setSystemTime(startedAt)
    const live = fixture(nativeExtras(), [])
    const launch = new PresentationLaunch(noOperation)

    try {
      live.session.setPhase("finished")
      launch.close()
      live.session.setDelegate({
        getFullShowData: live.getFullShowData,
        getPresentationLaunch: () => launch.snapshot(false),
        getPauseSnapshot: () => launch.getPauseSnapshot(),
      })
      const before = live.session.getStateSnapshot("player", [])
      vi.setSystemTime(startedAt + 275)
      const after = live.session.getStateSnapshot("player", [])

      expect(before.pause?.remainingMs).toBe(PLATFORM_CLOSING_DURATION_MS)
      expect(after.pause?.remainingMs).toBe(PLATFORM_CLOSING_DURATION_MS - 275)
      expect(after.pause?.deadline).toBe(
        startedAt + PLATFORM_CLOSING_DURATION_MS,
      )
      expect(after.extras.presentationLaunch).toEqual({
        stage: "closing",
        startedAt,
      })
      expect(after.extras.lobbyFullShow).toEqual(emptyLobby)
    } finally {
      launch.dispose()
      vi.useRealTimers()
    }
  })
})
