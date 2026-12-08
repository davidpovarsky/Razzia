import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { ActivityEvent } from "@razzia/common/types/activity"
import { ActivityStore } from "./activity-store"

const directories: string[] = []
const stores: ActivityStore[] = []
const now = Date.parse("2026-12-07T00:00:00.000Z")
function event(): Omit<ActivityEvent, "sequence" | "receivedAt"> {
  return {
    schemaVersion: 1,
    eventId: randomUUID(),
    name: "auth.login",
    occurredAt: new Date(now).toISOString(),
    source: "server",
    evidence: "server_confirmed",
    outcome: "success",
    tenantId: "tql-test",
    accountId: "tql-test",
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
  }
}
function open(path?: string, clock = () => now) {
  let databasePath = path

  if (!databasePath) {
    const directory = mkdtempSync(join(tmpdir(), "tql-batch-recovery-"))
    directories.push(directory)
    databasePath = join(directory, "activity.sqlite")
  }

  const store = new ActivityStore(databasePath, { now: clock })
  stores.push(store)

  return store
}
const rows = (store: ActivityStore, table: string) =>
  Number(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n)
afterEach(() => {
  vi.restoreAllMocks()
  for (const store of stores.splice(0)) {
    store.close()
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("TQL-11/12 durable bounded activity drain", () => {
  it("isolates a rejected row and retries it without duplicating the other accepted events", () => {
    let clock = now
    const store = open(undefined, () => clock)
    const events = Array.from({ length: 100 }, () => event())
    for (const input of events) {
      expect(store.enqueue(input).accepted).toBe(true)
    }
    store.db
      .exec(`CREATE TRIGGER isolated_reject BEFORE INSERT ON activity_events
      WHEN NEW.event_id='${events[50].eventId}'
      BEGIN SELECT RAISE(ABORT,'isolated promotion fault'); END`)
    expect(store.drain(100)).toBe(99)
    expect(rows(store, "activity_events")).toBe(99)
    expect(rows(store, "activity_outbox")).toBe(1)
    expect(
      store.db.prepare("SELECT attempts FROM activity_outbox").get()!.attempts,
    ).toBe(1)
    store.db.exec("DROP TRIGGER isolated_reject")
    clock += 501
    expect(store.drain(100)).toBe(1)
    expect(rows(store, "activity_events")).toBe(100)
    expect(rows(store, "activity_outbox")).toBe(0)
    for (const input of events) {
      expect(store.enqueue(input).duplicate).toBe(true)
    }
    expect(store.drain(100)).toBe(0)
  })

  it("never reports rolled-back promotions as persisted when the batch commit fails", () => {
    const store = open()
    for (let i = 0; i < 100; i += 1) {
      expect(store.enqueue(event()).accepted).toBe(true)
    }
    const realExec = store.db.exec.bind(store.db)
    const commitFault = vi.spyOn(store.db, "exec").mockImplementation((sql) => {
      if (sql === "COMMIT") {
        throw new Error("isolated commit failure")
      }

      return realExec(sql)
    })
    expect(store.drain(100)).toBe(0)
    expect(rows(store, "activity_events")).toBe(0)
    expect(rows(store, "activity_outbox")).toBe(100)
    commitFault.mockRestore()
    const { path } = store
    store.close()
    const restored = open(path)
    expect(restored.drain(100)).toBe(100)
    expect(rows(restored, "activity_outbox")).toBe(0)
    expect(rows(restored, "activity_events")).toBe(100)
    expect(
      restored.db
        .prepare("SELECT value FROM activity_metrics WHERE key='persisted'")
        .get()!.value,
    ).toBe(100)
  })

  it("recovers all accepted rows after a database-level transaction rollback", () => {
    const store = open()
    const events = Array.from({ length: 100 }, () => event())
    for (const input of events) {
      expect(store.enqueue(input).accepted).toBe(true)
    }
    store.db
      .exec(`CREATE TRIGGER isolated_rollback BEFORE INSERT ON activity_events
      WHEN NEW.event_id='${events[50].eventId}'
      BEGIN SELECT RAISE(ROLLBACK,'isolated transaction loss'); END`)
    const reported = store.drain(100)
    expect(rows(store, "activity_events")).toBe(reported)
    expect(
      rows(store, "activity_events") + rows(store, "activity_outbox"),
    ).toBe(100)
    store.db.exec("DROP TRIGGER isolated_rollback")
    store.close()
    const recovered = open(store.path, () => now + 61_000)
    recovered.drain(100)
    expect(rows(recovered, "activity_events")).toBe(100)
    expect(rows(recovered, "activity_outbox")).toBe(0)
    expect(
      recovered.db
        .prepare("SELECT count(DISTINCT event_id) AS n FROM activity_events")
        .get()!.n,
    ).toBe(100)
  })
})
