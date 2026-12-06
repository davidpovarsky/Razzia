import { describe, expect, it } from "vitest"
import type { HostPlayerStatus } from "@razzia/extensions/core"
import { findRosterPhoneOwner } from "./roster-phone-owner"

const player: HostPlayerStatus = {
  rosterPlayerId: "existing",
  clientId: null,
  displayName: "Player",
  phoneE164: "+447700900001",
  source: "phone",
  status: "not_joined",
  points: 0,
  answeredCurrentQuestion: false,
}
describe("manual roster phone conflict", () => {
  it("matches a UK local number and international format", () => {
    expect(findRosterPhoneOwner([player], "07700 900001", null)).toBe(player)
    expect(findRosterPhoneOwner([player], "+44 7700 900001", "other")).toBe(
      player,
    )
  })
  it("does not block saving the same row or invalid/blank inputs", () => {
    expect(
      findRosterPhoneOwner([player], "07700 900001", "existing"),
    ).toBeUndefined()
    expect(findRosterPhoneOwner([player], "", null)).toBeUndefined()
    expect(findRosterPhoneOwner([player], "bad", null)).toBeUndefined()
  })
})
