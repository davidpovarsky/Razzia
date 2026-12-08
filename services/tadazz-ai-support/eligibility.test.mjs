import { test } from "node:test"
import assert from "node:assert/strict"
import { readSupportEntitlement } from "./eligibility.mjs"
const now = Date.UTC(2026, 11, 7, 12),
  p = { verified: true, accountId: "a", gameId: "q" }
const g = {
  id: "paid",
  tenantId: "a",
  sourceQuizId: "q",
  planId: "single-20",
  revoked: 0,
  targetGame: null,
  startsAt: now - 1,
  expiresAt: now + 3600000,
}
const args = {
  principal: p,
  readAccount: () => Promise.try(() => ({ verified: true })),
  ownsSavedQuiz: () => Promise.try(() => true),
  readBillingSnapshot: () =>
    Promise.try(() => ({ enabled: true, grants: [g] })),
  hasNonrevokedPurchase: () => Promise.try(() => true),
  clock: () => now,
}
const check = (changes) => readSupportEntitlement({ ...args, ...changes })
const snapshot = (grant) => () =>
  Promise.try(() => ({ enabled: true, grants: [grant] }))
test("active paid saved quiz supported before launching room", async () =>
  assert.deepEqual(await check({}), {
    verified: true,
    active: true,
    accountId: "a",
    gameId: "q",
    checkedAt: now,
    expiresAt: g.expiresAt,
  }))
test("actual scoped ownership required", async () =>
  assert.equal(
    (await check({ ownsSavedQuiz: () => Promise.try(() => false) })).reason,
    "not_authorized",
  ))
test("account disabled denies support tools", async () =>
  assert.equal(
    (await check({ readAccount: () => Promise.try(() => null) })).reason,
    "not_authorized",
  ))
test("unassigned/wrong game not paid support", async () =>
  assert.equal(
    (
      await check({
        readBillingSnapshot: snapshot({ ...g, sourceQuizId: null }),
      })
    ).active,
    false,
  ))
test("cross tenant grant rejected", async () =>
  assert.equal(
    (await check({ readBillingSnapshot: snapshot({ ...g, tenantId: "b" }) }))
      .active,
    false,
  ))
test("expired or revoked grants denied", async () => {
  assert.equal(
    (await check({ readBillingSnapshot: snapshot({ ...g, expiresAt: now }) }))
      .active,
    false,
  )
  assert.equal(
    (await check({ readBillingSnapshot: snapshot({ ...g, revoked: 1 }) }))
      .active,
    false,
  )
})
test("grant without purchase evidence is not paid support", async () =>
  assert.equal(
    (await check({ hasNonrevokedPurchase: () => Promise.try(() => false) }))
      .active,
    false,
  ))
test("authority outage keeps human intake but never grants access", async () => {
  const r = await check({
    readBillingSnapshot: () =>
      Promise.try(() => {
        throw Error("database down")
      }),
  })
  assert.equal(r.reason, "authority_unavailable")
  assert.equal(r.humanIntake, true)
})

test("paid grant lookup is serial, expiry-ordered and stops at first verified purchase", async () => {
  const queried = []
  let pending = 0
  let peak = 0
  const grants = [
    { ...g, id: "unused", expiresAt: now + 1000 },
    { ...g, id: "accepted", expiresAt: now + 2000 },
    { ...g, id: "revoked-purchase", expiresAt: now + 3000 },
  ]
  const result = await check({
    readBillingSnapshot: () => Promise.resolve({ enabled: true, grants }),
    hasNonrevokedPurchase: async (account, grantId) => {
      assert.equal(account, "a")
      queried.push(grantId)
      pending += 1
      peak = Math.max(peak, pending)
      await new Promise((resolve) => {
        setImmediate(resolve)
      })
      pending -= 1

      return grantId === "accepted"
    },
  })
  assert.deepEqual(queried, ["revoked-purchase", "accepted"])
  assert.equal(peak, 1)
  assert.equal(pending, 0)
  assert.equal(result.active, true)
  assert.equal(result.expiresAt, now + 2000)
})

test("a delayed purchase lookup cannot authorize after snapshot freshness expires", async () => {
  let current = now
  const result = await check({
    clock: () => current,
    hasNonrevokedPurchase: () => {
      current = now + 15001

      return Promise.resolve(true)
    },
  })
  assert.equal(result.active, false)
  assert.equal(result.reason, "stale")
  assert.equal(result.humanIntake, true)
})

test("a rejected later purchase lookup denies access and does not query remaining grants", async () => {
  const queried = []
  const grants = [
    { ...g, id: "first", expiresAt: now + 3000 },
    { ...g, id: "unavailable", expiresAt: now + 2000 },
    { ...g, id: "must-not-run", expiresAt: now + 1000 },
  ]
  const result = await check({
    readBillingSnapshot: () => Promise.resolve({ enabled: true, grants }),
    hasNonrevokedPurchase: (account, grantId) => {
      assert.equal(account, "a")
      queried.push(grantId)

      return grantId === "first"
        ? Promise.resolve(false)
        : Promise.reject(Error("authority unavailable"))
    },
  })
  assert.deepEqual(queried, ["first", "unavailable"])
  assert.equal(result.active, false)
  assert.equal(result.reason, "authority_unavailable")
  assert.equal(result.humanIntake, true)
})
