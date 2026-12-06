import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { BillingService } from "./service"
import { config, plan } from "./test-fixture"
import { recordPurchase } from "./purchases"
import { beginPhoneCall, endPhoneCall } from "./phone-meter"

const day = 86_400_000
const failedAt = Date.parse("2026-12-06T20:46:09Z")
const activation = Date.parse("2026-12-07T00:00:00Z")
const paymentHistory = (service: BillingService) => ({
  purchases: service.database.sql
    .prepare("SELECT * FROM billing_purchases")
    .all(),
  financial: service.database.sql
    .prepare("SELECT * FROM billing_financial_facts")
    .all(),
  priorStart: service.database.sql
    .prepare(
      "SELECT game_id,tenant_id,grant_id,participants,started_at,phone_minutes FROM billing_games WHERE game_id='failed-before-baseline'",
    )
    .get(),
})

function historicalService(path: string, seats: number) {
  const service = new BillingService(config, path)
  recordPurchase(service.database, {
    id: "historical-paid",
    tenantId: "affected-customer",
    plan: {
      ...plan,
      id: ["single", seats].join("-"),
      participants: seats,
      phoneMinutes: 0,
    },
    startsAt: failedAt - 60_000,
    expiresAt: null,
    transactionId: "historical-transaction",
  })
  service.database.sql.exec(
    "UPDATE billing_grants SET expires_at=NULL,paid_ends_at=NULL WHERE id='historical-paid'",
  )
  service.database.sql
    .prepare(
      "INSERT INTO billing_financial_facts(transaction_id,tenant_id,provider,amount_minor,currency,purchased_at,grant_id,provider_environment) VALUES('historical-transaction','affected-customer','synthetic',5000,'GBP',?,'historical-paid','test')",
    )
    .run(failedAt - 60_000)
  service.database.sql
    .prepare(
      "INSERT INTO billing_games(game_id,tenant_id,grant_id,participants,started_at,phone_minutes) VALUES('failed-before-baseline','affected-customer','historical-paid',?,?,0)",
    )
    .run(seats, failedAt)
  // Recreate the additive-column boundary present before saved-quiz licences.
  service.database.sql.exec(
    "DROP INDEX billing_grants_quiz; ALTER TABLE billing_grants DROP COLUMN source_quiz_id; ALTER TABLE billing_grants DROP COLUMN legacy_event_expires_at; ALTER TABLE billing_games DROP COLUMN source_quiz_id; ALTER TABLE billing_intents DROP COLUMN source_quiz_id",
  )

  return service
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("TQL independent reconciliation of c926 legacy remediation with saved-quiz policy", () => {
  it.each([20, 50, 100, 250])(
    "TQL-03-LEGACY-%i: a pre-baseline failed start preserves one assignable licence and unlimited fresh rooms",
    (seats) => {
      vi.useFakeTimers()
      vi.setSystemTime(failedAt)
      const directory = mkdtempSync(join(tmpdir(), "tql-legacy-"))
      const path = join(directory, "billing.sqlite")
      let current: BillingService | undefined = undefined

      try {
        current = historicalService(path, seats)
        const originalHistory = paymentHistory(current)
        current.close()
        current = undefined
        vi.setSystemTime(activation)
        current = new BillingService(config, path)
        const expectedExpiry = activation + 30 * day
        expect(current.snapshot("affected-customer").grants).toContainEqual(
          expect.objectContaining({
            id: "historical-paid",
            remainingGames: 1,
            expiresAt: expectedExpiry,
            sourceQuizId: null,
          }),
        )
        expect(current.snapshot("affected-customer").eventLicences).toEqual([
          expect.objectContaining({
            id: "historical-paid",
            status: "unassigned",
            sourceQuizId: null,
            participants: seats,
            expiresAt: expectedExpiry,
          }),
        ])
        expect(paymentHistory(current)).toEqual(originalHistory)
        const restored = current
        expect(() =>
          restored.entitlements.reserve(
            "affected-customer",
            "unassigned-room",
            activation,
            "chosen-quiz",
          ),
        ).toThrow("noGames")
        restored.assignLicence(
          "affected-customer",
          "historical-paid",
          "chosen-quiz",
        )

        for (let run = 0; run < 5; run += 1) {
          const gameId = ["repeat", run].join("-")
          restored.entitlements.reserve(
            "affected-customer",
            gameId,
            activation,
            "chosen-quiz",
          )
          restored.entitlements.start("affected-customer", gameId, activation)
          expect(
            beginPhoneCall(
              restored.database,
              "affected-customer",
              gameId,
              "synthetic-call",
              activation,
            ),
          ).toBe(true)
          endPhoneCall(
            restored.database,
            gameId,
            "synthetic-call",
            activation + 3600_000,
          )
        }

        expect(paymentHistory(restored)).toEqual(originalHistory)
        expect(restored.snapshot("affected-customer").eventLicences).toEqual([
          expect.objectContaining({
            status: "active",
            sourceQuizId: "chosen-quiz",
            participants: seats,
            expiresAt: expectedExpiry,
          }),
        ])
        expect(() =>
          restored.entitlements.reserve(
            "affected-customer",
            "other-quiz-room",
            activation,
            "different-quiz",
          ),
        ).toThrow("noGames")
        current.close()
        current = undefined
        vi.setSystemTime(activation + day)
        vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "45")
        current = new BillingService(config, path)
        expect(current.snapshot("affected-customer").eventLicences).toEqual([
          expect.objectContaining({
            status: "active",
            sourceQuizId: "chosen-quiz",
            expiresAt: expectedExpiry,
          }),
        ])
        expect(paymentHistory(current)).toEqual(originalHistory)
        current.entitlements.reserve(
          "affected-customer",
          "post-restart",
          activation + day,
          "chosen-quiz",
        )
        current.entitlements.start(
          "affected-customer",
          "post-restart",
          activation + day,
        )
        vi.setSystemTime(expectedExpiry)
        const expired = current
        expect(() =>
          expired.entitlements.reserve(
            "affected-customer",
            "expired",
            expectedExpiry,
            "chosen-quiz",
          ),
        ).toThrow("noGames")
        expect(paymentHistory(expired)).toEqual(originalHistory)
      } finally {
        current?.close()
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
})
