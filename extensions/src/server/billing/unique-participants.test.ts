import { afterEach, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { service, plan } from "./test-fixture"
import { recordPurchase } from "./purchases"
import { countLicenceParticipants } from "./unique-participants"

const now = Date.parse("2026-12-08T00:00:00Z")
const day = 86400000
const opened: Array<ReturnType<typeof service>> = []
const dirs: string[] = []
function open(path = ":memory:") {
  const s = service(path)
  opened.push(s)
  vi.useFakeTimers()
  vi.setSystemTime(now)

  return s
}
// oxlint-disable-next-line eslint/max-params -- Explicit fixture coordinates.
function buy(
  s: ReturnType<typeof service>,
  id = "g",
  tenantId = "t",
  startsAt = now,
) {
  recordPurchase(s.database, {
    id,
    tenantId,
    plan: { ...plan, id: "single-50", participants: 50, phoneMinutes: 0 },
    startsAt,
    expiresAt: null,
    transactionId: id,
    sourceQuizId: "q",
  })
}
afterEach(() => {
  for (const s of opened.splice(0)) {
    s.close()
  }
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true })
  }
  vi.useRealTimers()
})
it("shares 50 seats across rooms, deduplicates returning identities and rolls back rejected joins", () => {
  const s = open()
  buy(s)
  const e = s.entitlements
  e.reserve("t", "a", now, "q")
  e.reserve("t", "b", now, "q")
  expect(e.admit("t", "a", "bad", () => "invalid")).toBe("invalid")
  for (let i = 0; i < 50; i += 1) {
    expect(
      e.admit("t", i < 25 ? "a" : "b", `client:${i}`, () => null),
    ).toBeNull()
  }
  expect(e.admit("t", "b", "client:0", () => null)).toBeNull()
  expect(e.admit("t", "a", "client:50", () => null)).toContain(
    "participantLimit",
  )
  expect(countLicenceParticipants(s.database, "g", "live")).toBe(50)
  expect(s.snapshot("t").eventLicences).toContainEqual(
    expect.objectContaining({
      uniqueParticipantsUsed: 50,
      practiceParticipantsUsed: 0,
    }),
  )
  expect(e.admit("other", "a", "client:0", () => null)).toContain("notFound")
})
it("limits practice to five distinct identities across all rooms without consuming live seats", () => {
  const s = open()
  buy(s)
  const e = s.entitlements
  e.reserve("t", "p1", now, "q", "practice")
  e.reserve("t", "p2", now, "q", "practice")
  e.reserve("t", "live", now, "q")
  for (let i = 0; i < 5; i += 1) {
    expect(e.admit("t", "p1", `phone:${i}`, () => null)).toBeNull()
  }
  expect(e.admit("t", "p2", "phone:0", () => null)).toBeNull()
  expect(e.admit("t", "p2", "phone:5", () => null)).toContain(
    "practiceParticipantLimit",
  )
  expect(() => e.reserve("t", "p1", now, "q", "live")).toThrow("invalidRequest")
  expect(countLicenceParticipants(s.database, "g", "live")).toBe(0)
  expect(e.admit("t", "live", "phone:0", () => null)).toBeNull()
  expect(countLicenceParticipants(s.database, "g", "live")).toBe(1)
  expect(countLicenceParticipants(s.database, "g", "practice")).toBe(5)
})
it("keeps pseudonyms across restart, and uses a separate ledger on renewal", () => {
  const dir = mkdtempSync(join(tmpdir(), "tadazz-unique-"))
  dirs.push(dir)
  const path = join(dir, "billing.db")
  const s = open(path)
  buy(s)
  s.entitlements.reserve("t", "a", now, "q")
  s.entitlements.admit("t", "a", "phone:+16505550123", () => null)
  s.entitlements.start("t", "a", now)
  const row = s.database.sql
    .prepare("SELECT identity FROM billing_grant_participants")
    .get()
  expect(row?.identity).toMatch(/^[a-f0-9]{64}$/)
  s.close()
  opened.pop()
  const reopened = open(path)
  const e = reopened.entitlements
  e.reserve("t", "b", now, "q")
  expect(e.admit("t", "b", "phone:+16505550123", () => null)).toBeNull()
  expect(countLicenceParticipants(reopened.database, "g", "live")).toBe(1)
  vi.setSystemTime(now + 31 * day)
  expect(() => e.start("t", "b", Date.now())).toThrow("noGames")
  buy(reopened, "renew", "t", Date.now())
  e.reserve("t", "renewed", Date.now(), "q")
  expect(e.admit("t", "renewed", "phone:+16505550123", () => null)).toBeNull()
  expect(countLicenceParticipants(reopened.database, "renew", "live")).toBe(1)
  expect(
    reopened.database.sql
      .prepare("SELECT DISTINCT identity FROM billing_grant_participants")
      .all(),
  ).toHaveLength(2)
})
it("paid upgrade increases the licence-wide cap without resetting used seats", () => {
  const s = open()
  buy(s)
  const e = s.entitlements
  e.reserve("t", "a", now, "q")
  e.reserve("t", "b", now, "q")
  for (let i = 0; i < 50; i += 1) {
    expect(e.admit("t", "a", `client:${i}`, () => null)).toBeNull()
  }
  recordPurchase(s.database, {
    id: "upgrade",
    tenantId: "t",
    plan: { ...plan, id: "upgrade-100", kind: "upgrade", participants: 100 },
    startsAt: now,
    expiresAt: null,
    transactionId: "upgrade",
    targetGame: "a",
  })
  expect(e.admit("t", "b", "client:50", () => null)).toBeNull()
  expect(s.snapshot("t").eventLicences).toContainEqual(
    expect.objectContaining({ participants: 100, uniqueParticipantsUsed: 51 }),
  )
  s.database.sql
    .prepare("UPDATE billing_grants SET revoked=1 WHERE id=?")
    .run("upgrade")
  expect(e.admit("t", "b", "client:51", () => null)).toContain(
    "participantLimit",
  )
  expect(e.admit("t", "b", "client:50", () => null)).toBeNull()
})
it("preserves previously sold licences and denies practice on legacy policy", () => {
  const s = open()
  buy(s)
  s.database.sql.exec("UPDATE billing_grants SET unique_participants=0")
  const e = s.entitlements
  e.reserve("t", "a", now, "q")
  e.reserve("t", "b", now, "q")
  for (let i = 0; i < 50; i += 1) {
    expect(e.admit("t", "a", `client:${i}`, () => null)).toBeNull()
  }
  expect(e.admit("t", "b", "different", () => null)).toBeNull()
  expect(() => e.reserve("t", "p", now, "q", "practice")).toThrow("noGames")
})
