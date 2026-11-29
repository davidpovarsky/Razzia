import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
const accounts = vi.hoisted(() => new Map<string, number>())
vi.mock("./account-db", () => ({
  getAccountDb: () => ({
    prepare: () => ({
      get: (id: string) =>
        accounts.has(id) ? { created_at: accounts.get(id) } : undefined,
    }),
  }),
}))
import {
  closeBilling,
  isLegacyBillingAccount,
  reserveBilledGame,
  startBilledGame,
  admitBilledParticipant,
} from "./billing"
const root = mkdtempSync(join(tmpdir(), "tadazz-billing-migration-"))
afterEach(() => {
  closeBilling()
  accounts.clear()
  vi.unstubAllEnvs()
})
describe("billing migration preserves existing access", () => {
  it("requires an explicit server cutoff; a caller cannot grant legacy access", () => {
    accounts.set("old", 100)
    expect(isLegacyBillingAccount("old")).toBe(false)
    vi.stubEnv("TADAZZ_BILLING_LEGACY_BEFORE", "200")
    expect(isLegacyBillingAccount("old")).toBe(true)
    expect(isLegacyBillingAccount("unknown")).toBe(false)
  })
  it("preserves old accounts while new accounts need an actual grant", () => {
    vi.stubEnv("TADAZZ_BILLING_ENABLED", "true")
    vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
    vi.stubEnv("CONFIG_PATH", root)
    vi.stubEnv("TADAZZ_BILLING_LEGACY_BEFORE", "200")
    accounts.set("old", 100)
    accounts.set("new", 300)
    expect(() => reserveBilledGame("old", "old-game")).not.toThrow()
    expect(startBilledGame("old", "old-game")).toBeNull()
    expect(
      admitBilledParticipant("old", "old-game", "player", () => null),
    ).toBeNull()
    expect(() => reserveBilledGame("new", "new-game")).toThrow("noGames")
    closeBilling()
    rmSync(root, { recursive: true, force: true })
  })
})
