import { checkoutRequestProvider } from "../checkout-identity"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { billingPlanSchema, isEventLicence } from "../../../core/billing"
import type { CheckoutRequest } from "../checkout"
import { CheckoutRecovery } from "../checkout-recovery"
import { ReconciliationQueue } from "../reconciliation-queue"
import type { BillingConfig } from "../config"
import type { BillingDatabase } from "../database"
import { BillingError } from "../errors"
import type { IntentRow } from "../paddle/transactions"
import { recordPurchase, recomputePurchaseGrant } from "../purchases"
import {
  existingUpgradeMatches,
  markLicenceUpgradeCancelled,
  markLicenceUpgradeCompleted,
  reserveLicenceUpgrade,
  settledLicenceUpgrade,
  validateLicenceUpgrade,
} from "../licence-upgrades"
import {
  recordBillingFinancialFact,
  recordBillingRefund,
} from "../activity-ledger"
import {
  CreemClient,
  creemCheckoutSchema,
  creemCheckoutUrl,
  type CreemCheckoutData,
} from "./client"

const reversal = z.object({
  mode: z.enum(["prod", "test", "sandbox"]),
  status: z.string().optional(),
  transaction: z.object({
    order: z.string().regex(/^ord_[A-Za-z0-9]{10,64}$/u),
    mode: z.enum(["prod", "test", "sandbox"]),
    amount_paid: z.number().int().positive(),
    refunded_amount: z.number().int().nonnegative().nullish(),
  }),
})
const eventSchema = z.discriminatedUnion("eventType", [
  z.object({
    id: z.string().regex(/^evt_[A-Za-z0-9]{10,64}$/u),
    eventType: z.literal("checkout.completed"),
    object: creemCheckoutSchema,
  }),
  z.object({
    id: z.string().regex(/^evt_[A-Za-z0-9]{10,64}$/u),
    eventType: z.enum(["refund.created", "dispute.created"]),
    object: reversal,
  }),
])

export class CreemBilling {
  readonly client: CreemClient
  private readonly db: BillingDatabase
  private readonly config: BillingConfig
  private readonly recovery: CheckoutRecovery
  private readonly reconciliation: ReconciliationQueue

