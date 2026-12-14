import { afterEach, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { ActivityStore } from "./activity-store"

type PendingEvent = Parameters<ActivityStore["enqueue"]>[0]

const NOW = Date.parse("2026-12-07T00:00:00.000Z")
const directories: string[] = []
const stores: ActivityStore[] = []
const readers: DatabaseSync[] = []
const ENQUEUE_SQL = [
  "SELECT erased_through FROM activity_erasure WHERE subject_digest=?",
  `SELECT 1 AS found FROM activity_events WHERE event_id=? OR (name=? AND coalesce(tenant_id,'')=? AND dedup_key=?)
        UNION ALL SELECT 1 FROM activity_outbox WHERE event_id=? OR (name=? AND coalesce(tenant_id,'')=? AND dedup_key=?) LIMIT 1`,
  "SELECT count(*) AS n FROM activity_outbox",
  "INSERT INTO activity_outbox(event_id,name,tenant_id,dedup_key,accepted_at,next_attempt_at,payload) VALUES(?,?,?,?,?,?,?)",
  "INSERT INTO activity_metrics(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
] as const

function event(patch: Partial<PendingEvent> = {}): PendingEvent {
  return {
    schemaVersion: 1,
    eventId: randomUUID(),
    name: "auth.login",
    occurredAt: new Date(NOW).toISOString(),
    source: "server",
    evidence: "server_confirmed",
    outcome: "success",
    tenantId: "tql-enqueue-statements",
    accountId: randomUUID(),
    clientId: null,
    quizId: null,
    roomId: null,
    sessionId: null,
    correlationId: null,
    actorClass: "automated_test",
    environment: "test",
    appVersion: "test",
    mode: null,
    countryCode: null,
    countrySource: "unknown",
    device: "unknown",
    browser: "unknown",
    metadata: {},
    ...patch,
  }
}

function file() {
  const directory = mkdtempSync(join(tmpdir(), "tql-enqueue-statements-"))
  directories.push(directory)

  return join(directory, "activity.sqlite")
}

function open(
  path = file(),
  options: ConstructorParameters<typeof ActivityStore>[1] = {},
) {
  const store = new ActivityStore(path, { now: () => NOW, ...options })
  stores.push(store)

  return store
}

function reader(store: ActivityStore) {
  const database = new DatabaseSync(store.path, { readOnly: true })
  readers.push(database)

  return database
}

afterEach(() => {
  vi.restoreAllMocks()

  for (const database of readers.splice(0)) {
    database.close()
  }

  for (const store of stores.splice(0)) {
    store.close()
  }

  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("ActivityStore enqueue statement lifetime", () => {
  it("prepares five enqueue statements once while every accepted event is independently committed", () => {
    const store = open()
    const independent = reader(store)
    const prepare = vi.spyOn(store.db, "prepare")
    const exec = vi.spyOn(store.db, "exec")

    expect(store.db.prepare("PRAGMA journal_mode").get()).toEqual({
      journal_mode: "wal",
    })
    expect(store.db.prepare("PRAGMA synchronous").get()).toEqual({
      synchronous: 2,
    })

    for (let index = 0; index < 32; index += 1) {
      const input = event({ dedupKey: `enqueue:${String(index)}` })
      expect(store.enqueue(input)).toEqual({
        accepted: true,
        duplicate: false,
        retryable: false,
        eventId: input.eventId,
      })
      expect(
        independent
          .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
          .get(input.eventId),
      ).toEqual({ payload: JSON.stringify(input) })
    }

    expect(
      ENQUEUE_SQL.map(
        (sql) => prepare.mock.calls.filter(([actual]) => actual === sql).length,
      ),
    ).toEqual([1, 1, 1, 1, 1])

    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(
      Array.from({ length: 32 }, () => ["BEGIN IMMEDIATE", "COMMIT"]).flat(),
    )
    expect(
      independent.prepare("SELECT count(*) AS n FROM activity_outbox").get(),
    ).toEqual({ n: 32 })
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='accepted'")
        .get(),
    ).toEqual({ value: 32 })
  })

  it("reruns cached privacy, duplicate and queue queries against changed rows and parameters", () => {
    const store = open(undefined, { maxPending: 2 })
    const independent = reader(store)
    const first = event({ accountId: "erased-account", dedupKey: "first" })
    const second = event({ accountId: "retained-account", dedupKey: "second" })
    const third = event({ accountId: "next-account", dedupKey: "third" })

    expect(store.enqueue(first)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(store.enqueue({ ...first, eventId: randomUUID() })).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(store.enqueue(second)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(store.enqueue(third)).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "queue_full",
    })

    expect(
      store.eraseSubject("tql-enqueue-statements", {
        accountId: "erased-account",
      }),
    ).toBe(0)
    expect(store.enqueue({ ...first, eventId: randomUUID() })).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(store.enqueue(third)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(
      new Set(
        independent
          .prepare("SELECT event_id FROM activity_outbox")
          .all()
          .map((row) => row.event_id),
      ),
    ).toEqual(new Set([second.eventId, third.eventId]))
  })

  it("uses fresh statements after close and reopen while preserving undrained events", () => {
    const first = open()
    const original = event()
    expect(first.enqueue(original).accepted).toBe(true)
    first.close()
    first.close()
    expect(first.enqueue(event())).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    expect(() => first.db.prepare("SELECT 1")).toThrow()

    const reopened = open(first.path)
    const prepare = vi.spyOn(reopened.db, "prepare")
    const next = event()
    expect(reopened.enqueue(next).accepted).toBe(true)

    expect(
      ENQUEUE_SQL.map(
        (sql) => prepare.mock.calls.filter(([actual]) => actual === sql).length,
      ),
    ).toEqual([1, 1, 1, 1, 1])

    const independent = reader(reopened)
    expect(
      new Set(
        independent
          .prepare("SELECT event_id FROM activity_outbox")
          .all()
          .map((row) => row.event_id),
      ),
    ).toEqual(new Set([original.eventId, next.eventId]))
    expect(reopened.drain()).toBe(2)
    expect(reopened.drain()).toBe(0)
    expect(
      new Set(
        independent
          .prepare("SELECT event_id FROM activity_events")
          .all()
          .map((row) => row.event_id),
      ),
    ).toEqual(new Set([original.eventId, next.eventId]))
  })

  it("does not cache a failed preparation and rolls back before a successful retry", () => {
    const store = open()
    const independent = reader(store)
    const realPrepare = store.db.prepare.bind(store.db)
    let fail = true
    const prepare = vi.spyOn(store.db, "prepare").mockImplementation((sql) => {
      if (fail && sql === "SELECT count(*) AS n FROM activity_outbox") {
        fail = false
        throw new Error("isolated enqueue prepare failure")
      }

      return realPrepare(sql)
    })
    const exec = vi.spyOn(store.db, "exec")
    const input = event()

    expect(store.enqueue(input)).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    expect(
      independent.prepare("SELECT count(*) AS n FROM activity_outbox").get(),
    ).toEqual({ n: 0 })
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(
      prepare.mock.calls.filter(
        ([sql]) => sql === "SELECT count(*) AS n FROM activity_outbox",
      ),
    ).toHaveLength(2)
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual([
      "BEGIN IMMEDIATE",
      "ROLLBACK",
      "BEGIN IMMEDIATE",
      "COMMIT",
    ])
    expect(
      independent
        .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
        .get(input.eventId),
    ).toEqual({ payload: JSON.stringify(input) })
  })

  it("recovers a warm insert statement after an actual SQLite trigger abort", () => {
    const store = open()
    const independent = reader(store)
    const warmup = event()
    expect(store.enqueue(warmup).accepted).toBe(true)
    store.db.exec(
      "CREATE TRIGGER reject_enqueue BEFORE INSERT ON activity_outbox BEGIN SELECT RAISE(ABORT,'isolated enqueue insert failure'); END",
    )
    const input = event()
    expect(store.enqueue(input)).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    expect(
      independent.prepare("SELECT count(*) AS n FROM activity_outbox").get(),
    ).toEqual({ n: 1 })
    store.db.exec("DROP TRIGGER reject_enqueue")
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(
      independent.prepare("SELECT count(*) AS n FROM activity_outbox").get(),
    ).toEqual({ n: 2 })
  })

  it("rolls back a warm metric failure and retries with fresh counters", () => {
    const store = open()
    const independent = reader(store)
    expect(store.enqueue(event()).accepted).toBe(true)
    store.db.exec(
      "CREATE TRIGGER reject_activity_metric BEFORE UPDATE OF value ON activity_metrics WHEN OLD.key='accepted' BEGIN SELECT RAISE(ABORT,'isolated metric failure'); END",
    )
    const input = event()

    expect(store.enqueue(input)).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    expect(
      independent
        .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
        .get(input.eventId),
    ).toBeUndefined()
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='accepted'")
        .get(),
    ).toEqual({ value: 1 })

    store.db.exec("DROP TRIGGER reject_activity_metric")
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(
      independent
        .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
        .get(input.eventId),
    ).toEqual({ payload: JSON.stringify(input) })
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='accepted'")
        .get(),
    ).toEqual({ value: 2 })
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='duplicate'")
        .get(),
    ).toEqual({ value: 1 })
    expect(
      independent.prepare("SELECT count(*) AS n FROM activity_outbox").get(),
    ).toEqual({ n: 2 })
  })

  it("never exposes an uncommitted row after a warm statement's commit fails", () => {
    const store = open()
    const independent = reader(store)
    const warmup = event()
    expect(store.enqueue(warmup).accepted).toBe(true)
    const realExec = store.db.exec.bind(store.db)
    let fail = true
    const exec = vi.spyOn(store.db, "exec").mockImplementation((sql) => {
      if (fail && sql === "COMMIT") {
        fail = false
        throw new Error("isolated enqueue commit failure")
      }

      return realExec(sql)
    })
    const input = event()
    expect(store.enqueue(input)).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    expect(
      independent
        .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
        .get(input.eventId),
    ).toBeUndefined()
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='accepted'")
        .get(),
    ).toEqual({ value: 1 })
    expect(store.enqueue(input)).toMatchObject({
      accepted: true,
      duplicate: false,
    })
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual([
      "BEGIN IMMEDIATE",
      "COMMIT",
      "ROLLBACK",
      "BEGIN IMMEDIATE",
      "COMMIT",
    ])
    expect(
      independent
        .prepare("SELECT payload FROM activity_outbox WHERE event_id=?")
        .get(input.eventId),
    ).toEqual({ payload: JSON.stringify(input) })
    expect(
      independent
        .prepare("SELECT value FROM activity_metrics WHERE key='accepted'")
        .get(),
    ).toEqual({ value: 2 })
  })
})
