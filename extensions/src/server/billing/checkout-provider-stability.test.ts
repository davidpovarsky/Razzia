import { createHmac, randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { BillingService } from "./service"
import { BillingError } from "./errors"
import {
  isPrimaryBillingCheckoutConfigured,
  type BillingConfig,
} from "./config"
import {
  PriceBarrier,
  SyntheticProvider,
  input,
  intentKey,
  testConfig,
  within,
  paddlePrice,
  stripePrice,
  stripeProduct,
  type Provider,
} from "./checkout-provider-test-fixture"

type Outcome<T> =
  { kind: "success"; value: T } | { kind: "error"; error: unknown }

function observe<T>(promise: Promise<T>): Promise<Outcome<T>> {
  return promise.then(
    (value) => ({ kind: "success" as const, value }),
    (error: unknown) => ({ kind: "error" as const, error }),
  )
}

function outcomeRecord<T>(outcome: Outcome<T>) {
  return outcome.kind === "success"
    ? { kind: outcome.kind, value: outcome.value }
    : {
        kind: outcome.kind,
        error:
          outcome.error instanceof BillingError
            ? { message: outcome.error.message, status: outcome.error.status }
            : { message: "unexpected non-billing failure" },
      }
}

function state(billing: BillingService) {
  return {
    intents: billing.database.sql
      .prepare(
        "SELECT id,tenant_id,source_quiz_id,transaction_id,completed FROM billing_intents ORDER BY id",
      )
      .all(),
    purchases: billing.database.sql
      .prepare("SELECT * FROM billing_purchases ORDER BY transaction_id")
      .all(),
    grants: billing.database.sql
      .prepare("SELECT * FROM billing_grants ORDER BY id")
      .all(),
  }
}

function pending(outcome: Outcome<unknown>) {
  expect(
    outcome.kind,
    "FINANCIAL_IDENTITY: an unavailable or competing owner must stay explicitly pending",
  ).toBe("error")

  if (outcome.kind === "error") {
    expect(outcome.error).toBeInstanceOf(BillingError)
    expect(outcome.error).toMatchObject({
      status: 409,
      message: "extensions:billing.errors.checkoutPending",
    })
  }
}

function printObservation(id: string, value: object) {
  console.info(
    "TQL_PROVIDER_BINDING_OBSERVATION",
    JSON.stringify({
      id,
      scope:
        "actual BillingService and independent SQLite connections; synthetic provider only",
      ...value,
    }),
  )
}

interface Owned {
  open: (config: BillingConfig, provider: SyntheticProvider) => BillingService
  close: (service: BillingService) => void
  track: <T>(promise: Promise<T>) => Promise<Outcome<T>>
  barrier: (provider: SyntheticProvider, selected: Provider) => PriceBarrier
}

async function withOwned(run: (owned: Owned) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), "tql-provider-binding-"))
  const services = new Set<BillingService>()
  const inFlight: Array<Promise<unknown>> = []
  const barriers: PriceBarrier[] = []
  const cleanupFailures: unknown[] = []
  let bodyFailed = false
  let bodyFailure: unknown = undefined

  try {
    const path = join(directory, "billing.sqlite")
    const owned: Owned = {
      open: (config, provider) => {
        expect(
          isPrimaryBillingCheckoutConfigured(config),
          "Fixture requires a valid primary-provider configuration",
        ).toBe(true)
        const service = new BillingService(config, path, provider.request)
        services.add(service)

        return service
      },
      close: (service) => {
        service.close()
        services.delete(service)
      },
      track: <T>(promise: Promise<T>) => {
        const captured = observe(promise)
        inFlight.push(captured)

        return captured
      },
      barrier: (provider, selected) => {
        const barrier = new PriceBarrier()
        barriers.push(barrier)
        provider.barriers.set(selected, barrier)

        return barrier
      },
    }
    await run(owned)
  } catch (error) {
    bodyFailed = true
    bodyFailure = error
  } finally {
    for (const barrier of barriers) {
      barrier.release()
    }

    try {
      await within(
        Promise.all(inFlight),
        "owned pending operations after all barriers released",
      )
    } catch (error) {
      cleanupFailures.push(error)
    } finally {
      try {
        for (const service of services) {
          try {
            service.close()
          } catch (error) {
            cleanupFailures.push(error)
          }
        }
      } finally {
        try {
          rmSync(directory, { recursive: true, force: true })
        } catch (error) {
          cleanupFailures.push(error)
        }
      }
    }
  }

  if (bodyFailed) {
    if (cleanupFailures.length) {
      throw new AggregateError(
        [bodyFailure, ...cleanupFailures],
        "Original case failure with owned cleanup failure",
      )
    }

    throw bodyFailure
  }

  if (cleanupFailures.length) {
    throw new AggregateError(cleanupFailures, "Owned SQLite cleanup failed")
  }
}

