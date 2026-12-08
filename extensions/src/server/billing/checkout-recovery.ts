import { createHash } from "node:crypto"
import { z } from "zod"
import type { BillingDatabase } from "./database"
import { BillingError } from "./errors"

// Stripe may discard idempotency keys after 24 hours. Keep an hour of margin;
// never turn an old, uncertain purchase into a new checkout automatically.
// Creem documents request_id retries but publishes no retention SLA, so the
// same conservative application limit applies and provider acceptance is gated.
const replayWindowMs = 23 * 60 * 60 * 1000

export class CheckoutRecovery {
  private readonly db: BillingDatabase

  constructor(db: BillingDatabase) {
    this.db = db
    db.sql.exec(`CREATE TABLE IF NOT EXISTS billing_checkout_requests (
      intent_id TEXT PRIMARY KEY REFERENCES billing_intents(id),
      provider_scope TEXT NOT NULL, request_json TEXT NOT NULL,
      first_sent_at INTEGER NOT NULL);`)
  }

  static scope(
    provider: string,
    config: { environment: string; apiKey: string; accountId?: string },
  ) {
    const { environment, apiKey, accountId = "" } = config

    // A changed credential may address a different merchant. Persist only its
    // fingerprint; never replay an uncertain request into a different account.
    return [
      provider,
      environment,
      accountId,
      createHash("sha256").update(apiKey).digest("hex"),
    ].join(":")
  }

  remember(intentId: string, scope: string, body: Record<string, unknown>) {
    this.db.sql
      .prepare(
        "INSERT INTO billing_checkout_requests(intent_id,provider_scope,request_json,first_sent_at) VALUES (?,?,?,?)",
      )
      .run(intentId, scope, JSON.stringify(body), Date.now())
  }

  request(intentId: string, scope: string): Record<string, unknown> {
    const row = this.db.sql
      .prepare(
        "SELECT provider_scope,request_json,first_sent_at FROM billing_checkout_requests WHERE intent_id=?",
      )
      .get(intentId) as
      | { provider_scope: string; request_json: string; first_sent_at: number }
      | undefined
    const age = row ? Date.now() - row.first_sent_at : -1

    // Legacy requests have no proven original body/account. Leave their signed
    // webhook recovery intact; do not guess parameters or reuse expired keys.
    if (
      !row ||
      row.provider_scope !== scope ||
      age < 0 ||
      age >= replayWindowMs
    ) {
      throw new BillingError("checkoutPending")
    }

    return z.record(z.string(), z.unknown()).parse(JSON.parse(row.request_json))
  }
}
