import { describe, expect, it } from "vitest"
import { STATUS } from "@razzia/common/types/game/status"
import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import {
  playerResultSnapshotReady,
  reconnectPlayerBeforeResult,
} from "./player-presentation"

const state: ExtensionStateEnvelope = {
  v: 1,
  gameId: "current-room",
  epoch: 1,
  seq: 2,
  phase: "responses",
  startedAt: 1000,
  extras: {},
}
describe("player result snapshot admission", () => {
  it("holds an unknown or modern result until the current room envelope arrives", () => {
    expect(playerResultSnapshotReady(null, "current-room", null)).toBe(false)
    expect(playerResultSnapshotReady("extensions", "current-room", null)).toBe(
      false,
    )
    expect(playerResultSnapshotReady("extensions", "another-room", state)).toBe(
      false,
    )
    expect(playerResultSnapshotReady("extensions", "current-room", state)).toBe(
      true,
    )
  })
  it("preserves explicit legacy servers without an extension session", () => {
    expect(playerResultSnapshotReady("legacy", "current-room", null)).toBe(true)
  })
  it.each([250, -100])(
    "retains the previous score while the restored verdict delta %s is embargoed",
    (points) => {
      const player = {
        username: "Synthetic participant",
        points: 1000 + points,
      }
      const status = {
        name: STATUS.SHOW_RESULT,
        data: {
          correct: points > 0,
          message: "game:correct",
          points,
          myPoints: player.points,
          rank: 1,
          aheadOfMe: null,
        },
      }
      expect(reconnectPlayerBeforeResult("extensions", status, player)).toEqual(
        { ...player, points: 1000 },
      )
      expect(reconnectPlayerBeforeResult("legacy", status, player)).toBe(player)
    },
  )
})
