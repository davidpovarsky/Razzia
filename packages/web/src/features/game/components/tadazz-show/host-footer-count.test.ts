import { expect, it } from "vitest"
import { hostFooterCount } from "./host-footer-count"

const presence = { gameId: "active", connectedNow: 3, registeredTotal: 4 }

it("keeps the registered denominator during a live disconnect", () => {
  expect(hostFooterCount(true, "active", presence)).toEqual({
    connected: 3,
    registered: 4,
  })
  expect(
    hostFooterCount(true, "active", { ...presence, connectedNow: 2 }),
  ).toEqual({ connected: 2, registered: 4 })
})

it("omits private totals for public displays, presentation and stale rooms", () => {
  expect(hostFooterCount(false, "active", presence)).toBeUndefined()
  expect(hostFooterCount(true, "another", presence)).toBeUndefined()
  expect(hostFooterCount(true, "active", null)).toBeUndefined()
})
