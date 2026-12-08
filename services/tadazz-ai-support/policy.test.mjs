import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SupportPolicy } from "./policy.mjs"
const p = { verified: true, accountId: "tenant-A", gameId: "quiz-1" }
function fixture(t, config = {}, persist = false) {
  let now = Date.UTC(2026, 11, 7, 12)
  const dir = persist
    ? mkdtempSync(join(tmpdir(), "tadazz-support-test-"))
    : null
  const path = dir ? join(dir, "support.sqlite") : ":memory:"
  const engine = new SupportPolicy(
    path,
    { enabled: true, ...config },
    () => now,
  )
  t.after(() => {
    engine.close()

    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  const e = (principal = p) => ({
    verified: true,
    active: true,
    accountId: principal.accountId,
    gameId: principal.gameId,
    checkedAt: now,
    expiresAt: now + 3600000,
  })
  const admit = ({
    channel = "web",
    principal = p,
    entitlement = e(principal),
    emergencyIncidentId,
  } = {}) =>
    engine.admit({ principal, entitlement, channel, emergencyIncidentId })
  const turn = (
    sessionId,
    eventId,
    {
      intent = "support",
      principal = p,
      entitlement = e(principal),
      inputChars = 20,
      emergencyIncidentId,
    } = {},
  ) =>
    engine.turn({
      principal,
      entitlement,
      sessionId,
      eventId,
      intent,
      inputChars,
      emergencyIncidentId,
    })

  return {
    engine,
    path,
    e,
    admit,
    turn,
    advance: (n) => {
      now += n
    },
    clock: () => now,
  }
}
test("default off and intake remains available", (t) => {
  const f = fixture(t, { enabled: false })
  assert.equal(f.admit().code, "disabled")
  assert.equal(f.admit().humanIntake, true)
})
test("unverified caller denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "voice",
      principal: { ...p, verified: false },
    }).code,
    "verification_required",
  )
})
test("unpaid denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), active: false },
    }).code,
    "verification_required",
  )
})
test("cross-tenant grant denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), accountId: "tenant-B" },
    }).code,
    "verification_required",
  )
})
test("wrong game denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), gameId: "quiz-2" },
    }).code,
    "verification_required",
  )
})
test("expired licence denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), expiresAt: f.clock() },
    }).code,
    "verification_required",
  )
})
test("stale entitlement denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), checkedAt: f.clock() - 15001 },
    }).code,
    "verification_required",
  )
})
test("future-dated entitlement denied", (t) => {
  const f = fixture(t)
  assert.equal(
    f.admit({
      channel: "web",
      principal: p,
      entitlement: { ...f.e(), checkedAt: f.clock() + 1 },
    }).code,
    "verification_required",
  )
})
test("one active account session across channels and games", (t) => {
  const f = fixture(t)
  assert.ok(
    f.admit({
      channel: "voice",
    }).ok,
  )
  assert.equal(
    f.admit({
      channel: "whatsapp",
      principal: { ...p, gameId: "quiz-2" },
    }).code,
    "existing_session",
  )
})
test("capacity enforced before additional AI", (t) => {
  const f = fixture(t, { maxSessions: 1 })
  assert.ok(f.admit().ok)
  assert.equal(
    f.admit({
      channel: "voice",
      principal: { ...p, accountId: "B" },
    }).code,
    "capacity",
  )
})
test("durable reservations across database connections", (t) => {
  const f = fixture(t, {}, true)
  const second = new SupportPolicy(f.path, { enabled: true }, f.clock)
  t.after(() => second.close())
  assert.ok(f.admit().ok)
  assert.equal(
    second.admit({ principal: p, entitlement: f.e(), channel: "voice" }).code,
    "existing_session",
  )
})
test("model turns require correct tenant/game", (t) => {
  const f = fixture(t),
    s = f.admit()
  assert.equal(
    f.turn(s.sessionId, "1", {
      intent: "support",
      principal: { ...p, accountId: "B" },
    }).code,
    "session_closed",
  )
})
test("revoked entitlement cannot continue", (t) => {
  const f = fixture(t),
    s = f.admit()
  assert.equal(
    f.turn(s.sessionId, "1", {
      intent: "support",
      principal: p,
      entitlement: { ...f.e(), active: false },
    }).code,
    "verification_required",
  )
})
test("off-topic twice closes; no model budget spent", (t) => {
  const f = fixture(t),
    s = f.admit()
  assert.equal(
    f.turn(s.sessionId, "1", {
      intent: "general_chat",
    }).code,
    "scope_refusal",
  )
  assert.equal(
    f.turn(s.sessionId, "2", {
      intent: "unknown",
    }).code,
    "off_topic_closed",
  )
  assert.equal(f.turn(s.sessionId, "3").code, "session_closed")
  assert.equal(f.engine.usage("day", "2026-12-07", p.accountId).turns, 0)
})
test("oversized input refused", (t) => {
  const f = fixture(t),
    s = f.admit()
  assert.equal(
    f.turn(s.sessionId, "1", {
      intent: "support",
      principal: p,
      entitlement: f.e(),
      inputChars: 2001,
    }).code,
    "scope_refusal",
  )
})
test("authorized turn idempotence", (t) => {
  const f = fixture(t),
    s = f.admit()
  assert.ok(f.turn(s.sessionId, "1").ok)
  assert.equal(f.turn(s.sessionId, "1").code, "duplicate")
  assert.equal(f.engine.usage("day", "2026-12-07", p.accountId).turns, 1)
})
test("idle expires", (t) => {
  const f = fixture(t),
    s = f.admit()
  f.advance(45000)
  assert.equal(f.turn(s.sessionId, "1").code, "session_closed")
})
test("hard voice deadline bounded by licence expiry", (t) => {
  const f = fixture(t)
  const s = f.admit({
    channel: "voice",
    principal: p,
    entitlement: { ...f.e(), expiresAt: f.clock() + 90000 },
  })
  assert.equal(s.deadline, f.clock() + 90000)
})
test("account limits are not game entitlement mutations", (t) => {
  const f = fixture(t, { textDailySoftTurns: 1 })
  const s = f.admit()
  assert.ok(f.turn(s.sessionId, "1").ok)
  assert.equal(f.turn(s.sessionId, "2").code, "account_soft_limit")
})
test("account voice budget reserves upper bound", (t) => {
  const f = fixture(t)
  const s = f.admit({
    channel: "voice",
  })
  assert.ok(s.ok)
  f.engine.end({ principal: p, sessionId: s.sessionId })
  assert.equal(
    f.admit({
      channel: "voice",
    }).code,
    "existing_session",
  )
  assert.ok(
    f.engine.confirmVoiceEnded({
      principal: p,
      sessionId: s.sessionId,
      providerConfirmed: true,
    }),
  )
  assert.equal(
    f.admit({
      channel: "voice",
    }).code,
    "account_soft_limit",
  )
})
test("global budget reserve protected", (t) => {
  const f = fixture(t, { globalDailyMicroUsd: 1005000 })
  const s = f.admit()
  assert.equal(f.turn(s.sessionId, "1").code, "global_budget")
})
test("P0 incident independent of disabled AI; durable four recipients", (t) => {
  const f = fixture(t, { enabled: false }, true)
  const incident = {
    principal: p,
    severity: "P0",
    code: "join_failure",
    evidence: "suspected_live_failure",
    correlationId: "incident-1",
  }
  const a = f.engine.incident(incident)
  assert.equal(a.queued, 4)
  assert.equal(f.engine.incident(incident).incidentId, a.incidentId)
  assert.equal(
    f.engine.db.prepare("SELECT COUNT(*) AS n FROM alert_outbox").get().n,
    4,
  )
})
test("P0 exception requires a same-scope trusted incident", (t) => {
  const f = fixture(t, { textDailySoftTurns: 1 })
  const s = f.admit()
  assert.ok(f.turn(s.sessionId, "1").ok)
  const i = f.engine.incident({
    principal: p,
    severity: "P0",
    code: "join_failure",
    evidence: "verified",
    correlationId: "trusted-1",
  })
  assert.ok(
    f.turn(s.sessionId, "2", {
      intent: "support",
      principal: p,
      entitlement: f.e(),
      inputChars: 10,
      emergencyIncidentId: i.incidentId,
    }).ok,
  )
})
test("P1 does not unlock P0 capacity", (t) => {
  const f = fixture(t, { textDailySoftTurns: 1 })
  const s = f.admit()
  assert.ok(f.turn(s.sessionId, "1").ok)
  const i = f.engine.incident({
    principal: p,
    severity: "P1",
    code: "save_failure",
    evidence: "verified",
    correlationId: "trusted-2",
  })
  assert.equal(
    f.turn(s.sessionId, "2", {
      intent: "support",
      principal: p,
      entitlement: f.e(),
      inputChars: 10,
      emergencyIncidentId: i.incidentId,
    }).code,
    "account_soft_limit",
  )
})
test("invalid config rejected", () =>
  assert.throws(
    () => new SupportPolicy(":memory:", { globalDailyMicroUsd: 100 }),
  ))
