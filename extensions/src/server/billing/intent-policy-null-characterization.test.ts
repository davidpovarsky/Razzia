import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  PolicyProvider,
  quizId,
  readGrant,
  readIntent,
  tenant,
  withPolicyDatabase,
} from "./intent-policy-test-fixture"

beforeEach(() => {
  vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "30")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// These are implementation characterizations, deliberately excluded from C2 business acceptance.
// The proposal maps an unresolved NULL to undefined, then insertGrant defaults to policy 1.
// No authority has established that this is correct for any historical customer.
describe("BLOCKED business acceptance — unresolved NULL fulfillment characterization", () => {
  it.each([
    ["TQL-02-POLICY-NULL-PADDLE-CHARACTERIZATION", "paddle"],
    ["TQL-02-POLICY-NULL-STRIPE-CHARACTERIZATION", "stripe"],
    ["TQL-02-POLICY-NULL-CREEM-CHARACTERIZATION", "creem"],
  ] as const)("%s", async (id, selected) => {
    const provider = new PolicyProvider(selected)

    await withPolicyDatabase(provider, async (owned) => {
      const original = owned.open()

      await owned.wait(
        original.createCheckout(tenant, {
          planId: "single-20",
          currency: selected === "creem" ? "USD" : "GBP",
          requestId: randomUUID(),
          quizId,
        }),
        "unresolved synthetic snapshot checkout",
      )
      const reserved = readIntent(original)

      // A synthetic unknown row only; this is not a classification of the archived six intents.
      expect(
        original.database.sql
          .prepare(
            "UPDATE billing_intents SET unique_participants=NULL WHERE id=? AND completed=0",
          )
          .run(reserved.id).changes,
      ).toBe(1)
      owned.close(original)
      const reopened = owned.open()

      expect(readIntent(reopened)).toMatchObject({
        id: reserved.id,
        unique_participants: null,
        completed: 0,
      })
      await owned.wait(
        provider.complete(reopened),
        "characterize existing NULL fallback",
      )
      const granted = readGrant(reopened)

      console.info(
        "TQL_INTENT_POLICY_NULL_CHARACTERIZATION",
        JSON.stringify({
          id,
          reservedPolicy: null,
          observedGrantPolicy: granted.unique_participants,
          businessAcceptance: "BLOCKED_UNKNOWN",
          historicalOfferedTerms: "NOT_ESTABLISHED",
          scope: "synthetic fixture only",
        }),
      )
      expect(readIntent(reopened)).toMatchObject({
        id: reserved.id,
        unique_participants: null,
        completed: 1,
      })
      expect(granted).toMatchObject({
        tenant_id: tenant,
        source_quiz_id: quizId,
        unique_participants: 1,
      })
      expect(provider.synthetic.posts).toHaveLength(1)
      expect(provider.synthetic.unexpected).toEqual([])
    })
  })
})
