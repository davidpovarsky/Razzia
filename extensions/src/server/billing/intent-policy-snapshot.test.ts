import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CheckoutRequest } from "./checkout"
import { recordPurchase } from "./purchases"
import {
  PolicyProvider,
  financialState,
  quizId,
  readGrant,
  readIntent,
  required,
  tenant,
  withPolicyDatabase,
} from "./intent-policy-test-fixture"

const dayMs = 86_400_000
const otherTenant = "policy-snapshot-other-owner"

beforeEach(() => {
  vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "30")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("Prospective checkout policy snapshots — real service, synthetic providers", () => {
  it.each([
    ["TQL-02-POLICY-FUTURE-PADDLE", "paddle"],
    ["TQL-02-POLICY-FUTURE-STRIPE", "stripe"],
    ["TQL-02-POLICY-FUTURE-CREEM", "creem"],
  ] as const)("%s", async (id, selected) => {
    const provider = new PolicyProvider(selected)

    await withPolicyDatabase(provider, async (owned) => {
      const original = owned.open()
      const request: CheckoutRequest = {
        planId: "single-20",
        currency: selected === "creem" ? "USD" : "GBP",
        requestId: randomUUID(),
        quizId,
      }
      const first = await owned.wait(
        original.createCheckout(tenant, request),
        "future original checkout",
      )
      const reserved = readIntent(original)

      expect(
        provider.postReservations,
        "Policy must be persisted before the original provider POST",
      ).toEqual([
        {
          id: reserved.id,
          tenant_id: tenant,
          source_quiz_id: quizId,
          unique_participants: 1,
        },
      ])
      expect(reserved).toMatchObject({
        tenant_id: tenant,
        source_quiz_id: quizId,
        currency: request.currency,
        unique_participants: 1,
        completed: 0,
        transaction_id: first.transactionId,
      })
      expect(financialState(original)).toEqual({
        grants: [],
        purchases: [],
        facts: [],
        participants: [],
        games: [],
        roomParticipants: [],
      })
      owned.close(original)
      const reopened = owned.open()

      expect(
        readIntent(reopened),
        "Process/service recreation must retain the original snapshot",
      ).toEqual(reserved)
      const retry = await owned.wait(
        reopened.createCheckout(tenant, request),
        "same request after reopen",
      )

      expect(retry.transactionId).toBe(first.transactionId)
      expect(retry.completed).toBe(false)
      expect(provider.synthetic.posts).toHaveLength(1)
      await owned.wait(provider.complete(reopened), "future policy completion")
      const granted = readGrant(reopened)

      expect(readIntent(reopened)).toMatchObject({
        id: reserved.id,
        unique_participants: 1,
        completed: 1,
      })
      expect(granted).toMatchObject({
        tenant_id: tenant,
        source_quiz_id: quizId,
        plan_id: "single-20",
        participants: 20,
        games: 1,
        phone_minutes: 0,
        unique_participants: 1,
        revoked: 0,
      })
      expect(granted.expires_at - granted.starts_at).toBe(30 * dayMs)
      expect(reopened.snapshot(tenant).eventLicences).toEqual([
        expect.objectContaining({
          id: granted.id,
          sourceQuizId: quizId,
          participants: 20,
          uniqueParticipantsUsed: 0,
          practiceParticipantsUsed: 0,
          practiceParticipantLimit: 5,
        }),
      ])
      expect(reopened.snapshot(otherTenant).eventLicences).toEqual([])
      const beforeReplay = financialState(reopened)

      expect(beforeReplay.purchases).toHaveLength(1)
      // The retained Paddle fixture has no financial totals. This does not claim settlement coverage for it.
      expect(beforeReplay.facts).toHaveLength(selected === "paddle" ? 0 : 1)
      await owned.wait(
        provider.complete(reopened),
        "duplicate completion/status",
      )
      const paidRetry = await owned.wait(
        reopened.createCheckout(tenant, request),
        "paid request replay",
      )

      expect(paidRetry.transactionId).toBe(first.transactionId)
      expect(paidRetry.completed).toBe(true)
      expect(
        financialState(reopened),
        "Replay must preserve the original grant, dates and financial rows",
      ).toEqual(beforeReplay)
      expect(provider.synthetic.posts).toHaveLength(1)
      expect(provider.synthetic.unexpected).toEqual([])
      console.info(
        "TQL_INTENT_POLICY_OBSERVATION",
        JSON.stringify({
          id,
          scope: "synthetic provider / real service and SQLite",
          reservedPolicy: reserved.unique_participants,
          grantedPolicy: granted.unique_participants,
          providerPosts: provider.synthetic.posts.length,
          applicationAcceptance: "PROSPECTIVE_ONLY",
        }),
      )
    })
  })

  it.each([
    ["TQL-02-POLICY-EXPLICIT-LEGACY-PADDLE", "paddle"],
    ["TQL-02-POLICY-EXPLICIT-LEGACY-STRIPE", "stripe"],
    ["TQL-02-POLICY-EXPLICIT-LEGACY-CREEM", "creem"],
  ] as const)("%s", async (id, selected) => {
    const provider = new PolicyProvider(selected, otherTenant)

    await withPolicyDatabase(provider, async (owned) => {
      const original = owned.open()
      const request: CheckoutRequest = {
        planId: "single-20",
        currency: selected === "creem" ? "USD" : "GBP",
        requestId: randomUUID(),
        quizId,
      }
      const first = await owned.wait(
        original.createCheckout(otherTenant, request),
        "explicit policy fixture checkout",
      )
      const reserved = readIntent(original)

      // Deliberate trusted test fixture. No historical customer is classified by this update.
      expect(
        original.database.sql
          .prepare(
            "UPDATE billing_intents SET unique_participants=0 WHERE id=? AND tenant_id=? AND completed=0",
          )
          .run(reserved.id, otherTenant).changes,
      ).toBe(1)
      owned.close(original)
      const reopened = owned.open()

      expect(readIntent(reopened)).toMatchObject({
        id: reserved.id,
        tenant_id: otherTenant,
        unique_participants: 0,
        completed: 0,
      })
      await owned.wait(
        provider.complete(reopened),
        "explicit zero completion after reopen",
      )
      const granted = readGrant(reopened)
      const completedIntent = readIntent(reopened)
      const observedFinancial = financialState(reopened)

      console.info(
        "TQL_INTENT_POLICY_EXPLICIT_ZERO_BEFORE_ASSERT",
        JSON.stringify({
          id,
          reservedPolicy: completedIntent.unique_participants,
          grantedPolicy: granted.unique_participants,
          tenantMatches: granted.tenant_id === otherTenant,
          sourceMatches: granted.source_quiz_id === quizId,
          expiryDeltaMs: granted.expires_at - granted.starts_at,
          grants: observedFinancial.grants.length,
          purchases: observedFinancial.purchases.length,
          financialFacts: observedFinancial.facts.length,
          scope:
            "synthetic fixture / real provider completion / before policy assertion",
        }),
      )
      expect(granted).toMatchObject({
        tenant_id: otherTenant,
        source_quiz_id: quizId,
        participants: 20,
        unique_participants: 0,
        revoked: 0,
      })
      expect(granted.expires_at - granted.starts_at).toBe(30 * dayMs)
      const licence = required(
        reopened.snapshot(otherTenant).eventLicences?.at(0),
        "explicit legacy fixture licence",
      )

      expect(licence).not.toHaveProperty("uniqueParticipantsUsed")
      expect(licence).not.toHaveProperty("practiceParticipantLimit")
      expect(reopened.snapshot(tenant).eventLicences).toEqual([])
      const beforeReplay = financialState(reopened)

      // Opposite test-only snapshot on a completed intent must not rewrite an issued grant.
      expect(
        reopened.database.sql
          .prepare(
            "UPDATE billing_intents SET unique_participants=1 WHERE id=? AND completed=1",
          )
          .run(reserved.id).changes,
      ).toBe(1)
      await owned.wait(
        provider.complete(reopened),
        "completed grant replay with opposite test snapshot",
      )
      const replay = await owned.wait(
        reopened.createCheckout(otherTenant, request),
        "completed explicit legacy retry",
      )

      expect(replay.transactionId).toBe(first.transactionId)
      expect(replay.completed).toBe(true)
      expect(financialState(reopened)).toEqual(beforeReplay)
      expect(readGrant(reopened).unique_participants).toBe(0)
      expect(provider.synthetic.posts).toHaveLength(1)
      expect(provider.synthetic.unexpected).toEqual([])
      console.info(
        "TQL_INTENT_POLICY_OBSERVATION",
        JSON.stringify({
          id,
          fixturePolicy: 0,
          grantedPolicy: granted.unique_participants,
          replayPreserved: true,
          historicalClassification: "NOT_PERFORMED",
        }),
      )
    })
  })

  it.each([
    ["TQL-02-POLICY-REPLAY-LEGACY-GRANT", false, true],
    ["TQL-02-POLICY-REPLAY-UNIQUE-GRANT", true, false],
  ] as const)("%s", async (id, originalPolicy, oppositePolicy) => {
    const provider = new PolicyProvider("paddle")

    await withPolicyDatabase(
      provider,
      (owned) =>
        new Promise<void>((resolve) => {
          const billing = owned.open()
          const plan = required(provider.config.catalog.at(0), "event plan")
          const original = {
            id: "policy-existing-grant",
            transactionId: "policy-existing-transaction",
            tenantId: tenant,
            sourceQuizId: quizId,
            plan,
            startsAt: Date.now(),
            expiresAt: null,
            uniqueParticipants: originalPolicy,
          }
          const other = {
            ...original,
            id: "policy-other-grant",
            transactionId: "policy-other-transaction",
            tenantId: otherTenant,
            uniqueParticipants: oppositePolicy,
          }

          recordPurchase(billing.database, original)
          recordPurchase(billing.database, other)
          billing.database.sql
            .prepare(
              "INSERT INTO billing_games(game_id,tenant_id,grant_id,participants,started_at,phone_minutes,source_quiz_id,room_mode) VALUES (?,?,?,?,?,?,?,?)",
            )
            .run(
              "synthetic-started-room",
              tenant,
              original.id,
              20,
              original.startsAt,
              0,
              quizId,
              "live",
            )
          billing.database.sql
            .prepare(
              "INSERT INTO billing_participants(game_id,identity) VALUES (?,?)",
            )
            .run("synthetic-started-room", "synthetic-retained-room-identity")

          if (originalPolicy) {
            billing.database.sql
              .prepare(
                "INSERT INTO billing_grant_participants(grant_id,mode,identity) VALUES (?,?,?)",
              )
              .run(original.id, "live", "synthetic-retained-live-identity")
          }

          const before = financialState(billing)

          expect(before.grants).toHaveLength(2)
          expect(before.purchases).toHaveLength(2)
          expect(before.participants).toHaveLength(originalPolicy ? 1 : 0)
          expect(before.games).toHaveLength(1)
          expect(before.roomParticipants).toHaveLength(1)
          expect(
            billing.database.sql
              .prepare(
                "SELECT unique_participants FROM billing_grants WHERE id=?",
              )
              .get(original.id),
          ).toEqual({ unique_participants: Number(originalPolicy) })
          recordPurchase(billing.database, {
            ...original,
            uniqueParticipants: oppositePolicy,
          })

          expect(
            financialState(billing),
            "A repeated purchase cannot alter issued policy, source, dates, usage or another tenant",
          ).toEqual(before)
          expect(provider.requests).toEqual([])
          console.info(
            "TQL_INTENT_POLICY_OBSERVATION",
            JSON.stringify({
              id,
              originalPolicy: Number(originalPolicy),
              replayInputPolicy: Number(oppositePolicy),
              issuedGrantPreserved: true,
              otherTenantPreserved: true,
            }),
          )

          resolve()
        }),
    )
  })
})