  constructor(
    db: BillingDatabase,
    config: BillingConfig,
    request: typeof fetch = fetch,
  ) {
    this.db = db
    this.config = config
    this.recovery = new CheckoutRecovery(db)
    this.reconciliation = new ReconciliationQueue(db)
    this.client = new CreemClient(config, request)
    db.sql.exec(`CREATE TABLE IF NOT EXISTS billing_creem_checkouts (
      checkout_id TEXT PRIMARY KEY, intent_id TEXT NOT NULL UNIQUE REFERENCES billing_intents(id),
      checkout_url TEXT, order_id TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS billing_creem_events (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0, received_at INTEGER NOT NULL);`)
  }
  async create(
    tenantId: string,
    request: CheckoutRequest,
    validateSourceQuiz?: () => void,
  ) {
    const id = createHash("sha256")
      .update(`creem:${tenantId}:${request.requestId}`)
      .digest("hex")
    const prior = this.db.sql
      .prepare("SELECT * FROM billing_intents WHERE id=?")
      .get(id) as IntentRow | undefined

    if (prior) {
      if (
        prior.tenant_id !== tenantId ||
        billingPlanSchema.parse(JSON.parse(prior.plan_json)).id !==
          request.planId ||
        prior.currency !== request.currency ||
        request.gameId ||
        !existingUpgradeMatches(this.db, id, request) ||
        prior.source_quiz_id !== (request.quizId ?? null)
      ) {
        throw new BillingError("invalidRequest", 400)
      }

      if (!prior.transaction_id) {
        const recovered = await this.submit(tenantId, id, true)

        return this.status(tenantId, recovered.transactionId)
      }

      return this.status(tenantId, prior.transaction_id)
    }

    const plan = this.config.catalog.find((p) => p.id === request.planId)
    const price = plan?.prices.find((p) => p.currency === request.currency)

    if (
      !plan ||
      !price ||
      (plan.kind !== "single" && plan.kind !== "upgrade") ||
      plan.games !== 1 ||
      request.gameId ||
      (request.quizId && !isEventLicence(plan.id))
    ) {
      throw new BillingError("notConfigured", 503)
    }

    validateLicenceUpgrade(
      this.db,
      tenantId,
      request,
      plan,
      "creem",
      this.config,
    )

    const recent = this.db.sql
      .prepare(
        "SELECT COUNT(*) AS n FROM billing_intents WHERE tenant_id=? AND created_at>?",
      )
      .get(tenantId, Date.now() - 60000) as { n: number }

    if (recent.n >= 10) {
      throw new BillingError("tooManyRequests", 429)
    }

    const product = await this.client.product(price.priceId)

    if (
      !this.client.validMode(product.mode) ||
      product.id !== price.priceId ||
      product.price !== price.amountMinor ||
      product.currency !== price.currency ||
      product.status !== "active" ||
      product.billing_type !== "onetime" ||
      product.pay_what_you_want
    ) {
      throw new BillingError("configuration", 503)
    }

    // Freeze the request before POST; retries must retain this purchase identity.
    this.db.transaction(() => {
      if (
        checkoutRequestProvider(this.db, tenantId, request.requestId) !==
        undefined
      ) {
        throw new BillingError("checkoutPending")
      }

      // Recheck the saved source under the same write lock as deletion.
      validateSourceQuiz?.()

      this.db.sql
        .prepare(
          `INSERT INTO billing_intents (id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id,unique_participants) VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          tenantId,
          JSON.stringify(plan),
          price.priceId,
          price.currency,
          Date.now(),
          request.quizId ?? null,
          isEventLicence(plan.id) ? 1 : 0,
        )
      reserveLicenceUpgrade(
        this.db,
        tenantId,
        request,
        plan,
        "creem",
        this.config,
        id,
      )
      this.recovery.remember(id, this.recoveryScope(), {
        product_id: price.priceId,
        request_id: id,
        units: 1,
        metadata: { tadazz_intent_id: id },
        success_url: "https://tadazz.com/studio/account",
      })
    })

    return this.submit(tenantId, id)
  }
  private recoveryScope() {
    return CheckoutRecovery.scope("creem", this.config)
  }
  private async submit(tenantId: string, id: string, recovering = false) {
    const intent = this.db.sql
      .prepare(
        "SELECT price_id,plan_json,currency FROM billing_intents WHERE id=? AND tenant_id=?",
      )
      .get(id, tenantId) as
      { price_id: string; plan_json: string; currency: string } | undefined

    if (!intent) {
      throw new BillingError("notFound", 404)
    }

    const body = this.recovery.request(id, this.recoveryScope())

    if (recovering) {
      // A timed-out POST may never have reached Creem. Products are mutable;
      // verify the original price before a replay can create the checkout.
      const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
      const price = plan.prices.find(
        (offer) =>
          offer.priceId === intent.price_id &&
          offer.currency === intent.currency,
      )
      const product = await this.client.product(intent.price_id)

      if (
        !price ||
        !this.client.validMode(product.mode) ||
        product.id !== price.priceId ||
        product.price !== price.amountMinor ||
        product.currency !== price.currency ||
        product.status !== "active" ||
        product.billing_type !== "onetime" ||
        product.pay_what_you_want
      ) {
        throw new BillingError("configuration", 503)
      }
    }

    const checkout = creemCheckoutSchema.parse(
      await this.client.call("/checkouts", body),
    )
    this.validateBinding(checkout, id, intent.price_id)

    if (!checkout.checkout_url) {
      throw new BillingError("providerUnavailable", 502)
    }

    const url = creemCheckoutUrl(checkout.checkout_url)
    this.db.transaction(() => this.bind(checkout, id, url))

    return {
      provider: "creem" as const,
      transactionId: checkout.id,
      checkoutUrl: url,
      completed: false,
    }
  }
  private validateBinding(
    checkout: CreemCheckoutData,
    intent: string,
    product: string,
  ) {
    if (
      !this.client.validMode(checkout.mode) ||
      (checkout.request_id ?? checkout.metadata?.tadazz_intent_id) !== intent ||
      (checkout.metadata?.tadazz_intent_id &&
        checkout.metadata.tadazz_intent_id !== intent) ||
      checkout.units !== 1 ||
      (typeof checkout.product === "string"
        ? checkout.product
        : checkout.product.id) !== product
    ) {
      throw new BillingError("invalidEvent", 400)
    }
  }
  private bind(checkout: CreemCheckoutData, intentId: string, url?: string) {
    const prior = this.db.sql
      .prepare("SELECT transaction_id FROM billing_intents WHERE id=?")
      .get(intentId) as { transaction_id: string | null } | undefined

    if (
      !prior ||
      (prior.transaction_id && prior.transaction_id !== checkout.id)
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    this.db.sql
      .prepare("UPDATE billing_intents SET transaction_id=? WHERE id=?")
      .run(checkout.id, intentId)
    this.db.sql
      .prepare(
        `INSERT INTO billing_creem_checkouts (checkout_id,intent_id,checkout_url) VALUES (?,?,?)
      ON CONFLICT(checkout_id) DO UPDATE SET checkout_url=COALESCE(excluded.checkout_url,billing_creem_checkouts.checkout_url)`,
      )
      .run(checkout.id, intentId, url ?? null)
  }
  async status(tenantId: string, checkoutId: string) {
    const row = this.db.sql
      .prepare(
        `SELECT i.*,c.checkout_url FROM billing_intents i
      LEFT JOIN billing_creem_checkouts c ON c.checkout_id=i.transaction_id WHERE i.tenant_id=? AND i.transaction_id=? AND i.price_id LIKE 'prod_%'`,
      )
      .get(tenantId, checkoutId) as
      (IntentRow & { checkout_url: string | null }) | undefined

    if (!row) {
      throw new BillingError("notFound", 404)
    }

    if (!row.completed) {
      const checkout = await this.client.checkout(checkoutId)
      this.validateBinding(checkout, row.id, row.price_id)

      if (checkout.status === "completed") {
        this.db.transaction(() => this.complete(checkout))
      } else if (checkout.status === "expired" && !checkout.order) {
        this.db.transaction(() => markLicenceUpgradeCancelled(this.db, row.id))
      }

      this.drain()
    }

    const fresh = this.db.sql
      .prepare("SELECT completed FROM billing_intents WHERE id=?")
      .get(row.id) as { completed: number }

    return {
      provider: "creem" as const,
      transactionId: checkoutId,
      completed: fresh.completed === 1,
      ...(this.db.sql
        .prepare(
          "SELECT 1 FROM billing_licence_upgrade_intents WHERE intent_id=? AND state='cancelled'",
        )
        .get(row.id)
        ? { status: "cancelled" }
        : {}),
      ...(row.checkout_url
        ? { checkoutUrl: creemCheckoutUrl(row.checkout_url) }
        : {}),
    }
  }
  async reconcile(tenantId: string) {
    const rows = this.reconciliation.take(tenantId, "creem")
    // Sequential provider requests bound the reconciliation request rate.
    let failure: Error | undefined = undefined
    // oxlint-disable no-await-in-loop -- Sequential bounded provider recovery/status requests.
    for (const row of rows) {
      try {
        const transactionId =
          row.transaction_id ??
          (await this.submit(tenantId, row.id, true)).transactionId
        await this.status(tenantId, transactionId)
      } catch (error) {
        failure ??=
          error instanceof Error
            ? error
            : new Error("Billing reconciliation failed", { cause: error })
      }
    }

    // oxlint-enable no-await-in-loop
    if (failure) {
      throw failure
    }
  }
  private complete(checkout: CreemCheckoutData): boolean {
    const id = checkout.request_id ?? checkout.metadata?.tadazz_intent_id

    // Unrelated provider storefront sale.
    if (!id || !/^[a-f0-9]{64}$/u.test(id)) {
      return true
    }

    const intent = this.db.sql
      .prepare(
        "SELECT * FROM billing_intents WHERE id=? AND price_id LIKE 'prod_%'",
      )
      .get(id) as IntentRow | undefined

    if (!intent) {
      return false
    }

    this.validateBinding(checkout, id, intent.price_id)
    const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
    const price = plan.prices.find(
      (p) => p.priceId === intent.price_id && p.currency === intent.currency,
    )
    const { order } = checkout

    if (
      !price ||
      (plan.kind !== "single" && plan.kind !== "upgrade") ||
      checkout.status !== "completed" ||
      !order ||
      !this.client.validMode(order.mode) ||
      order.status !== "paid" ||
      order.product !== price.priceId ||
      order.currency !== price.currency ||
      order.amount !== price.amountMinor ||
      order.amount_due < price.amountMinor ||
      typeof order.amount_paid !== "number" ||
      order.amount_paid !== order.amount_due ||
      order.discount_amount
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    this.bind(checkout, id)
    const known = this.db.sql
      .prepare(
        "SELECT order_id FROM billing_creem_checkouts WHERE checkout_id=?",
      )
      .get(checkout.id) as { order_id: string | null }

    if (known.order_id && known.order_id !== order.id) {
      throw new BillingError("invalidEvent", 400)
    }

    this.db.sql
      .prepare(
        "UPDATE billing_creem_checkouts SET order_id=? WHERE checkout_id=?",
      )
      .run(order.id, checkout.id)

    if (!intent.completed) {
      const paidAt = Date.now()
      const grantId = recordPurchase(this.db, {
        id: `creem:${order.id}`,
        transactionId: `creem:${order.id}`,
        tenantId: intent.tenant_id,
        plan,
        startsAt: paidAt,
        expiresAt: null,
        sourceQuizId: intent.source_quiz_id,
        uniqueParticipants:
          intent.unique_participants === 0 || intent.unique_participants === 1
            ? intent.unique_participants === 1
            : undefined,
        ...settledLicenceUpgrade(this.db, intent, plan),
      })
      recordBillingFinancialFact(this.db, {
        transactionId: `creem:${order.id}`,
        tenantId: intent.tenant_id,
        provider: "creem",
        providerEnvironment: this.config.environment,
        amountMinor: order.amount_paid ?? order.amount_due,
        currency: order.currency,
        purchasedAt: paidAt,
        grantId,
      })
      markLicenceUpgradeCompleted(this.db, intent.id)
      this.db.sql
        .prepare("UPDATE billing_intents SET completed=1 WHERE id=?")
        .run(id)
    }

    return true
  }
  receive(raw: string, signature: string | undefined, now = Date.now()) {
    if (
      !this.config.webhookSecret ||
      Buffer.byteLength(raw) > 262144 ||
      !signature ||
      !/^[a-f0-9]{64}$/iu.test(signature)
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    const digest = createHmac("sha256", this.config.webhookSecret)
      .update(raw)
      .digest()

    if (!timingSafeEqual(digest, Buffer.from(signature, "hex"))) {
      throw new BillingError("invalidEvent", 400)
    }

    let event: z.infer<typeof eventSchema> | undefined = undefined

    try {
      event = eventSchema.parse(JSON.parse(raw))
    } catch {
      throw new BillingError("invalidEvent", 400)
    }

    // Parsing strips customer names, addresses, emails, metadata and card details.
    this.db.sql
      .prepare(
        "INSERT OR IGNORE INTO billing_creem_events (id,payload,received_at) VALUES (?,?,?)",
      )
      .run(event.id, JSON.stringify(event), now)
    this.db.notifyCommitted()
    this.drain()
  }
  drain() {
    for (let pass = 0; pass < 3; pass += 1) {
      const rows = this.db.sql
        .prepare(
          "SELECT id,payload FROM billing_creem_events WHERE processed=0 ORDER BY attempts,received_at LIMIT 100",
        )
        .all() as unknown as Array<{ id: string; payload: string }>
      let progressed = false
      for (const row of rows) {
        try {
          const completed = this.db.transaction(() => {
            const event = eventSchema.parse(JSON.parse(row.payload))
            let done = false

            if (event.eventType === "checkout.completed") {
              done = this.complete(event.object)
            } else {
              const obj = event.object

              if (
                !this.client.validMode(obj.mode) ||
                !this.client.validMode(obj.transaction.mode) ||
                (event.eventType === "refund.created" &&
                  obj.status !== "succeeded")
              ) {
                throw new BillingError("invalidEvent", 400)
              }

              const purchase = this.db.sql
                .prepare(
                  "SELECT grant_id FROM billing_purchases WHERE transaction_id=?",
                )
                .get(`creem:${obj.transaction.order}`) as
                { grant_id: string } | undefined

              if (purchase) {
                if (event.eventType === "refund.created") {
                  recordBillingRefund(
                    this.db,
                    `creem:${obj.transaction.order}`,
                    obj.transaction.refunded_amount ?? 0,
                    Date.now(),
                  )
                }

                if (
                  event.eventType === "dispute.created" ||
                  (obj.transaction.refunded_amount ?? 0) >=
                    obj.transaction.amount_paid
                ) {
                  this.db.sql
                    .prepare(
                      "UPDATE billing_purchases SET revoked=1 WHERE transaction_id=?",
                    )
                    .run(`creem:${obj.transaction.order}`)
                  recomputePurchaseGrant(this.db, purchase.grant_id)
                }

                done = true
              }
            }

            this.db.sql
              .prepare(
                "UPDATE billing_creem_events SET processed=?,attempts=attempts+1 WHERE id=?",
              )
              .run(done ? 1 : 0, row.id)

            return done
          })
          progressed ||= completed
        } catch (error) {
          if (!(error instanceof BillingError)) {
            throw error
          }

          this.db.sql
            .prepare(
              "UPDATE billing_creem_events SET processed=-1,attempts=attempts+1 WHERE id=?",
            )
            .run(row.id)
        }
      }

      if (!progressed) {
        break
      }
    }
  }
}
