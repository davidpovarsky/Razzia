import type { GamePresentationMode } from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
  type CommonStatusDataMap,
} from "@razzia/common/types/game/status"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"

/** Unknown/modern connections wait for the current room's authoritative snapshot. */
export function playerResultSnapshotReady(
  mode: GamePresentationMode | null,
  gameId: string | null,
  state: ExtensionStateEnvelope | null,
) {
  return mode === "legacy" || Boolean(state && state.gameId === gameId)
}

/** Do not disclose a result delta in the player header before its reveal clock. */
export function reconnectPlayerBeforeResult(
  mode: GamePresentationMode,
  status: { name: Status; data: StatusDataMap[Status] },
  player: { username: string; points: number },
) {
  if (mode !== "extensions" || status.name !== STATUS.SHOW_RESULT) {
    return player
  }

  const result = status.data as CommonStatusDataMap["SHOW_RESULT"]

  return { ...player, points: result.myPoints - result.points }
}
