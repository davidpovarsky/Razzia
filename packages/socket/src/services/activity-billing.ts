import type { BillingService } from "@razzia/extensions/server"
import type {
  ActivityEventInput,
  ActivityEventName,
} from "@razzia/common/types/activity"
import { activityContextForAccount } from "./activity-instrumentation"
import { activityPseudonym } from "./activity-privacy"
import { activityEnabled, recordActivity } from "./activity-runtime"
import { billingPlanSchema } from "@razzia/extensions/core"
import { z } from "zod"

type Provider = "stripe" | "creem" | "paddle"
type Row = Record<string, string | number | null>
type Emit = (event: ActivityEventInput) => {
  accepted: boolean
  retryable: boolean
  reason?: string
}
const hash = (kind: string, value: unknown) => {
  const valueHash = activityPseudonym(
    "request",
    `billing:${kind}:${String(value)}`,
  )

  if (!valueHash) {
    throw new Error("Activity HMAC key unavailable")
  }

  return valueHash
}
const iso = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? new Date(value).toISOString()
    : undefined
const providerOf = (transaction: string): Provider => {
  if (transaction.startsWith("stripe:")) {
    return "stripe"
  }

  if (transaction.startsWith("creem:")) {
    return "creem"
  }

  return "paddle"
}
const providerPayload = z.object({
  objectId: z.string().optional(),
  object: z.object({ id: z.string().optional() }).optional(),
  data: z
    .object({
      id: z.string().optional(),
      transaction_id: z.string().optional(),
    })
    .optional(),
})