test("voice timeout retains slot pending confirmed provider hangup", (t) => {
  const f = fixture(t),
    s = f.admit({
      channel: "voice",
    })
  f.advance(45000)
  assert.equal(f.engine.pendingVoiceDisconnects()[0].id, s.sessionId)
  assert.equal(
    f.admit({
      channel: "voice",
    }).code,
    "existing_session",
  )
  assert.equal(
    f.engine.confirmVoiceEnded({
      principal: p,
      sessionId: s.sessionId,
      providerConfirmed: false,
    }),
    false,
  )
  assert.ok(
    f.engine.confirmVoiceEnded({
      principal: p,
      sessionId: s.sessionId,
      providerConfirmed: true,
      actualSeconds: 45,
    }),
  )
  assert.ok(
    f.admit({
      channel: "voice",
    }).ok,
  )
})
test("actual verified voice usage releases unused reservation once", (t) => {
  const f = fixture(t),
    s = f.admit({
      channel: "voice",
    })
  assert.ok(
    f.engine.confirmVoiceEnded({
      principal: p,
      sessionId: s.sessionId,
      providerConfirmed: true,
      actualSeconds: 120,
    }),
  )
  assert.equal(
    f.engine.confirmVoiceEnded({
      principal: p,
      sessionId: s.sessionId,
      providerConfirmed: true,
      actualSeconds: 0,
    }),
    false,
  )
  assert.equal(
    f.engine.rollingUsage(86400000, f.clock(), p.accountId).voice,
    120,
  )
  assert.ok(
    f.admit({
      channel: "voice",
    }).ok,
  )
})
test("rolling budget is not reset at midnight", (t) => {
  const f = fixture(t, { textDailySoftTurns: 1 }),
    s = f.admit()
  assert.ok(f.turn(s.sessionId, "1").ok)
  f.engine.end({ principal: p, sessionId: s.sessionId })
  f.advance(12 * 3600000 + 1)
  const next = f.admit()
  assert.ok(next.ok)
  assert.equal(f.turn(next.sessionId, "2").code, "account_soft_limit")
})
