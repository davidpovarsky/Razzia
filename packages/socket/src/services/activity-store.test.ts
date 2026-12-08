import { afterEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type {
  ActivityEvent,
  ActivityFilters,
} from "@razzia/common/types/activity"
import { ActivityStore } from "./activity-store"
const BASE = Date.parse("2026-12-04T00:00:00.000Z")
const dirs: string[] = [],
  stores: ActivityStore[] = []
const filters = (patch: Partial<ActivityFilters> = {}): ActivityFilters => ({
  from: "2026-12-01T00:00:00.000Z",
  to: "2026-12-07T00:00:00.000Z",
  timezone: "UTC",
  actorClass: "customer",
  mode: "all",
  source: "all",
  limit: 50,
  ...patch,
})
const event = (
  patch: Partial<ActivityEvent> = {},
): Omit<ActivityEvent, "sequence" | "receivedAt"> => ({
  schemaVersion: 1,
  eventId: randomUUID(),
  name: "auth.login",
  occurredAt: new Date(BASE).toISOString(),
  source: "server",
  evidence: "server_confirmed",
  outcome: "success",
  tenantId: "tenant-a",
  accountId: "tenant-a",
  clientId: null,
  quizId: null,
  roomId: null,
  sessionId: "a".repeat(64),
  correlationId: null,
  actorClass: "customer",
  environment: "test",
  appVersion: "test",
  mode: null,
  countryCode: null,
  countrySource: "unknown",
  device: "unknown",
  browser: "unknown",
  metadata: {},
  ...patch,
})
function file() {
  const dir = mkdtempSync(join(tmpdir(), "tadazz-activity-store-"))
  dirs.push(dir)

  return join(dir, "activity.sqlite")
}
function open(
  path = ":memory:",
  options: ConstructorParameters<typeof ActivityStore>[1] = {},
) {
  const store = new ActivityStore(path, { now: () => BASE, ...options })
  stores.push(store)

  return store
}
afterEach(() => {
  for (const s of stores.splice(0)) {
    s.close()
  }
  for (const p of dirs.splice(0)) {
    rmSync(p, { recursive: true, force: true })
  }
})
describe("durable activity ingestion", () => {
  it("recovers accepted but undrained events after restart and preserves private file permissions", () => {
    const path = file(),
      a = open(path),
      input = event()
    expect(a.enqueue(input).accepted).toBe(true)
    expect(a.events(filters()).items).toEqual([])
    a.close()
    const b = open(path)
    expect(b.drain()).toBe(1)
    expect(b.events(filters()).items[0]).toMatchObject({
      eventId: input.eventId,
      receivedAt: new Date(BASE).toISOString(),
      sequence: 1,
    })
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })
  it("deduplicates occurrence keys before and after drain while keeping tenants separate", () => {
    const s = open(),
      input = event({ dedupKey: "settlement:1" })
    expect(s.enqueue(input)).toMatchObject({ accepted: true, duplicate: false })
    expect(s.enqueue({ ...input, eventId: randomUUID() })).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(s.drain()).toBe(1)
    expect(s.enqueue({ ...input, eventId: randomUUID() })).toMatchObject({
      accepted: true,
      duplicate: true,
    })
    expect(
      s.enqueue({ ...input, eventId: randomUUID(), tenantId: "tenant-b" })
        .duplicate,
    ).toBe(false)
    s.drain()
    expect(s.events(filters()).items).toHaveLength(2)
    expect(s.health(filters()).duplicateEvents).toBe(2)
  })
  it("bounds durable queue pressure and returns a retryable rejection without dropping previously accepted records", () => {
    const s = open(":memory:", { maxPending: 2 })
    s.enqueue(event())
    s.enqueue(event())
    expect(s.enqueue(event())).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "queue_full",
    })
    expect(s.health(filters())).toMatchObject({
      queueDepth: 2,
      droppedEvents: 1,
      status: "degraded",
    })
    expect(s.drain()).toBe(2)
    expect(s.enqueue(event()).accepted).toBe(true)
  })
  it("retains failing drain entries and retries after restart without duplicate promotion", () => {
    let now = BASE
    const path = file(),
      s = open(path, { now: () => now }),
      input = event()
    s.enqueue(input)
    s.db.exec(
      "CREATE TRIGGER reject_activity BEFORE INSERT ON activity_events BEGIN SELECT RAISE(FAIL,'injected-failure'); END",
    )
    expect(s.drain()).toBe(0)
    expect(s.health(filters()).queueDepth).toBe(1)
    s.db.exec("DROP TRIGGER reject_activity")
    s.close()
    now += 1000
    const resumed = open(path, { now: () => now })
    expect(resumed.drain()).toBe(1)
    expect(resumed.drain()).toBe(0)
    expect(resumed.events(filters()).items).toHaveLength(1)
  })
  it("uses SQLite locks across two processes/connections and does not throw into business operations", () => {
    const path = file(),
      first = open(path),
      second = open(path)
    first.db.exec("BEGIN IMMEDIATE")
    expect(second.enqueue(event())).toMatchObject({
      accepted: false,
      retryable: true,
      reason: "storage_unavailable",
    })
    first.db.exec("ROLLBACK")
    expect(second.enqueue(event()).accepted).toBe(true)
    expect(first.drain()).toBe(1)
  })
  it("rejects raw tokens, phone data and arbitrary metadata at the storage boundary", () => {
    const s = open()
    for (const patch of [
      { sessionId: "raw-jwt-secret" },
      { metadata: { phone: "+447123456789" } },
      {
        source: "browser",
        name: "checkout.succeeded",
        metadata: { amountMinor: 100, currency: "GBP" },
      },
      { countryCode: "GB", countrySource: "unknown" },
    ] as Array<Partial<ActivityEvent>>) {
      expect(s.enqueue(event(patch))).toMatchObject({
        accepted: false,
        reason: "invalid",
      })
    }
    expect(s.health(filters())).toMatchObject({
      queueDepth: 0,
      rejectedEvents: 4,
    })
    expect(
      JSON.stringify(s.db.prepare("SELECT * FROM activity_outbox").all()),
    ).not.toContain("raw-jwt-secret")
  })
})
describe("authorized activity queries", () => {
  it("enforces tenant intersection, default customer filtering, safe search and stable event pagination", () => {
    const s = open()
    for (let i = 0; i < 4; i += 1) {
      s.enqueue(
        event({
          clientId: `client-${i}`,
          tenantId: i === 3 ? "tenant-b" : "tenant-a",
        }),
      )
    }
    s.enqueue(event({ actorClass: "automated_test" }))
    s.drain()
    const first = s.events(filters({ limit: 2 }), { tenants: ["tenant-a"] })
    expect(first.items).toHaveLength(2)
    expect(first.nextCursor).not.toBeNull()
    const second = s.events(filters({ limit: 2, cursor: first.nextCursor! }), {
      tenants: ["tenant-a"],
    })
    expect(second.items).toHaveLength(1)
    expect(
      new Set([...first.items, ...second.items].map((e) => e.eventId)).size,
    ).toBe(3)
    expect(
      s.events(filters({ tenantId: "tenant-b" }), { tenants: ["tenant-a"] })
        .items,
    ).toHaveLength(0)
    expect(s.events(filters(), { tenants: [] }).items).toHaveLength(0)
    expect(s.events(filters({ q: "%' OR 1=1 --" })).items).toHaveLength(0)
    expect(s.events(filters({ actorClass: "all" })).items).toHaveLength(5)
  })
  it("combines owner assignment and client-session activity into one customer while preserving tenant and account boundaries", () => {
    const s = open()
    for (const input of [
      event({
        name: "client.game.assigned",
        clientId: "client-a",
        quizId: "quiz-a",
        countryCode: "IL",
        countrySource: "local_geoip",
      }),
      event({
        name: "client.code.redeemed",
        clientId: "client-a",
        accountId: null,
        quizId: "quiz-b",
        sessionId: "b".repeat(64),
        occurredAt: new Date(BASE + 1000).toISOString(),
      }),
      event(),
      event({
        tenantId: "tenant-b",
        accountId: "tenant-b",
        clientId: "client-a",
      }),
    ]) {
      expect(s.enqueue(input).accepted).toBe(true)
    }
    expect(s.drain()).toBe(4)
    const result = s.customers(filters(), { tenants: ["tenant-a"] })
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toMatchObject({
      tenantId: "tenant-a",
      clientId: "client-a",
      accountId: null,
      actorClass: "customer",
      events: 2,
      sessions: 2,
      firstSeenAt: new Date(BASE).toISOString(),
      lastSeenAt: new Date(BASE + 1000).toISOString(),
      countryCodes: ["IL"],
    })
    expect(new Set(result.items[0].gameIds)).toEqual(
      new Set(["quiz-a", "quiz-b"]),
    )
    expect(result.items[1]).toMatchObject({
      accountId: "tenant-a",
      clientId: null,
      events: 1,
    })
    expect(s.customers(filters()).items).toHaveLength(3)
    const first = s.customers(filters({ limit: 1 }), { tenants: ["tenant-a"] })
    const second = s.customers(
      filters({ limit: 1, cursor: first.nextCursor! }),
      { tenants: ["tenant-a"] },
    )
    expect(first.items[0].clientId).toBe("client-a")
    expect(second.items[0].accountId).toBe("tenant-a")
    expect(second.nextCursor).toBeNull()
    const searched = s.customers(
      filters({ q: "directory label" }),
      { tenants: ["tenant-a"] },
      [{ tenantId: "tenant-a", clientId: "client-a", accountId: null }],
    )
    expect(searched.items).toHaveLength(1)
    expect(searched.items[0].events).toBe(2)
  })
  it("keeps mixed-class history in one customer without relabelling the underlying events or weakening class filters", () => {
    const s = open()
    s.enqueue(event({ clientId: "client-a", actorClass: "customer" }))
    s.enqueue(
      event({
        name: "client.session.recorded",
        source: "backfill",
        evidence: "historical_source",
        outcome: "observed",
        clientId: "client-a",
        accountId: null,
        actorClass: "unknown",
        metadata: { provenance: "managed_client_sessions" },
      }),
    )
    expect(s.drain()).toBe(2)
    expect(s.customers(filters({ actorClass: "all" })).items).toMatchObject([
      {
        clientId: "client-a",
        accountId: null,
        actorClass: "unknown",
        events: 2,
      },
    ])
    expect(s.customers(filters()).items).toMatchObject([
      { clientId: "client-a", actorClass: "customer", events: 1 },
    ])
    expect(s.customers(filters({ actorClass: "unknown" })).items).toMatchObject(
      [{ clientId: "client-a", actorClass: "unknown", events: 1 }],
    )
    expect(s.events(filters()).items).toHaveLength(1)
    expect(s.events(filters({ actorClass: "unknown" })).items).toHaveLength(1)
  })
  it("does not infer live rooms or visitors from missing evidence and sums money per currency", () => {
    const s = open()
    for (const [currency, amount] of [
      ["GBP", 10000],
      ["USD", 2000],
    ] as const) {
      s.enqueue(
        event({
          name: "checkout.succeeded",
          source: "provider",
          evidence: "provider_verified",
          metadata: { amountMinor: amount, currency },
        }),
      )
    }
    s.enqueue(
      event({
        name: "billing.refunded",
        source: "provider",
        evidence: "provider_verified",
        metadata: { amountMinor: 1000, currency: "GBP" },
      }),
    )
    s.enqueue(
      event({ name: "room.started", roomId: "room-a", mode: "preview" }),
    )
    s.drain()
    const result = s.overview(filters())
    expect(result.liveRooms).toBeNull()
    expect(result.gamesStarted).toBe(0)
    expect(result.revenue).toEqual([
      {
        currency: "GBP",
        amountMinor: 10000,
        purchases: 1,
        refundedMinor: 1000,
      },
      { currency: "USD", amountMinor: 2000, purchases: 1, refundedMinor: 0 },
    ])
    expect(result.coverage.historyComplete).toBe(false)
  })
  it("matches funnels in order within the conversion window rather than dividing raw event counts", () => {
    const s = open()
    const names = [
      "auth.signup",
      "editor.created",
      "checkout.attempted",
      "checkout.succeeded",
      "room.started",
    ] as const
    for (let i = 0; i < names.length; i += 1) {
      s.enqueue(
        event({
          name: names[i],
          occurredAt: new Date(BASE + i * 1000).toISOString(),
          mode: names[i] === "room.started" ? "live" : null,
          metadata:
            names[i] === "checkout.succeeded"
              ? { amountMinor: 100, currency: "GBP" }
              : {},
        }),
      )
    }
    s.enqueue(
      event({
        name: "editor.created",
        accountId: "other",
        occurredAt: new Date(BASE - 1000).toISOString(),
      }),
    )
    s.enqueue(event({ name: "auth.signup", accountId: "other" }))
    s.enqueue(event({ name: "checkout.attempted", accountId: "other" }))
    s.drain()
    const result = s.funnel(filters())
    expect(result.stages.map((stage) => stage.uniqueActors)).toEqual([
      2, 1, 1, 1, 1,
    ])
    expect(result.stages[1].conversionFromPrevious).toBe(0.5)
  })
  it("returns measured latency percentiles and explicit unknown empty measurements", () => {
    const s = open()
    expect(s.health(filters()).latency).toEqual({
      count: 0,
      p50: null,
      p95: null,
      p99: null,
    })
    for (const latencyMs of [10, 20, 30, 40, 100]) {
      s.enqueue(
        event({
          name: "health.sample",
          metadata: { component: "api", latencyMs, statusCode: 200 },
        }),
      )
    }
    s.enqueue(
      event({
        name: "phone.failed",
        outcome: "failure",
        metadata: { latencyMs: 90000, reasonCode: "timeout" },
      }),
    )
    s.enqueue(
      event({
        name: "error.server",
        outcome: "failure",
        metadata: { component: "api", latencyMs: 90000, reasonCode: "timeout" },
      }),
    )
    s.drain()
    expect(s.health(filters()).latency).toEqual({
      count: 5,
      p50: 30,
      p95: 100,
      p99: 100,
    })
  })
  it("expires only activity records, preserves anonymous aggregates and erases one subject within one tenant", () => {
    const s = open(":memory:", { retentionDays: 2 })
    s.db.exec(
      "CREATE TABLE purchase_ledger(id TEXT PRIMARY KEY); INSERT INTO purchase_ledger VALUES('must-remain')",
    )
    s.enqueue(
      event({ occurredAt: new Date(BASE - 3 * 86400000).toISOString() }),
    )
    s.enqueue(event({ clientId: "client-a" }))
    s.enqueue(event({ clientId: "client-a", tenantId: "tenant-b" }))
    s.drain()
    expect(s.maintain()).toEqual({ deletedEvents: 1 })
    expect(s.eraseSubject("tenant-a", { clientId: "client-a" })).toBe(1)
    expect(s.events(filters()).items).toHaveLength(1)
    expect(s.db.prepare("SELECT * FROM purchase_ledger").all()).toHaveLength(1)
    expect(
      s.db.prepare("SELECT * FROM activity_daily").all().length,
    ).toBeGreaterThan(0)
  })
  it("promotes a bounded synthetic load with monotonic cursors and no missing accepted events", () => {
    const s = open(":memory:", { maxPending: 1200 })
    for (let i = 0; i < 1000; i += 1) {
      expect(s.enqueue(event()).accepted).toBe(true)
    }
    let count = 0
    for (let i = 0; i < 10; i += 1) {
      count += s.drain(100)
    }
    expect(count).toBe(1000)
    expect(s.latestSequence()).toBe(1000)
    expect(s.health(filters()).queueDepth).toBe(0)
    expect(s.overview(filters()).events).toBe(1000)
  })
  it("keeps erased ledger history erased across restart without blocking later operational facts", () => {
    let now = BASE
    const path = file(),
      s = open(path, { now: () => now })
    const input = event({
      clientId: "erased-client",
      source: "backfill",
      evidence: "historical_source",
      metadata: { provenance: "accounts" },
    })
    s.enqueue(input)
    s.drain()
    s.eraseSubject("tenant-a", { clientId: "erased-client" })
    expect(
      JSON.stringify(s.db.prepare("SELECT * FROM activity_erasure").all()),
    ).not.toContain("erased-client")
    s.close()
    const resumed = open(path, { now: () => now })
    expect(resumed.enqueue({ ...input, eventId: randomUUID() })).toMatchObject({
      accepted: true,
      duplicate: true,
      retryable: false,
    })
    expect(resumed.drain()).toBe(0)
    now += 61000
    expect(
      resumed.enqueue(
        event({
          clientId: "erased-client",
          occurredAt: new Date(now).toISOString(),
        }),
      ),
    ).toMatchObject({ accepted: true, duplicate: false })
    expect(resumed.drain()).toBe(1)
  })
  it("does not resurrect expired ledger history or count its anonymous totals again", () => {
    const s = open(":memory:", { retentionDays: 2 })
    const old = event({
      source: "backfill",
      evidence: "historical_source",
      occurredAt: new Date(BASE - 3 * 86400000).toISOString(),
      metadata: { provenance: "accounts" },
    })
    expect(s.enqueue(old)).toMatchObject({ accepted: true, duplicate: true })
    expect(s.drain()).toBe(0)
    expect(
      s.db.prepare("SELECT count(*) n FROM activity_daily").get(),
    ).toMatchObject({ n: 0 })
  })
  it("respects a historical stream upper bound and counts only known ledger backfill amounts", () => {
    const s = open()
    s.enqueue(
      event({
        name: "checkout.succeeded",
        source: "backfill",
        evidence: "historical_source",
        metadata: {
          provenance: "billing_purchases",
          currency: "GBP",
          amountMinor: 2300,
        },
      }),
    )
    s.enqueue(event({ occurredAt: new Date(BASE - 2000).toISOString() }))
    s.drain()
    expect(
      s.eventsSince(0, filters({ to: new Date(BASE - 1000).toISOString() })),
    ).toHaveLength(1)
    expect(s.overview(filters()).revenue).toEqual([
      { currency: "GBP", amountMinor: 2300, purchases: 1, refundedMinor: 0 },
    ])
  })
})
