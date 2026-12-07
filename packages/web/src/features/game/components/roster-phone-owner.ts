import {
  normalizePhoneE164,
  type HostPlayerStatus,
} from "@razzia/extensions/core"

/** A normalized phone belongs to at most one roster row. Never match the row being edited. */
export function findRosterPhoneOwner(
  players: readonly HostPlayerStatus[],
  phone: string,
  editingId: string | null,
): HostPlayerStatus | undefined {
  const normalized = normalizePhoneE164(phone)

  if (!normalized) {
    return undefined
  }

  return players.find(
    (player) =>
      player.rosterPlayerId !== editingId &&
      normalizePhoneE164(player.phoneE164) === normalized,
  )
}
