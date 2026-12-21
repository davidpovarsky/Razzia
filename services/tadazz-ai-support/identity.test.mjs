import { test } from "node:test"
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { SupportIdentity } from "./identity.mjs"
const principal = { verified: true, accountId: "a", gameId: "g" }
const now = Date.UTC(2026, 11, 7, 12)
function f(t) {
  let ts = now
  const i = new SupportIdentity(":memory:", randomBytes(32), () => ts)
  t.after(() => i.close())
  const entitlement = () => ({
    verified: true,
    active: true,
    accountId: "a",
    gameId: "g",
    checkedAt: ts,
    expiresAt: ts + 86400000 * 2,
  })
  const issue = (channel = "voice", p = principal, e = entitlement()) =>
    i.issue({ channel, principal: p, entitlement: e })
  const redeem = (
    code,
    { channel = "voice", actor = "line-1", providerAuthenticated = true } = {},
  ) => i.redeem({ channel, code, actor, providerAuthenticated })

  return {
    i,
    issue,
    redeem,
    advance: (n) => {
      ts += n

      return ts
    },
    entitlement,
  }
}
test("no weak pepper", () =>
  assert.throws(() => new SupportIdentity(":memory:", Buffer.alloc(8))))
test("no token for unverified user or inactive licence", (t) => {
  const x = f(t)
  assert.equal(x.issue("voice", { ...principal, verified: false }).ok, false)
  assert.equal(
    x.issue("voice", principal, { ...x.entitlement(), active: false }).ok,
    false,
  )
})
test("wrong tenant rejected", (t) => {
  const x = f(t)
  assert.equal(
    x.issue("voice", principal, { ...x.entitlement(), accountId: "b" }).ok,
    false,
  )
})
test("phone DTMF code is one time; stored digest only", (t) => {
  const x = f(t),
    c = x.issue()
  assert.match(c.code, /^\d{10}$/)
  assert.notEqual(
    x.i.db.prepare("SELECT digest FROM support_codes").get().digest,
    c.code,
  )
  assert.deepEqual(x.redeem(c.code).principal, principal)
  assert.equal(x.redeem(c.code).ok, false)
})
test("provider validation required", (t) => {
  const x = f(t),
    c = x.issue()
  assert.equal(
    x.redeem(c.code, {
      channel: "voice",
      actor: "line-1",
      providerAuthenticated: false,
    }).ok,
    false,
  )
  assert.equal(x.redeem(c.code).ok, true)
})
test("new code revokes earlier code", (t) => {
  const x = f(t),
    old = x.issue(),
    next = x.issue()
  assert.equal(x.redeem(old.code).ok, false)
  assert.equal(x.redeem(next.code).ok, true)
})
test("wrong channel cannot redeem", (t) => {
  const x = f(t),
    c = x.issue("whatsapp")
  assert.equal(
    x.redeem(c.code, {
      channel: "web",
    }).ok,
    false,
  )
  assert.equal(
    x.redeem(c.code, {
      channel: "whatsapp",
    }).ok,
    true,
  )
})
test("web and WhatsApp links expire after ten minutes", (t) => {
  const x = f(t),
    c = x.issue("whatsapp")
  x.advance(600000)
  assert.equal(
    x.redeem(c.code, {
      channel: "whatsapp",
    }).ok,
    false,
  )
})
test("code cannot outlast paid licence", (t) => {
  const x = f(t),
    c = x.issue("voice", principal, {
      ...x.entitlement(),
      expiresAt: now + 120000,
    })
  assert.equal(c.expires, now + 120000)
  x.advance(120000)
  assert.equal(x.redeem(c.code).ok, false)
})
test("three failed attempts and human fallback", (t) => {
  const x = f(t),
    c = x.issue()
  for (let n = 0; n < 3; n += 1) {
    assert.equal(x.redeem("invalid").ok, false)
  }
  assert.equal(x.redeem(c.code).humanIntake, true)
  assert.equal(
    x.redeem(c.code, {
      channel: "voice",
      actor: "line-2",
    }).ok,
    true,
  )
})
test("issuance flood limit", (t) => {
  const x = f(t)
  for (let n = 0; n < 5; n += 1) {
    assert.equal(x.issue().ok, true)
  }
  assert.equal(x.issue().ok, false)
})
