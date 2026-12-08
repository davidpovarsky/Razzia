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
  readAccount: async () => ({ verified: true }),
  ownsSavedQuiz: async () => true,
  readBillingSnapshot: async () => ({ enabled: true, grants: [g] }),
  hasNonrevokedPurchase: async () => true,
  clock: () => now,
}
const check = (changes) => readSupportEntitlement({ ...args, ...changes })
const snapshot = (grant) => async () => ({ enabled: true, grants: [grant] })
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
    (await check({ ownsSavedQuiz: async () => false })).reason,
    "not_authorized",
  ))
test("account disabled denies support tools", async () =>
  assert.equal(
    (await check({ readAccount: async () => null })).reason,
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
    (await check({ hasNonrevokedPurchase: async () => false })).active,
    false,
  ))
test("authority outage keeps human intake but never grants access", async () => {
  const r = await check({
    readBillingSnapshot: async () => {
      throw Error("database down")
    },
  })
  assert.equal(r.reason, "authority_unavailable")
  assert.equal(r.humanIntake, true)
})