describe("Checkout request provider stability — real service and SQLite", () => {
  it("TQL-02-PROVIDER-RETRY-KNOWN", async () => {
    await withOwned(async (owned) => {
      const provider = new SyntheticProvider("GBP")
      const original = owned.open(testConfig("paddle", "GBP"), provider)
      const request = input("GBP", randomUUID())
      const first = await within(
        owned.track(original.createCheckout("owner-a", request)),
        "original Paddle checkout",
      )
      const before = state(original)
      owned.close(original)
      const reopened = owned.open(testConfig("paddle", "GBP", true), provider)
      const retry = await within(
        owned.track(reopened.createCheckout("owner-a", request)),
        "known retry",
      )
      const after = state(reopened)
      printObservation("TQL-02-PROVIDER-RETRY-KNOWN", {
        first: outcomeRecord(first),
        retry: outcomeRecord(retry),
        before,
        after,
        posts: provider.posts,
        unexpected: provider.unexpected,
      })

      expect(first.kind).toBe("success")
      expect(
        retry.kind,
        "FINANCIAL_IDENTITY: retry must recover the original checkout, not create or conflict with a new provider attempt",
      ).toBe("success")
      expect(
        retry,
        "FINANCIAL_IDENTITY: transaction ID and completion state must remain the original checkout",
      ).toEqual(first)
      expect(
        provider.posts.map((post) => post.provider),
        "FINANCIAL_INVARIANT: no second provider checkout for the same tenant/request",
      ).toEqual(["paddle"])
      expect(after).toEqual(before)
      expect(provider.unexpected).toEqual([])
    })
  })

  it("TQL-02-PROVIDER-RETRY-LOST-RESPONSE", async () => {
    await withOwned(async (owned) => {
      const provider = new SyntheticProvider("GBP")
      provider.loseNextPaddlePostResponse = true
      const original = owned.open(testConfig("paddle", "GBP"), provider)
      const request = input("GBP", randomUUID())
      const first = await within(
        owned.track(original.createCheckout("owner-a", request)),
        "lost Paddle response",
      )
      const before = state(original)
      owned.close(original)
      const reopened = owned.open(testConfig("paddle", "GBP", true), provider)
      const requestsBefore = provider.requests.length
      const retry = await within(
        owned.track(reopened.createCheckout("owner-a", request)),
        "uncertain retry",
      )
      const after = state(reopened)
      const requestsAfterRetry = provider.requests.length
      const originalPost = provider.posts.find(
        (post) => post.provider === "paddle",
      )

      if (!originalPost) {
        throw new Error(
          "Lost-response fixture must record its original Paddle creation",
        )
      }

      const now = Date.now()
      const completion = JSON.stringify({
        event_id: `evt_${"c".repeat(26)}`,
        event_type: "transaction.completed",
        occurred_at: new Date(now).toISOString(),
        data: {
          id: originalPost.transactionId,
          status: "completed",
          customer_id: `ctm_${"c".repeat(26)}`,
          currency_code: "GBP",
          items: [{ price: { id: paddlePrice }, quantity: 1 }],
          origin: "api",
          custom_data: { tadazz_intent_id: originalPost.intentId },
        },
      })
      const timestamp = Math.floor(now / 1000)
      const signature = createHmac("sha256", reopened.config.webhookSecret)
        .update(`${timestamp}:${completion}`)
        .digest("hex")
      reopened.inbox.receive(completion, `ts=${timestamp};h1=${signature}`, now)
      const recovered = state(reopened)
      const recoveredRetry = await within(
        owned.track(reopened.createCheckout("owner-a", request)),
        "original completion retry",
      )
      printObservation("TQL-02-PROVIDER-RETRY-LOST-RESPONSE", {
        first: outcomeRecord(first),
        retry: outcomeRecord(retry),
        before,
        after,
        recovered,
        recoveredRetry: outcomeRecord(recoveredRetry),
        posts: provider.posts,
        newRequests: requestsAfterRetry - requestsBefore,
        unexpected: provider.unexpected,
      })

      expect(first.kind).toBe("error")

      if (first.kind === "error") {
        expect(first.error).toBeInstanceOf(BillingError)
        expect(first.error).toMatchObject({
          status: 502,
          message: "extensions:billing.errors.providerUnavailable",
        })
      }

      expect(before.intents).toHaveLength(1)
      expect(before.intents[0]).toMatchObject({
        transaction_id: null,
        completed: 0,
      })
      pending(retry)
      expect(
        provider.posts.map((post) => post.provider),
        "FINANCIAL_INVARIANT: an uncertain purchase cannot start a second provider checkout",
      ).toEqual(["paddle"])
      expect(requestsAfterRetry).toBe(requestsBefore)
      expect(after).toEqual(before)
      expect(recovered.intents).toHaveLength(1)
      expect(recovered.intents[0]).toMatchObject({
        transaction_id: originalPost.transactionId,
        completed: 1,
        source_quiz_id: request.quizId,
      })
      expect(recovered.purchases).toHaveLength(1)
      expect(recovered.grants).toHaveLength(1)
      expect(recovered.grants[0]).toMatchObject({
        tenant_id: "owner-a",
        source_quiz_id: request.quizId,
        participants: 20,
      })
      expect(recoveredRetry).toEqual({
        kind: "success",
        value: { transactionId: originalPost.transactionId, completed: true },
      })
      expect(provider.unexpected).toEqual([])
    })
  })

  it("TQL-02-PROVIDER-OWNER-UNAVAILABLE", async () => {
    await withOwned(async (owned) => {
      const provider = new SyntheticProvider("USD")
      const original = owned.open(testConfig("paddle", "USD"), provider)
      const request = input("USD", randomUUID())
      const first = await within(
        owned.track(original.createCheckout("owner-a", request)),
        "original USD Paddle checkout",
      )
      const before = state(original)
      owned.close(original)
      const changed = owned.open(testConfig("creem", "USD"), provider)
      const requestsBefore = provider.requests.length
      const retry = await within(
        owned.track(changed.createCheckout("owner-a", request)),
        "unavailable owner",
      )
      const after = state(changed)
      printObservation("TQL-02-PROVIDER-OWNER-UNAVAILABLE", {
        first: outcomeRecord(first),
        retry: outcomeRecord(retry),
        before,
        after,
        posts: provider.posts,
        newRequests: provider.requests.length - requestsBefore,
        unexpected: provider.unexpected,
      })

      expect(first.kind).toBe("success")
      pending(retry)
      expect(provider.requests).toHaveLength(requestsBefore)
      expect(provider.posts.map((post) => post.provider)).toEqual(["paddle"])
      expect(after).toEqual(before)
      expect(provider.unexpected).toEqual([])
    })
  })

  it("TQL-02-PROVIDER-OWNER-AMBIGUOUS", async () => {
    await withOwned(async (owned) => {
      const provider = new SyntheticProvider("GBP")
      const old = owned.open(testConfig("paddle", "GBP"), provider)
      const request = input("GBP", randomUUID())
      const first = await within(
        owned.track(old.createCheckout("owner-a", request)),
        "original owner before ambiguous fixture",
      )
      owned.close(old)
      const changed = owned.open(testConfig("paddle", "GBP", true), provider)
      const stripeIntent = intentKey("stripe", "owner-a", request.requestId)
      const session = provider.seedStripeSession(stripeIntent)
      const config = testConfig("paddle", "GBP", true)
      const plan = config.stripe?.catalog[0]

      if (!plan) {
        throw new Error("Synthetic Stripe plan is required")
      }

      // Explicit historical two-owner fixture, not a second production checkout.
      changed.database.transaction(() => {
        changed.database.sql
          .prepare(
            "INSERT INTO billing_intents(id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id,transaction_id) VALUES (?,?,?,?,?,?,?,?)",
          )
          .run(
            stripeIntent,
            "owner-a",
            JSON.stringify(plan),
            stripePrice,
            "GBP",
            Date.now(),
            request.quizId ?? null,
            session.id,
          )
        changed.database.sql
          .prepare(
            "INSERT INTO billing_stripe_intents(intent_id,product_id,automatic_tax) VALUES (?,?,?)",
          )
          .run(stripeIntent, stripeProduct, 1)
        changed.database.sql
          .prepare(
            "INSERT INTO billing_stripe_sessions(session_id,intent_id,session_url,payment_intent_id) VALUES (?,?,?,?)",
          )
          .run(session.id, stripeIntent, session.url ?? null, null)
      })
      const before = state(changed)
      const requestsBefore = provider.requests.length
      const retry = await within(
        owned.track(changed.createCheckout("owner-a", request)),
        "ambiguous owner",
      )
      const after = state(changed)
      printObservation("TQL-02-PROVIDER-OWNER-AMBIGUOUS", {
        first: outcomeRecord(first),
        retry: outcomeRecord(retry),
        before,
        after,
        newRequests: provider.requests.length - requestsBefore,
        posts: provider.posts,
        unexpected: provider.unexpected,
      })

      expect(first.kind).toBe("success")
      expect(before.intents).toHaveLength(2)
      pending(retry)
      expect(provider.requests).toHaveLength(requestsBefore)
      expect(after).toEqual(before)
      expect(provider.unexpected).toEqual([])
    })
  })

  it.each([
    ["TQL-02-PROVIDER-RACE-STRIPE-PADDLE-FIRST", "stripe", "paddle"],
    ["TQL-02-PROVIDER-RACE-STRIPE-STRIPE-FIRST", "stripe", "stripe"],
    ["TQL-02-PROVIDER-RACE-CREEM-PADDLE-FIRST", "creem", "paddle"],
    ["TQL-02-PROVIDER-RACE-CREEM-CREEM-FIRST", "creem", "creem"],
  ] as const)("%s", async (id, later, winner) => {
    await withOwned(async (owned) => {
      const currency = later === "stripe" ? "GBP" : "USD"
      const provider = new SyntheticProvider(currency)
      const paddleGate = owned.barrier(provider, "paddle")
      const laterGate = owned.barrier(provider, later)
      const first = owned.open(testConfig("paddle", currency), provider)
      const second = owned.open(
        later === "stripe"
          ? testConfig("paddle", "GBP", true)
          : testConfig("creem", "USD"),
        provider,
      )
      const request = input(currency, randomUUID())
      let firstSourceChecks = 0
      let secondSourceChecks = 0
      const firstPending = owned.track(
        first.createCheckout("owner-a", request, () => {
          firstSourceChecks += 1
        }),
      )
      const secondPending = owned.track(
        second.createCheckout("owner-a", request, () => {
          secondSourceChecks += 1
        }),
      )
      await within(
        Promise.all([paddleGate.entered, laterGate.entered]),
        "both pre-intent provider GETs",
      )
      const atBarrier = state(first)
      const distinctConnections = first.database.sql !== second.database.sql

      if (winner === "paddle") {
        paddleGate.release()
        await within(firstPending, "Paddle winner completes")
        laterGate.release()
      } else {
        laterGate.release()
        await within(secondPending, "later-provider winner completes")
        paddleGate.release()
      }

      const [firstOutcome, secondOutcome] = await within(
        Promise.all([firstPending, secondPending]),
        "both terminal purchase outcomes",
      )
      const after = state(first)
      const observation = {
        distinctConnections,
        atBarrier,
        after,
        winner,
        firstSourceChecks,
        secondSourceChecks,
        first: outcomeRecord(firstOutcome),
        second: outcomeRecord(secondOutcome),
        posts: provider.posts,
        unexpected: provider.unexpected,
      }
      printObservation(id, observation)

      expect(distinctConnections).toBe(true)
      expect(atBarrier.intents).toEqual([])
      expect(
        provider.posts.length,
        "FINANCIAL_INVARIANT: exactly one provider checkout POST after both pre-intent GET barriers",
      ).toBe(1)
      expect(provider.posts[0]?.provider).toBe(winner)
      expect(after.intents).toHaveLength(1)
      expect(after.intents[0]).toMatchObject({
        tenant_id: "owner-a",
        source_quiz_id: request.quizId,
        completed: 0,
        transaction_id: provider.posts[0]?.transactionId,
      })
      expect(after.grants).toEqual([])
      expect(after.purchases).toEqual([])
      expect(winner === "paddle" ? firstOutcome.kind : secondOutcome.kind).toBe(
        "success",
      )
      pending(winner === "paddle" ? secondOutcome : firstOutcome)
      expect(firstSourceChecks).toBe(winner === "paddle" ? 1 : 0)
      expect(secondSourceChecks).toBe(winner === "paddle" ? 0 : 1)
      expect(provider.unexpected).toEqual([])
    })
  })

  it("TQL-02-PROVIDER-FRESH-AND-TENANT-ISOLATION", async () => {
    await withOwned(async (owned) => {
      const provider = new SyntheticProvider("GBP")
      const old = owned.open(testConfig("paddle", "GBP"), provider)
      const oldRequest = input("GBP", randomUUID())
      const first = await within(
        owned.track(old.createCheckout("owner-a", oldRequest)),
        "tenant A original",
      )
      owned.close(old)
      const current = owned.open(testConfig("paddle", "GBP", true), provider)
      const fresh = await within(
        owned.track(
          current.createCheckout("owner-a", input("GBP", randomUUID())),
        ),
        "fresh request",
      )
      const foreign = await within(
        owned.track(current.createCheckout("owner-b", oldRequest)),
        "other tenant identical request UUID",
      )
      const after = state(current)
      printObservation("TQL-02-PROVIDER-FRESH-AND-TENANT-ISOLATION", {
        first: outcomeRecord(first),
        fresh: outcomeRecord(fresh),
        foreign: outcomeRecord(foreign),
        after,
        posts: provider.posts,
        unexpected: provider.unexpected,
      })

      expect([first.kind, fresh.kind, foreign.kind]).toEqual([
        "success",
        "success",
        "success",
      ])
      expect(provider.posts.map((post) => post.provider)).toEqual([
        "paddle",
        "stripe",
        "stripe",
      ])
      expect(after.intents).toHaveLength(3)
      expect(
        after.intents.filter((row) => row.tenant_id === "owner-a"),
      ).toHaveLength(2)
      expect(
        after.intents.filter((row) => row.tenant_id === "owner-b"),
      ).toHaveLength(1)
      expect(after.grants).toEqual([])
      expect(after.purchases).toEqual([])
      expect(provider.unexpected).toEqual([])
    })
  })
})