// Bounded, read-only replay of the existing authoritative ledger. It never calls
// a provider, creates an entitlement, or treats a redirect as paid. Receipts are
// retried until durable acceptance; a fresh process replays safely with stable keys.
export class BillingActivityReconciler {
  private readonly cursors = new Map<string, number>()
  private readonly startedAt: number
  private readonly service: Pick<BillingService, "database">
  private readonly emit: Emit
  constructor(
    service: Pick<BillingService, "database">,
    emit: Emit = recordActivity,
    startedAt = Date.now(),
  ) {
    this.service = service
    this.emit = emit
    this.startedAt = startedAt
  }
  private get db() {
    return this.service.database.sql
  }
  private has(table: string) {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        .get(table),
    )
  }
  // oxlint-disable-next-line eslint/max-params -- One internal normalizer keeps all ledger stream evidence consistent.
  private event(
    name: ActivityEventName,
    tenant: unknown,
    at: unknown,
    key: string,
    metadata: ActivityEventInput["metadata"],
    provenance: string,
    historical = false,
    providerEnvironment?: unknown,
  ): boolean {
    const occurredAt = iso(at)

    if (!occurredAt) {
      return true
    }

    const backfill = historical || Number(at) < this.startedAt
    const identity = hash("event", key)
    const context =
      typeof tenant === "string" ? activityContextForAccount(tenant) : {}

    if (
      backfill &&
      !["staff", "developer", "automated_test"].includes(
        context.actorClass ?? "",
      )
    ) {
      context.actorClass = "unknown"
    }

    let outcome: ActivityEventInput["outcome"] = "success"

    if (name === "checkout.failed") {
      outcome = "failure"
    }

    if (name === "checkout.cancelled") {
      outcome = "cancelled"
    }

    const result = this.emit({
      ...context,
      name,
      occurredAt,
      eventId: `${identity.slice(0, 8)}-${identity.slice(8, 12)}-5${identity.slice(13, 16)}-8${identity.slice(17, 20)}-${identity.slice(20, 32)}`,
      source: backfill ? "backfill" : "provider",
      evidence: backfill ? "historical_source" : "provider_verified",
      ...(providerEnvironment === "sandbox" ? { environment: "test" } : {}),
      outcome,
      dedupKey: key,
      metadata: { ...metadata, provenance },
    })

    return result.accepted || result.reason === "erased"
  }
  // oxlint-disable-next-line eslint/max-params -- Bounded cursor stream query and callback are explicit.
  private scan(
    key: string,
    sql: string,
    emit: (row: Row) => boolean,
    limit: number,
  ) {
    const rows = this.db
      .prepare(sql)
      .all(this.cursors.get(key) ?? 0, limit) as unknown as Row[]
    for (const row of rows) {
      if (!emit(row)) {
        return
      }

      this.cursors.set(key, Number(row.cursor))
    }
    // Streams are immutable insertions. Advance only past durable receipts; a
    // restart starts at zero and uses the durable occurrence keys again. Avoid
    // replaying old invoices on every phone-meter/business commit.
  }
  reconcile(limit = 50) {
    if (!activityPseudonym("request", "billing-key-check")) {
      return
    }

    const bounded = Math.max(1, Math.min(100, Math.trunc(limit)))
    this.scan(
      "settlements",
      `SELECT f.rowid AS cursor,f.* FROM billing_financial_facts f WHERE f.rowid>? ORDER BY f.rowid LIMIT ?`,
      (row) => {
        const transactionId = hash("transaction", row.transaction_id)

        return this.event(
          "checkout.succeeded",
          row.tenant_id,
          row.purchased_at,
          `billing:${transactionId}:paid`,
          {
            provider: row.provider,
            transactionId,
            amountMinor: row.amount_minor,
            currency: row.currency,
          },
          "billing_purchases",
          false,
          row.provider_environment,
        )
      },
      bounded,
    )
    this.scan(
      "grants",
      `SELECT p.rowid AS cursor,p.transaction_id,p.grant_id,p.participants,g.tenant_id,g.plan_id,
      COALESCE(f.purchased_at,g.starts_at) AS at,f.purchased_at,f.provider_environment FROM billing_purchases p
      JOIN billing_grants g ON g.id=p.grant_id LEFT JOIN billing_financial_facts f ON f.transaction_id=p.transaction_id
      WHERE p.rowid>? ORDER BY p.rowid LIMIT ?`,
      (row) => {
        const transactionId = hash("transaction", row.transaction_id)

        return this.event(
          "billing.entitlement.granted",
          row.tenant_id,
          row.at,
          `billing:${transactionId}:grant`,
          {
            provider: providerOf(String(row.transaction_id)),
            transactionId,
            grantId: hash("grant", row.grant_id),
            planId: row.plan_id,
            participantLimit: row.participants,
          },
          "billing_purchases",
          row.purchased_at === null,
          row.provider_environment,
        )
      },
      bounded,
    )
    this.scan(
      "refunds",
      `SELECT r.id AS cursor,r.*,f.tenant_id,f.provider,f.currency,f.provider_environment FROM billing_financial_refunds r
      JOIN billing_financial_facts f ON f.transaction_id=r.transaction_id WHERE r.id>? ORDER BY r.id LIMIT ?`,
      (row) => {
        const transactionId = hash("transaction", row.transaction_id)

        return this.event(
          "billing.refunded",
          row.tenant_id,
          row.refunded_at,
          `billing:${transactionId}:refund:${row.cumulative_minor}`,
          {
            provider: row.provider,
            transactionId,
            amountMinor: row.amount_minor,
            currency: row.currency,
          },
          "billing_purchases",
          false,
          row.provider_environment,
        )
      },
      bounded,
    )
    this.scan(
      "outcomes",
      `SELECT o.rowid AS cursor,o.*,i.tenant_id FROM billing_checkout_outcomes o JOIN billing_intents i ON i.id=o.intent_id
      WHERE o.rowid>? ORDER BY o.rowid LIMIT ?`,
      (row) => {
        const occurrence = hash("outcome", row.id)

        return this.event(
          row.state === "failed" ? "checkout.failed" : "checkout.cancelled",
          row.tenant_id,
          row.occurred_at,
          `billing:outcome:${occurrence}`,
          {
            provider: row.provider,
            intentId: row.intent_id,
            reasonCode: row.state === "failed" ? "payment_failed" : "expired",
          },
          "billing_intents",
        )
      },
      bounded,
    )
    for (const [table, provider] of [
      ["billing_events", "paddle"],
      ["billing_creem_events", "creem"],
      ["billing_stripe_events", "stripe"],
    ] as const) {
      if (!this.has(table)) {
        continue
      }

      this.scan(
        table,
        `SELECT rowid AS cursor,id,payload,received_at FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT ?`,
        (row) => {
          let tenant: string | undefined = undefined

          try {
            const payload = providerPayload.parse(
              JSON.parse(String(row.payload)),
            )
            const { objectId: stripeObjectId } = payload
            let objectId = payload.data?.transaction_id ?? payload.data?.id

            if (provider === "stripe") {
              objectId = stripeObjectId
            }

            if (provider === "creem") {
              objectId = payload.object?.id
            }

            const linked = this.db
              .prepare(
                "SELECT tenant_id FROM billing_intents WHERE transaction_id=?",
              )
              .get(typeof objectId === "string" ? objectId : "") as
              { tenant_id: string } | undefined
            tenant = linked?.tenant_id

            if (!tenant && provider === "stripe") {
              tenant = (
                this.db
                  .prepare(
                    `SELECT i.tenant_id FROM billing_stripe_sessions s JOIN billing_intents i ON i.id=s.intent_id WHERE s.payment_intent_id=?`,
                  )
                  .get(objectId ?? "") as { tenant_id: string } | undefined
              )?.tenant_id
            }
          } catch {
            /* Historical provider metadata can be incomplete; no identity is invented. */
          }

          const providerEventId = hash(`webhook:${provider}`, row.id)

          return this.event(
            "billing.webhook.verified",
            tenant,
            row.received_at,
            `billing:webhook:${providerEventId}`,
            { provider, providerEventId, duplicate: false },
            provider === "stripe" ? "billing_stripe_events" : "billing_events",
          )
        },
        bounded,
      )
    }

    if (this.has("billing_stripe_sessions")) {
      this.scan(
        "legacy-stripe",
        `SELECT p.rowid AS cursor,p.transaction_id,g.tenant_id,g.starts_at,i.plan_json,i.price_id,i.currency
        FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id
        JOIN billing_stripe_sessions s ON p.transaction_id='stripe:'||s.payment_intent_id
        JOIN billing_intents i ON i.id=s.intent_id LEFT JOIN billing_financial_facts f ON f.transaction_id=p.transaction_id
        WHERE p.rowid>? AND f.transaction_id IS NULL AND i.completed=1 ORDER BY p.rowid LIMIT ?`,
        (row) => {
          try {
            const price = billingPlanSchema
              .parse(JSON.parse(String(row.plan_json)))
              .prices.find(
                (value) =>
                  value.priceId === row.price_id &&
                  value.currency === row.currency,
              )

            if (!price || !Number.isSafeInteger(price.amountMinor)) {
              return true
            }

            const transactionId = hash("transaction", row.transaction_id)

            // Native Stripe settlement enforces amount_received == immutable intent price.
            return this.event(
              "checkout.succeeded",
              row.tenant_id,
              row.starts_at,
              `billing:${transactionId}:paid`,
              {
                provider: "stripe",
                transactionId,
                amountMinor: price.amountMinor,
                currency: row.currency,
              },
              "billing_stripe_sessions",
              true,
            )
          } catch {
            return true
          }
        },
        bounded,
      )
    }
  }
}

export function startBillingActivity(
  service: Pick<BillingService, "database">,
) {
  const reconciler = new BillingActivityReconciler(service)
  let closed = false
  let pending: ReturnType<typeof setTimeout> | undefined = undefined
  const run = () => {
    pending = undefined

    if (!closed && activityEnabled()) {
      try {
        reconciler.reconcile()
      } catch {
        /* Independent telemetry store can recover next interval. */
      }
    }
  }
  const previous = service.database.onCommitted
  const schedule = () => {
    previous?.()

    if (!closed && !pending) {
      pending = setTimeout(run, 250)
      pending.unref()
    }
  }
  service.database.onCommitted = schedule
  const timer = setInterval(run, 10_000)
  timer.unref()
  schedule()

  return () => {
    closed = true
    clearInterval(timer)

    if (pending) {
      clearTimeout(pending)
    }

    if (service.database.onCommitted === schedule) {
      service.database.onCommitted = previous
    }
  }
}
