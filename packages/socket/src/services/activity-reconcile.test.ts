import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import type { ActivityFilters } from "@razzia/common/types/activity"
import {
  AccountActivityReconciler,
  stopAccountActivityReconciliation,
} from "./activity-reconcile"
import {
  getActivityStore,
  recordActivity,
  stopActivity,
  flushActivity,
} from "./activity-runtime"
let source: DatabaseSync | undefined = undefined,
  dir = "",
  at = 0
const filters = (): ActivityFilters => ({
  from: new Date(Date.now() - 86400000).toISOString(),
  to: new Date(Date.now() + 10000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 100,
})
beforeEach(() => {
  stopActivity()
  dir = mkdtempSync(join(tmpdir(), "activity-history-"))
  at = Date.now() - 10000
  vi.stubEnv("CONFIG_PATH", dir)
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACTIVITY_HMAC_KEY", "history-fixture-key-".repeat(3))
  source = new DatabaseSync(":memory:")
  fixtureSource().exec(
    `CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT,created_at INTEGER);CREATE TABLE managed_clients(id TEXT PRIMARY KEY,owner_id TEXT,name TEXT);CREATE TABLE managed_client_games(client_id TEXT,quiz_id TEXT,assigned_at INTEGER,PRIMARY KEY(client_id,quiz_id));CREATE TABLE managed_client_sessions(digest TEXT PRIMARY KEY,client_id TEXT,created_at INTEGER,expires_at INTEGER);`,
  )
})
afterEach(() => {
  stopAccountActivityReconciliation()
  stopActivity()
  fixtureSource().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})
function account(id = "owner-a", createdAt = at) {
  fixtureSource()
    .prepare("INSERT INTO accounts VALUES(?,?,?)")
    .run(id, `${id}@example.invalid`, createdAt)
}
function client() {
  fixtureSource()
    .prepare(
      "INSERT INTO managed_clients VALUES('client-a','owner-a','Private human name')",
    )
    .run()
  fixtureSource()
    .prepare("INSERT INTO managed_client_games VALUES('client-a','quiz-a',?)")
    .run(at)
  fixtureSource()
    .prepare(
      "INSERT INTO managed_client_sessions VALUES('raw-private-session-digest','client-a',?,?)",
    )
    .run(at, at + 86400000)
}
const events = () => {
  flushActivity()

  return getActivityStore()!.events(filters()).items
}
describe("authoritative account history reconciliation", () => {
  it("uses real recorded timestamps/provenance, never invents login, code redemption, country or human identity", () => {
    account()
    client()
    const target = getActivityStore()!
    expect(
      new AccountActivityReconciler(fixtureSource(), target).reconcile(),
    ).toBe(3)
    const rows = events()
    expect(rows.map((e) => e.name).sort()).toEqual([
      "auth.signup",
      "client.game.assigned",
      "client.session.recorded",
    ])
    expect(
      rows.every(
        (e) =>
          e.source === "backfill" &&
          e.evidence === "historical_source" &&
          e.actorClass === "unknown",
      ),
    ).toBe(true)
    expect(
      rows.every(
        (e) =>
          e.occurredAt === new Date(at).toISOString() &&
          e.countryCode === null &&
          e.device === "unknown",
      ),
    ).toBe(true)
    const session = rows.find((e) => e.name === "client.session.recorded")!
    expect(session.outcome).toBe("observed")
    expect(session.sessionId).toMatch(/^[a-f0-9]{64}$/u)
    expect(JSON.stringify(rows)).not.toMatch(
      /raw-private-session-digest|Private human name|example.invalid/u,
    )
  })
  it("preserves explicit fixture/staff classification but marks other legacy records unknown", () => {
    account()
    account("staff-a")
    vi.stubEnv("TADAZZ_ACTIVITY_STAFF_ACCOUNTS", "staff-a")
    new AccountActivityReconciler(
      fixtureSource(),
      getActivityStore()!,
    ).reconcile()
    expect(events().find((e) => e.accountId === "staff-a")?.actorClass).toBe(
      "staff",
    )
    expect(events().find((e) => e.accountId === "owner-a")?.actorClass).toBe(
      "unknown",
    )
  })
  it("persists accepted cursors across restarts and recovers post-collection account/assignment commits", () => {
    account()
    const target = getActivityStore()!,
      first = new AccountActivityReconciler(fixtureSource(), target)
    expect(first.reconcile()).toBe(1)
    stopActivity()
    const resumed = getActivityStore()!,
      second = new AccountActivityReconciler(fixtureSource(), resumed)
    expect(second.reconcile()).toBe(0)
    const future = Date.now() + 1
    account("new-owner", future)
    expect(second.reconcile()).toBe(1)
    expect(events().find((e) => e.accountId === "new-owner")?.actorClass).toBe(
      "customer",
    )
  })
  it("advances only after durable acceptance and deduplicates native signup/assignment keys", () => {
    account()
    client()
    const target = getActivityStore()!
    const blocked = new AccountActivityReconciler(
      fixtureSource(),
      target,
      () => ({
        accepted: false,
        retryable: true,
        reason: "storage_unavailable",
      }),
    )
    expect(blocked.reconcile()).toBe(0)
    expect(
      target.db
        .prepare(
          "SELECT * FROM activity_meta WHERE key='account_reconcile.v1.accounts'",
        )
        .get(),
    ).toBeUndefined()
    recordActivity({
      name: "auth.signup",
      accountId: "owner-a",
      outcome: "success",
      dedupKey: "signup:owner-a",
      metadata: { provenance: "accounts" },
    })
    recordActivity({
      name: "client.game.assigned",
      accountId: "owner-a",
      clientId: "client-a",
      quizId: "quiz-a",
      outcome: "success",
      dedupKey: `assignment:client-a:quiz-a:${at}`,
      metadata: { provenance: "managed_client_games" },
    })
    expect(
      new AccountActivityReconciler(fixtureSource(), target).reconcile(),
    ).toBe(3)
    expect(events()).toHaveLength(3)
  })
  it("keeps erased historical client records erased after cursor replay/restart", () => {
    account()
    client()
    const target = getActivityStore()!
    new AccountActivityReconciler(fixtureSource(), target).reconcile()
    events()
    expect(target.eraseSubject("owner-a", { clientId: "client-a" })).toBe(2)
    target.db
      .prepare(
        "DELETE FROM activity_meta WHERE key LIKE 'account_reconcile.v1.%'",
      )
      .run()
    stopActivity()
    const resumed = getActivityStore()!
    new AccountActivityReconciler(fixtureSource(), resumed).reconcile()
    expect(events().some((e) => e.clientId === "client-a")).toBe(false)
    expect(
      resumed.db
        .prepare(
          "SELECT value FROM activity_meta WHERE key='account_reconcile.v1.sessions'",
        )
        .get(),
    ).toBeDefined()
  })
  it("does not use expiry as creation or expose digests when the HMAC key is unavailable", () => {
    account()
    client()
    fixtureSource()
      .prepare("UPDATE managed_client_sessions SET created_at=0")
      .run()
    new AccountActivityReconciler(
      fixtureSource(),
      getActivityStore()!,
    ).reconcile()
    expect(events().some((e) => e.name === "client.session.recorded")).toBe(
      false,
    )
    fixtureSource()
      .prepare("UPDATE managed_client_sessions SET created_at=?")
      .run(at)
    vi.stubEnv("TADAZZ_ACTIVITY_HMAC_KEY", "")
    new AccountActivityReconciler(
      fixtureSource(),
      getActivityStore()!,
    ).reconcile()
    expect(events().some((e) => e.name === "client.session.recorded")).toBe(
      false,
    )
  })
  it("imports only baseline sessions and never double-counts native post-collection redemptions", () => {
    account()
    client()
    const target = getActivityStore()!
    const cutoff = Date.parse(
      (
        target.db
          .prepare(
            "SELECT value FROM activity_meta WHERE key='collection_started_at'",
          )
          .get() as {
          value: string
        }
      ).value,
    )
    fixtureSource()
      .prepare(
        "INSERT INTO managed_client_sessions VALUES('new-live-session-digest','client-a',?,?)",
      )
      .run(cutoff, cutoff + 86400000)
    recordActivity({
      name: "client.code.redeemed",
      tenantId: "owner-a",
      clientId: "client-a",
      sessionId: "e".repeat(64),
      actorClass: "customer",
      outcome: "success",
      metadata: { method: "code" },
    })
    new AccountActivityReconciler(fixtureSource(), target).reconcile()
    events()
    expect(target.overview(filters()).uniqueSessions).toBe(2)
    expect(
      events().filter((e) => e.name === "client.session.recorded"),
    ).toHaveLength(1)
    stopActivity()
    const resumed = getActivityStore()!
    expect(
      new AccountActivityReconciler(fixtureSource(), resumed).reconcile(),
    ).toBe(0)
    expect(
      events().filter((e) => e.name === "client.session.recorded"),
    ).toHaveLength(1)
    expect(resumed.overview(filters()).uniqueSessions).toBe(2)
  })
  it("exposes unresolved reconciliation failure and clears the alert after a later successful pass", () => {
    const target = getActivityStore()!
    const set = target.db.prepare(
      "INSERT INTO activity_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    const failure = new Date(Date.now()).toISOString(),
      before = new Date(Date.now() - 10000).toISOString(),
      after = new Date(Date.now() + 10000).toISOString()
    set.run("account_reconcile.last_success_at", before)
    set.run("account_reconcile.last_failure_at", failure)
    expect(target.health(filters()).alerts).toContainEqual({
      code: "account_reconciliation_failed",
      severity: "warning",
      since: failure,
    })
    expect(target.health(filters()).status).toBe("degraded")
    set.run("account_reconcile.last_success_at", after)
    expect(
      target
        .health(filters())
        .alerts.some((alert) => alert.code === "account_reconciliation_failed"),
    ).toBe(false)
  })
})

function fixtureSource(): DatabaseSync {
  if (source === undefined) {
    throw new Error("Test fixture has not been initialized")
  }

  return source
}
