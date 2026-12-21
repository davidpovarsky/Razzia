import type { Player } from "@razzia/common/types/game"
import {
  generateRosterPlayerId,
  type HostPlayerStatus,
  type HostPresenceSnapshot,
} from "../../../core/index"
import type { RosterPorts, RosterState } from "./types"

/** Preserve lazy roster identity initialization without materializing host rows. */
export function ensureRosterPlayer(state: RosterState, player: Player): void {
  let rosterPlayerId = state.clientIndex.get(player.clientId)

  if (!rosterPlayerId) {
    rosterPlayerId = generateRosterPlayerId()
    state.clientIndex.set(player.clientId, rosterPlayerId)
    state.entries.set(rosterPlayerId, {
      rosterPlayerId,
      clientId: player.clientId,
      displayName: player.username,
      phoneE164: null,
      source: "web",
      status: player.connected ? "connected" : "disconnected",
      points: player.points,
      lastSeenAt: Date.now(),
      preRegistered: false,
    })
  }
}

export function projectHostPresence(
  state: RosterState,
  ports: RosterPorts,
  input: {
    gameId: string
    seq: number
    phoneInviteOnly: boolean
    answeredIds: ReadonlySet<string>
  },
): HostPresenceSnapshot {
  const { answeredIds } = input
  const playersList: HostPlayerStatus[] = []
  const playersByClientId = new Map<string, Player>()

  // Ensure any player in playerManager that wasn't indexed yet is indexed
  for (const p of ports.players.getAll()) {
    // Match the original Array.find first occurrence, including duplicate identities.
    // This index is rebuilt on every projection so reconnect replacements are current.
    if (!playersByClientId.has(p.clientId)) {
      playersByClientId.set(p.clientId, p)
    }

    ensureRosterPlayer(state, p)
  }

  let connectedNow = 0
  let disconnectedNow = 0
  let notJoinedNow = 0

  for (const entry of state.entries.values()) {
    const livePlayer = entry.clientId
      ? playersByClientId.get(entry.clientId)
      : undefined
    let status: "not_joined" | "connected" | "disconnected" = entry.status

    if (livePlayer) {
      status = livePlayer.connected ? "connected" : "disconnected"
    }

    const points = livePlayer ? livePlayer.points : entry.points
    const answeredCurrentQuestion = livePlayer
      ? answeredIds.has(livePlayer.id)
      : false

    if (status === "connected") {
      connectedNow += 1
    } else if (status === "disconnected") {
      disconnectedNow += 1
    } else {
      notJoinedNow += 1
    }

    playersList.push({
      rosterPlayerId: entry.rosterPlayerId,
      clientId: entry.clientId,
      displayName: livePlayer ? livePlayer.username : entry.displayName,
      phoneE164: entry.phoneE164,
      tableNumber: entry.tableNumber,
      phoneNeedsReview: entry.phoneNeedsReview,
      source: entry.source,
      status,
      timedOut: entry.timedOut,
      points,
      answeredCurrentQuestion,
      lastSeenAt: entry.lastSeenAt,
    })
  }

  return {
    v: 1,
    gameId: input.gameId,
    seq: input.seq,
    phoneInviteOnly: input.phoneInviteOnly,
    registeredTotal: playersList.length,
    connectedNow,
    disconnectedNow,
    notJoinedNow,
    players: playersList,
  }
}
