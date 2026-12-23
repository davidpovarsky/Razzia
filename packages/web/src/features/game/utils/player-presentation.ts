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
  return mode === "legacy" || state?.gameId === gameId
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

/**
 * Bring the phone score up to date when a result is left, even if its screen
 * was never drawn: fast games move on before the reveal, and the end screen
 * then said "0 pts".
 */
export function playerAfterResult<T extends { points?: number }>(
  previous: { name: Status; data: unknown } | null,
  next: Status,
  player: T | null,
): T | null {
  if (
    !player ||
    previous?.name !== STATUS.SHOW_RESULT ||
    next === STATUS.SHOW_RESULT
  ) {
    return player
  }

  const { myPoints } = previous.data as CommonStatusDataMap["SHOW_RESULT"]

  return { ...player, points: myPoints }
}
