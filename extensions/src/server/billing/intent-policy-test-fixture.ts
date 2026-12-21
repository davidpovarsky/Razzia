import { createHmac } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { z } from "zod"
import { BillingService } from "./service"
import type { BillingConfig } from "./config"
import {
  SyntheticProvider,
  creemProduct,
  paddlePrice,
  testConfig,
  within,
  type Provider,
} from "./checkout-provider-test-fixture"

export const providers: Provider[] = ["paddle", "stripe", "creem"]

export const tenant = "policy-snapshot-owner"

export const quizId = "policy-snapshot-owned-quiz"

const reserved = z.object({
  id: z.string(),
  tenant_id: z.string(),
  source_quiz_id: z.string().nullable(),
  unique_participants: z.union([z.literal(0), z.literal(1), z.null()]),
})

const intent = reserved.extend({
  plan_json: z.string(),
  price_id: z.string(),
  currency: z.string(),
  transaction_id: z.string().nullable(),
  created_at: z.number().int(),
  completed: z.union([z.literal(0), z.literal(1)]),
})

const grant = z.object({
  id: z.string(),
  tenant_id: z.string(),
  source_quiz_id: z.string().nullable(),
  plan_id: z.string(),
  participants: z.number().int(),
  games: z.number().int(),
  phone_minutes: z.number().int(),
  unique_participants: z.union([z.literal(0), z.literal(1)]),
  starts_at: z.number().int(),
  expires_at: z.number().int(),
  revoked: z.number().int(),
})

export function readIntent(billing: BillingService) {
  return required(
    z
      .array(intent)
      .length(1)
      .parse(
        billing.database.sql.prepare("SELECT * FROM billing_intents").all(),
      )
      .at(0),
    "one actual reserved intent",
  )
}

export function readGrant(billing: BillingService) {
  return required(
    z
      .array(grant)
      .length(1)
      .parse(billing.database.sql.prepare("SELECT * FROM billing_grants").all())
      .at(0),
    "one actual fulfilled grant",
  )
}

export function financialState(billing: BillingService) {
  return {
    grants: billing.database.sql
      .prepare("SELECT * FROM billing_grants ORDER BY id")
      .all(),
    purchases: billing.database.sql
      .prepare("SELECT * FROM billing_purchases ORDER BY transaction_id")
      .all(),
    facts: billing.database.sql
      .prepare("SELECT * FROM billing_financial_facts ORDER BY transaction_id")
      .all(),
    participants: billing.database.sql
      .prepare(
        "SELECT * FROM billing_grant_participants ORDER BY grant_id,mode,identity",
      )
      .all(),
    games: billing.database.sql
      .prepare("SELECT * FROM billing_games ORDER BY game_id")
      .all(),
    roomParticipants: billing.database.sql
      .prepare("SELECT * FROM billing_participants ORDER BY game_id,identity")
      .all(),
  }
}

export function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`Missing synthetic fixture value: ${label}`)
  }

  return value
}

/** Actual service/SQLite, with a finite synthetic transport and no network fallback. */
export class PolicyProvider {
  readonly synthetic: SyntheticProvider
  readonly config: BillingConfig
  readonly postReservations: Array<z.infer<typeof reserved>> = []
  readonly requests: Array<{ method: string; path: string }> = []
  private billing: BillingService | undefined
  private paid = false
  private paidAt: number | undefined
  private eventSequence = 0

  constructor(
    readonly provider: Provider,
    readonly tenantId = tenant,
  ) {
    const currency = provider === "creem" ? "USD" : "GBP"
    this.synthetic = new SyntheticProvider(currency)
    this.config = testConfig(
      provider === "creem" ? "creem" : "paddle",
      currency,
      provider === "stripe",
    )
  }

  attach(billing: BillingService) {
    this.billing = billing
  }

  private originalPost() {
    const post = required(this.synthetic.posts.at(0), "original checkout")

    if (this.synthetic.posts.length !== 1 || post.provider !== this.provider) {
      throw new Error(
        "Synthetic fixture requires one original selected-provider checkout",
      )
    }

    return post
  }

