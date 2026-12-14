import { randomUUID } from "node:crypto"
import {
  existsSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it, vi } from "vitest"
import { BillingError } from "./errors"
import { BillingService } from "./service"
import { config, plan, priceId, txnId } from "./test-fixture"

describe("Pending saved source — actual Paddle service with synthetic fetch", () => {
  it("TQL-02-PADDLE-RESERVATION-CHECK", async () => {
    const root = mkdtempSync(join(tmpdir(), "tql-paddle-source-"))
    let ownedService: BillingService | undefined = undefined
    let ownedPending: Promise<unknown> | undefined = undefined
    let releaseBarrier: (() => void) | undefined = undefined

    try {
      const path = join(root, "billing.sqlite")
      const saved = join(root, "saved-paddle.json")
      writeFileSync(saved, JSON.stringify({ id: "saved-paddle" }), {
        flag: "wx",
      })
      let release: () => void = () => {
        throw new Error("The Paddle barrier was not initialized")
      }
      const barrier = new Promise<void>((resolveBarrier) => {
        release = resolveBarrier
      })
      releaseBarrier = release
      let priceGets = 0
      let checkoutPosts = 0
      const request: typeof fetch = async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        )

        if (
          url.href === `https://sandbox-api.paddle.com/prices/${priceId}` &&
          (init?.method ?? "GET") === "GET"
        ) {
          priceGets += 1
          await barrier

          return Response.json({
            data: {
              status: "active",
              unit_price: { currency_code: "GBP", amount: "100" },
              billing_cycle: null,
            },
          })
        }

        if (
          url.href === "https://sandbox-api.paddle.com/transactions" &&
          init?.method === "POST"
        ) {
          checkoutPosts += 1

          return Response.json({ data: { id: txnId } })
        }

        throw new Error(
          "The Paddle fixture prohibits every other provider request",
        )
      }
      const billing = new BillingService(
        {
          ...config,
          catalog: [
            { ...plan, id: "single-20", participants: 20, phoneMinutes: 0 },
          ],
        },
        path,
        request,
      )
      ownedService = billing
      let callbackCalls = 0
      let competingWriterAcquired = false
      let competingWriterError: unknown = undefined
      const pending = billing
        .createCheckout(
          "paddle-owner",
          {
            planId: "single-20",
            currency: "GBP",
            requestId: randomUUID(),
            quizId: "saved-paddle",
          },
          () => {
            callbackCalls += 1
            const other = new DatabaseSync(path, { timeout: 1 })

            try {
              try {
                other.exec("BEGIN IMMEDIATE")
                competingWriterAcquired = true
              } catch (error) {
                competingWriterError = error
              }
            } finally {
              try {
                if (competingWriterAcquired) {
                  other.exec("ROLLBACK")
                }
              } finally {
                other.close()
              }
            }

            if (!existsSync(saved)) {
              throw new BillingError("invalidRequest", 400)
            }
          },
        )
        .then(
          (response) => ({ kind: "response" as const, response }),
          (error: unknown) => ({ kind: "error" as const, error }),
        )
      ownedPending = pending

      await vi.waitFor(() => expect(priceGets).toBe(1))
      expect(
        billing.database.sql.prepare("SELECT id FROM billing_intents").all(),
      ).toEqual([])
      unlinkSync(saved)
      release()
      const outcome = await pending
      const sqliteCode =
        typeof competingWriterError === "object" &&
        competingWriterError !== null &&
        "errcode" in competingWriterError
          ? competingWriterError.errcode
          : null
      const intentCount = billing.database.sql
        .prepare("SELECT COUNT(*) AS n FROM billing_intents")
        .get()?.n
      const purchaseCount = billing.database.sql
        .prepare("SELECT COUNT(*) AS n FROM billing_purchases")
        .get()?.n
      console.info(
        "TQL_PENDING_DELETE_SERVICE_OBSERVATION",
        JSON.stringify({
          scenario: "TQL-02-PADDLE-RESERVATION-CHECK",
          scope: "actual BillingService and SQLite, synthetic fetch only",
          priceGets,
          checkoutPosts,
          callbackCalls,
          competingWriterAcquired,
          sqliteCode,
          sourceExists: existsSync(saved),
          intentCount,
          purchaseCount,
          result: outcome.kind,
          error:
            outcome.kind === "error" && outcome.error instanceof Error
              ? outcome.error.message
              : null,
        }),
      )
      expect(callbackCalls).toBe(1)
      expect(competingWriterAcquired).toBe(false)
      expect(sqliteCode).toBe(5)
      expect(priceGets).toBe(1)
      expect(checkoutPosts).toBe(0)
      expect(intentCount).toBe(0)
      expect(purchaseCount).toBe(0)
      expect(outcome.kind).toBe("error")

      if (outcome.kind === "error") {
        expect(outcome.error).toBeInstanceOf(BillingError)
        expect(outcome.error).toMatchObject({
          status: 400,
          message: "extensions:billing.errors.invalidRequest",
        })
      }
    } finally {
      try {
        releaseBarrier?.()

        if (ownedPending) {
          await ownedPending
        }
      } finally {
        try {
          ownedService?.close()
        } finally {
          rmSync(root, { recursive: true, force: true })
        }
      }
    }
  })
})
