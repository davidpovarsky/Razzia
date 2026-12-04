import { describe, expect, it } from "vitest"
import {
  service,
  intent,
  event,
  deliver,
  completed,
  txnId,
} from "./test-fixture"

describe("verified provider financial facts", () => {
  it("persists exact Paddle paid total and counts each approved adjustment once across notifications", () => {
    const billing = service()

    try {
      intent(billing)
      const settlement = event(
        "transaction.completed",
        completed({
          details: {
            totals: { grand_total: "120", currency_code: "GBP" },
            payment_method: { card: "DO_NOT_STORE" },
          },
        }),
      )
      deliver(billing, settlement)
      deliver(billing, settlement)
      expect(
        billing.database.sql
          .prepare(
            "SELECT amount_minor,currency,provider FROM billing_financial_facts",
          )
          .all(),
      ).toEqual([{ amount_minor: 120, currency: "GBP", provider: "paddle" }])
      for (const notification of ["adjustment.created", "adjustment.updated"]) {
        deliver(
          billing,
          event(notification, {
            id: "adj-fixture-first",
            transaction_id: txnId,
            action: "refund",
            status: "approved",
            type: "partial",
            totals: {
              total: "20",
              currency_code: "GBP",
              fee: "7",
              tax: "3",
              earnings: "13",
            },
          }),
        )
      }
      deliver(
        billing,
        event("adjustment.updated", {
          id: "adj-fixture-second",
          transaction_id: txnId,
          action: "refund",
          status: "approved",
          type: "partial",
          totals: { total: "100", currency_code: "GBP" },
        }),
      )
      expect(
        billing.database.sql
          .prepare(
            "SELECT amount_minor,cumulative_minor FROM billing_financial_refunds ORDER BY id",
          )
          .all(),
      ).toEqual([
        { amount_minor: 20, cumulative_minor: 20 },
        { amount_minor: 100, cumulative_minor: 120 },
      ])
      expect(
        JSON.stringify(
          billing.database.sql
            .prepare("SELECT payload FROM billing_events")
            .all(),
        ),
      ).not.toContain("DO_NOT_STORE")
    } finally {
      billing.close()
    }
  })
  it("records signed failure/cancellation without changing entitlement or creating a payment", () => {
    const billing = service()

    try {
      intent(billing)
      const failed = event(
        "transaction.payment_failed",
        completed({ status: "ready" }),
      )
      expect(() =>
        billing.inbox.receive(JSON.stringify(failed), "ts=1;h1=invalid"),
      ).toThrow()
      expect(
        billing.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_checkout_outcomes")
          .get(),
      ).toMatchObject({ n: 0 })
      deliver(billing, failed)
      deliver(billing, failed)
      deliver(
        billing,
        event("transaction.canceled", completed({ status: "canceled" })),
      )
      expect(
        billing.database.sql
          .prepare("SELECT state FROM billing_checkout_outcomes ORDER BY state")
          .all(),
      ).toEqual([{ state: "cancelled" }, { state: "failed" }])
      expect(
        billing.database.sql
          .prepare("SELECT COUNT(*) AS n FROM billing_financial_facts")
          .get(),
      ).toMatchObject({ n: 0 })
      expect(billing.snapshot("tenant-a").grants).toHaveLength(0)
    } finally {
      billing.close()
    }
  })
})
