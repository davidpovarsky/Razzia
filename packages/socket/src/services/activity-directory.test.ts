import { afterEach, describe, expect, it } from "vitest"
import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import type { ActivityFilters } from "@razzia/common/types/activity"
import { ActivityCustomerDirectory } from "./activity-directory"
import { ActivityStore } from "./activity-store"
const sources: DatabaseSync[] = [],
  stores: ActivityStore[] = []
function fixture() {
  const db = new DatabaseSync(":memory:")
  sources.push(db)
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT);CREATE TABLE managed_clients(id TEXT PRIMARY KEY,owner_id TEXT,name TEXT);
    INSERT INTO accounts VALUES('tenant-a','alice@example.invalid'),('tenant-b','bob@example.invalid');
    INSERT INTO managed_clients VALUES('client-a','tenant-a','Chani Family'),('client-b','tenant-b','Chani Family');`)

  return { db, directory: new ActivityCustomerDirectory(() => db) }
}
const filters: ActivityFilters = {
  from: new Date(Date.now() - 86400000).toISOString(),
  to: new Date(Date.now() + 10000).toISOString(),
  timezone: "UTC",
  actorClass: "customer",
  mode: "all",
  source: "all",
  limit: 50,
}
function seed(s: ActivityStore, tenantId: string, clientId: string | null) {
  s.enqueue({
    schemaVersion: 1,
    eventId: randomUUID(),
    name: "auth.login",
    occurredAt: new Date().toISOString(),
    source: "server",
    evidence: "server_confirmed",
    outcome: "success",
    tenantId,
    accountId: clientId ? null : tenantId,
    clientId,
    quizId: null,
    roomId: null,
    sessionId: null,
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
  })
  s.drain()
}
afterEach(() => {
  for (const s of stores.splice(0)) {
    s.close()
  }
  for (const db of sources.splice(0)) {
    db.close()
  }
})
describe("live authorized customer directory", () => {
  it("joins labels by both owner and stable client ID, without persisting names in events", () => {
    const { directory } = fixture(),
      s = new ActivityStore(":memory:")
    stores.push(s)
    seed(s, "tenant-a", "client-a")
    seed(s, "tenant-a", null)
    seed(s, "tenant-b", "client-b")
    const page = s.customers(filters, { tenants: ["tenant-a"] })
    const result = directory.enrich(page.items, { tenants: ["tenant-a"] })
    expect(
      result
        .map((r) => r.displayName)
        .sort((left, right) => {
          if (left === right) {
            return 0
          }

          if (left === undefined) {
            return 1
          }

          if (right === undefined) {
            return -1
          }

          return left < right ? -1 : 1
        }),
    ).toEqual(["Chani Family", "alice@example.invalid"])
    expect(
      JSON.stringify(s.db.prepare("SELECT payload FROM activity_events").all()),
    ).not.toMatch(/Chani Family|alice@/u)
    const forged = {
      ...result[0],
      tenantId: "tenant-a",
      clientId: "client-b",
      displayName: undefined,
    }
    expect(
      directory.enrich([forged], { tenants: ["tenant-a"] })[0].displayName,
    ).toBeUndefined()
  })
  it("supports label/email search with tenant/date/class intersection and literal wildcard escaping", () => {
    const { directory } = fixture(),
      s = new ActivityStore(":memory:")
    stores.push(s)
    seed(s, "tenant-a", "client-a")
    seed(s, "tenant-a", null)
    seed(s, "tenant-b", "client-b")
    const matching = directory.search("Chani", { tenants: ["tenant-a"] })
    expect(matching.matches).toEqual([
      { tenantId: "tenant-a", accountId: null, clientId: "client-a" },
    ])
    expect(
      s
        .customers(
          { ...filters, q: "Chani" },
          { tenants: ["tenant-a"] },
          matching.matches,
        )
        .items.map((r) => r.clientId),
    ).toEqual(["client-a"])
    expect(directory.search("bob", { tenants: ["tenant-a"] }).matches).toEqual(
      [],
    )
    expect(directory.search("%", {}).matches).toEqual([])
    expect(directory.search("Chani", { tenants: [] }).matches).toEqual([])
  })
  it("reads current directory changes at request time and explicitly reports bounded truncation", () => {
    const { db, directory } = fixture()
    const insert = db.prepare("INSERT INTO managed_clients VALUES(?,?,?)")
    for (let i = 0; i < 501; i += 1) {
      insert.run(`large-${i}`, "tenant-a", "Large matched directory")
    }
    const result = directory.search("Large", { tenants: ["tenant-a"] })
    expect(result.matches).toHaveLength(500)
    expect(result.truncated).toBe(true)
    db.prepare(
      "UPDATE managed_clients SET name='Updated label' WHERE id='client-a'",
    ).run()
    expect(
      directory.search("Chani", { tenants: ["tenant-a"] }).matches,
    ).toEqual([])
    expect(
      directory.search("Updated", { tenants: ["tenant-a"] }).matches[0]
        .clientId,
    ).toBe("client-a")
  })
})
