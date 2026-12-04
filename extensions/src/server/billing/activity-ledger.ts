import type { BillingDatabase } from "./database"

// A minimized extension of the existing financial ledger, written in its
// original settlement transaction. No provider payload, card or customer PII.
export interface BillingFinancialFact {
  transactionId: string
  tenantId: string
  provider: "stripe" | "creem" | "paddle"
  amountMinor: number
  currency: string
  purchasedAt: number
  grantId: string
  providerEnvironment?: "live" | "sandbox"
}

export function recordBillingFinancialFact(
  db: BillingDatabase,
  fact: BillingFinancialFact,
) {
  if (
    !Number.isSafeInteger(fact.amountMinor) ||
    fact.amountMinor < 0 ||
    fact.amountMinor > 1e12 ||
    !Number.isSafeInteger(fact.purchasedAt) ||
    !/^[A-Z]{3}$/u.test(fact.currency)
  ) {
    return
  }

  db.sql
    .prepare(
      `INSERT OR IGNORE INTO billing_financial_facts
    (transaction_id,tenant_id,provider,amount_minor,currency,purchased_at,grant_id,provider_environment)
    VALUES(?,?,?,?,?,?,?,?)`,
    )
    .run(
      fact.transactionId,
      fact.tenantId,
      fact.provider,
      fact.amountMinor,
      fact.currency,
      fact.purchasedAt,
      fact.grantId,
      fact.providerEnvironment ?? "unknown",
    )
}

// Refund amounts are cumulative verified provider totals, never inferred from
// a revoked licence or dispute. Each positive delta is persisted in the same
// financial transaction, so retries, reordering and later partials cannot inflate revenue.
// oxlint-disable-next-line eslint/max-params -- Explicit native financial coordinates and cumulative provider amount.
export function recordBillingRefund(
  db: BillingDatabase,
  transactionId: string,
  amountMinor: number,
  at: number,
) {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 0 ||
    amountMinor > 1e12 ||
    !Number.isSafeInteger(at)
  ) {
    return
  }

  const prior = db.sql
    .prepare(
      "SELECT amount_minor,refunded_minor FROM billing_financial_facts WHERE transaction_id=?",
    )
    .get(transactionId) as
    { amount_minor: number; refunded_minor: number } | undefined

  if (
    !prior ||
    amountMinor <= prior.refunded_minor ||
    amountMinor > prior.amount_minor
  ) {
    return
  }

  db.sql
    .prepare(
      `INSERT OR IGNORE INTO billing_financial_refunds(transaction_id,amount_minor,cumulative_minor,refunded_at)
    VALUES(?,?,?,?)`,
    )
    .run(transactionId, amountMinor - prior.refunded_minor, amountMinor, at)
  db.sql
    .prepare(
      `UPDATE billing_financial_facts SET refunded_minor=?,refunded_at=?
    WHERE transaction_id=? AND refunded_minor<? AND amount_minor>=?`,
    )
    .run(amountMinor, at, transactionId, amountMinor, amountMinor)
}

/** Paddle adjustment totals are individual deltas, unlike Stripe/Creem cumulative totals. */
// oxlint-disable-next-line eslint/max-params -- Exact provider adjustment identity, currency and amount remain distinct.
export function recordBillingRefundAdjustment(
  db: BillingDatabase,
  transactionId: string,
  adjustmentId: string,
  amountMinor: number,
  currency: string,
  at: number,
) {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    !Number.isSafeInteger(at)
  ) {
    return
  }

  if (
    db.sql
      .prepare("SELECT 1 FROM billing_refund_adjustments WHERE id=?")
      .get(adjustmentId)
  ) {
    return
  }

  const prior = db.sql
    .prepare(
      "SELECT amount_minor,refunded_minor,currency FROM billing_financial_facts WHERE transaction_id=?",
    )
    .get(transactionId) as
    | { amount_minor: number; refunded_minor: number; currency: string }
    | undefined

  if (
    !prior ||
    prior.currency !== currency ||
    prior.refunded_minor + amountMinor > prior.amount_minor
  ) {
    return
  }

  db.sql
    .prepare("INSERT INTO billing_refund_adjustments VALUES(?,?,?)")
    .run(adjustmentId, transactionId, amountMinor)
  recordBillingRefund(db, transactionId, prior.refunded_minor + amountMinor, at)
}

// oxlint-disable-next-line eslint/max-params -- Native intent, provider, verified state and occurrence time are explicit.
export function recordBillingCheckoutOutcome(
  db: BillingDatabase,
  provider: BillingFinancialFact["provider"],
  intentId: string,
  state: "failed" | "cancelled",
  at: number,
) {
  db.sql
    .prepare(
      `INSERT OR IGNORE INTO billing_checkout_outcomes(id,intent_id,provider,state,occurred_at)
    SELECT ?,id,?,?,? FROM billing_intents WHERE id=? AND completed=0`,
    )
    .run(`${provider}:${intentId}:${state}`, provider, state, at, intentId)
}