  readonly request: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = init?.method ?? "GET"

    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      ![
        "sandbox-api.paddle.com",
        "api.stripe.com",
        "test-api.creem.io",
      ].includes(url.hostname)
    ) {
      throw new Error(
        "Policy fixture rejects every unconfigured synthetic origin",
      )
    }

    if (this.requests.length >= 32) {
      throw new Error(
        "Synthetic policy case exceeded its finite request inventory",
      )
    }

    this.requests.push({ method, path: url.pathname })

    if (method === "POST") {
      const billing = required(this.billing, "attached SQLite owner")
      const rows = billing.database.sql
        .prepare(
          "SELECT id,tenant_id,source_quiz_id,unique_participants FROM billing_intents",
        )
        .all()

      if (rows.length !== 1) {
        throw new Error(
          "Checkout must reserve exactly one intent before its provider POST",
        )
      }

      this.postReservations.push(reserved.parse(rows.at(0)))
    }

    if (
      this.paid &&
      method === "GET" &&
      url.hostname === "api.stripe.com" &&
      url.pathname === "/v1/payment_intents/pi_PolicySnapshotPayment"
    ) {
      return Response.json({
        id: "pi_PolicySnapshotPayment",
        livemode: false,
        currency: "gbp",
        amount: 5000,
        amount_received: 5000,
        status: "succeeded",
        metadata: { tadazz_intent_id: this.originalPost().intentId },
      })
    }

    if (
      this.paid &&
      method === "GET" &&
      url.hostname === "test-api.creem.io" &&
      url.pathname === "/v1/checkouts"
    ) {
      const post = this.originalPost()

      if (url.searchParams.get("checkout_id") !== post.transactionId) {
        throw new Error("Synthetic settlement must use its original checkout")
      }

      const checkout = required(
        this.synthetic.creemSessions.get(post.transactionId),
        "original Creem checkout",
      )

      return Response.json({
        ...checkout,
        status: "completed",
        order: {
          id: "ord_PolicySnapshotPayment",
          mode: "test",
          product: creemProduct,
          amount: 6013,
          currency: "USD",
          status: "paid",
          amount_due: 6013,
          amount_paid: 6013,
          discount_amount: 0,
        },
      })
    }

    return this.synthetic.request(input, init)
  }

  async complete(billing: BillingService) {
    const post = this.originalPost()
    this.paid = true
    this.paidAt ??= Date.now()

    if (this.provider === "paddle") {
      this.eventSequence += 1
      const payload = JSON.stringify({
        event_id: `evt_${String(this.eventSequence).padStart(26, "0")}`,
        event_type: "transaction.completed",
        occurred_at: new Date(this.paidAt).toISOString(),
        data: {
          id: post.transactionId,
          status: "completed",
          customer_id: `ctm_${"p".repeat(26)}`,
          currency_code: "GBP",
          items: [{ price: { id: paddlePrice }, quantity: 1 }],
          origin: "api",
          custom_data: { tadazz_intent_id: post.intentId },
        },
      })
      const now = Date.now()
      const timestamp = Math.floor(now / 1000)
      const signature = createHmac("sha256", this.config.webhookSecret)
        .update(`${timestamp}:${payload}`)
        .digest("hex")
      billing.inbox.receive(payload, `ts=${timestamp};h1=${signature}`, now)

      return
    }

    if (this.provider === "stripe") {
      const session = required(
        this.synthetic.stripeSessions.get(post.transactionId),
        "original Stripe checkout",
      )
      this.synthetic.stripeSessions.set(post.transactionId, {
        ...session,
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_PolicySnapshotPayment",
        automatic_tax: { enabled: true, status: "complete" },
      })
      await within(
        required(billing.stripe, "Stripe service").status(
          this.tenantId,
          post.transactionId,
        ),
        "canonical synthetic Stripe completion",
      )

      return
    }

    await within(
      required(billing.creem, "Creem service").status(
        this.tenantId,
        post.transactionId,
      ),
      "canonical synthetic Creem completion",
    )
  }
}

interface Owned {
  open: () => BillingService
  close: (billing: BillingService) => void
  wait: <T>(promise: Promise<T>, label: string) => Promise<T>
}

export async function withPolicyDatabase(
  provider: PolicyProvider,
  run: (owned: Owned) => Promise<void>,
) {
  const directory = mkdtempSync(join(tmpdir(), "tql-intent-policy-"))
  const opened = new Set<BillingService>()
  const inFlight: Array<Promise<unknown>> = []
  const failures: unknown[] = []
  let bodyFailed = false
  let bodyError: unknown = undefined

  try {
    await run({
      open: () => {
        const billing = new BillingService(
          provider.config,
          join(directory, "billing.sqlite"),
          provider.request,
        )
        opened.add(billing)
        provider.attach(billing)

        return billing
      },
      close: (billing) => {
        billing.close()
        opened.delete(billing)
      },
      wait: <T>(promise: Promise<T>, label: string) => {
        inFlight.push(promise)

        return within(promise, label)
      },
    })
  } catch (error) {
    bodyFailed = true
    bodyError = error
  } finally {
    try {
      await within(
        Promise.allSettled(inFlight),
        "owned policy operations before SQLite close",
      )
    } catch (error) {
      failures.push(error)
    }

    for (const billing of opened) {
      try {
        billing.close()
      } catch (error) {
        failures.push(error)
      }
    }

    try {
      rmSync(directory, { recursive: true, force: true })
    } catch (error) {
      failures.push(error)
    }
  }

  if (bodyFailed || failures.length) {
    throw new AggregateError(
      bodyFailed ? [bodyError, ...failures] : failures,
      "Policy fixture preserves original failure and owned cleanup failures",
    )
  }
}
