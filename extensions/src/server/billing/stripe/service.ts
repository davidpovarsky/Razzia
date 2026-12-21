import { checkoutRequestProvider } from "../checkout-identity"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { billingPlanSchema, isEventLicence } from "../../../core/billing"
import type { CheckoutRequest } from "../checkout"
import { CheckoutRecovery } from "../checkout-recovery"
import { ReconciliationQueue } from "../reconciliation-queue"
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
import { stripeCheckoutConfigured, type StripeBillingConfig } from "./config"
import {
  recordBillingFinancialFact,
  recordBillingRefund,
  recordBillingCheckoutOutcome,
} from "../activity-ledger"
import {
  StripeBillingClient,
  stripeCheckoutUrl,
  stripePriceSchema,
  stripeSessionSchema,
  type StripeSession,
} from "./client"

const events = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "payment_intent.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
] as const
const eventSchema = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9]{8,100}$/u),
  type: z.enum(events),
  objectId: z.string().regex(/^[A-Za-z0-9_]{8,240}$/u),
  livemode: z.boolean(),
})
type StripeEvent = z.infer<typeof eventSchema>
type SessionRow = IntentRow & {
  session_url: string | null
  payment_intent_id: string | null
  state: string
  refunded_minor: number
  disputed: number
}

export class StripeBilling {
  readonly client: StripeBillingClient
  private draining = false
  private readonly db: BillingDatabase
  readonly config: StripeBillingConfig
  private readonly recovery: CheckoutRecovery
  private readonly reconciliation: ReconciliationQueue

  constructor(
    db: BillingDatabase,
    config: StripeBillingConfig,
    request: typeof fetch = fetch,
  ) {
    this.db = db
    this.config = config
    this.recovery = new CheckoutRecovery(db)
    this.reconciliation = new ReconciliationQueue(db)
    this.client = new StripeBillingClient(config, request)
    db.sql.exec(`CREATE TABLE IF NOT EXISTS billing_stripe_sessions (
      session_id TEXT PRIMARY KEY, intent_id TEXT UNIQUE NOT NULL REFERENCES billing_intents(id),
      session_url TEXT, payment_intent_id TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'pending',
      refunded_minor INTEGER NOT NULL DEFAULT 0, disputed INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS billing_stripe_events (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0, received_at INTEGER NOT NULL);`)
    db.sql.exec(`CREATE TABLE IF NOT EXISTS billing_stripe_intents (
      intent_id TEXT PRIMARY KEY REFERENCES billing_intents(id), product_id TEXT NOT NULL,
      automatic_tax INTEGER NOT NULL DEFAULT 1);`)
    const columns = db.sql
      .prepare("PRAGMA table_info(billing_stripe_intents)")
      .all() as unknown as Array<{ name: string }>

    if (!columns.some((column) => column.name === "automatic_tax")) {
      // Existing orders used automatic tax. Preserve that policy across deployment.
      db.sql.exec(
        "ALTER TABLE billing_stripe_intents ADD COLUMN automatic_tax INTEGER NOT NULL DEFAULT 1",
      )
    }
  }
  private static requestId(tenantId: string, requestId: string) {
    return createHash("sha256")
      .update(`stripe:${tenantId}:${requestId}`)
      .digest("hex")
  }
  ownsRequest(tenantId: string, request: CheckoutRequest) {
    return Boolean(
      this.db.sql
        .prepare("SELECT 1 FROM billing_intents WHERE id=?")
        .get(StripeBilling.requestId(tenantId, request.requestId)),
    )
  }
  private row(sessionId: string, tenantId?: string) {
    return this.db.sql
      .prepare(
        `SELECT i.*,s.session_url,s.payment_intent_id,s.state,s.refunded_minor,s.disputed
      FROM billing_stripe_sessions s JOIN billing_intents i ON i.id=s.intent_id
      WHERE s.session_id=? ${tenantId === undefined ? "" : "AND i.tenant_id=?"}`,
      )
      .get(
        ...(tenantId === undefined ? [sessionId] : [sessionId, tenantId]),
      ) as SessionRow | undefined
  }
  private requiredRow(sessionId: string, tenantId?: string) {
    const row = this.row(sessionId, tenantId)

    if (!row) {
      throw new BillingError("notFound", 404)
    }

    return row
  }
  async create(
    tenantId: string,
    request: CheckoutRequest,
    validateSourceQuiz?: () => void,
  ) {
    const id = StripeBilling.requestId(tenantId, request.requestId)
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
        const recovered = await this.submit(tenantId, id)

        return this.status(tenantId, recovered.transactionId)
      }

      return this.status(tenantId, prior.transaction_id)
    }

    if (!stripeCheckoutConfigured(this.config)) {
      throw new BillingError("notConfigured", 503)
    }

    const plan = this.config.catalog.find((p) => p.id === request.planId)
    const offer = plan?.prices.find((p) => p.currency === request.currency)

    if (
      !plan ||
      !offer ||
      request.currency !== "GBP" ||
      request.gameId ||
      (request.quizId && !isEventLicence(plan.id))
    ) {
      throw new BillingError("invalidRequest", 400)
    }

    validateLicenceUpgrade(
      this.db,
      tenantId,
      request,
      plan,
      "stripe",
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

    const account = z
      .object({
        id: z.string(),
        country: z.literal("GB"),
        charges_enabled: z.boolean(),
        payouts_enabled: z.boolean(),
        details_submitted: z.boolean(),
      })
      .parse(await this.client.call("/account"))

    if (
      account.id !== this.config.accountId ||
      (this.config.environment === "live" &&
        (!account.charges_enabled ||
          !account.payouts_enabled ||
          !account.details_submitted))
    ) {
      throw new BillingError("notConfigured", 503)
    }

    const price = stripePriceSchema.parse(
      await this.client.call(`/prices/${encodeURIComponent(offer.priceId)}`),
    )
    const product = z
      .object({ id: z.string(), active: z.boolean(), livemode: z.boolean() })
      .parse(
        await this.client.call(
          `/products/${encodeURIComponent(this.config.products[offer.priceId])}`,
        ),
      )

    if (
      !price.active ||
      price.livemode !== (this.config.environment === "live") ||
      price.id !== offer.priceId ||
      price.currency !== "gbp" ||
      price.unit_amount !== offer.amountMinor ||
      price.product !== product.id ||
      product.id !== this.config.products[offer.priceId] ||
      !product.active ||
      product.livemode !== price.livemode
    ) {
      throw new BillingError("configuration", 503)
    }

    const automaticTax = this.config.automaticTax !== false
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
          "INSERT INTO billing_intents (id,tenant_id,plan_json,price_id,currency,created_at,source_quiz_id,unique_participants) VALUES (?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          tenantId,
          JSON.stringify(plan),
          offer.priceId,
          "GBP",
          Date.now(),
          request.quizId ?? null,
          isEventLicence(plan.id) ? 1 : 0,
        )
      reserveLicenceUpgrade(
        this.db,
        tenantId,
        request,
        plan,
        "stripe",
        this.config,
        id,
      )
      this.db.sql
        .prepare(
          "INSERT INTO billing_stripe_intents(intent_id,product_id,automatic_tax) VALUES (?,?,?)",
        )
        .run(id, product.id, automaticTax ? 1 : 0)
      this.recovery.remember(id, this.recoveryScope(), {
        mode: "payment",
        currency: "gbp",
        line_items: [{ price: offer.priceId, quantity: 1 }],
        client_reference_id: id,
        metadata: { tadazz_intent_id: id },
        payment_intent_data: { metadata: { tadazz_intent_id: id } },
        automatic_tax: { enabled: automaticTax },
        adaptive_pricing: { enabled: false },
        billing_address_collection: "required",
        allow_promotion_codes: false,
        success_url:
          "https://tadazz.com/studio/account?checkout_id={CHECKOUT_SESSION_ID}",
        cancel_url: "https://tadazz.com/studio/account?billing_cancelled=1",
        expand: ["line_items"],
      })
    })

    return this.submit(tenantId, id)
  }
  private recoveryScope() {
    return CheckoutRecovery.scope("stripe", this.config)
  }
  private async submit(tenantId: string, id: string) {
    // The exact original request and key survive a process restart/catalog edit.
    const session = stripeSessionSchema.parse(
      await this.client.call(
        "/checkout/sessions",
        this.recovery.request(id, this.recoveryScope()),
        `tadazz-stripe-${id}`,
      ),
    )

    if (session.client_reference_id !== id) {
      throw new BillingError("invalidEvent", 400)
    }

    this.validate(session)

    if (!session.url) {
      throw new BillingError("providerUnavailable", 502)
    }

    const checkoutUrl = stripeCheckoutUrl(session.url, session.id)
    this.db.transaction(() => this.bind(session, checkoutUrl))

    return StripeBilling.response(this.requiredRow(session.id, tenantId))
  }
  private validate(session: StripeSession): IntentRow {
    const intent = this.db.sql
      .prepare(
        "SELECT * FROM billing_intents WHERE id=? AND price_id LIKE 'price_%'",
      )
      .get(session.client_reference_id) as IntentRow | undefined

    if (!intent) {
      throw new BillingError("invalidEvent", 400)
    }

    const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
    const offer = plan.prices.find(
      (p) => p.priceId === intent.price_id && p.currency === intent.currency,
    )
    const [item] = session.line_items.data
    const storedProduct = this.db.sql
      .prepare(
        "SELECT product_id,automatic_tax FROM billing_stripe_intents WHERE intent_id=?",
      )
      .get(intent.id) as
      { product_id: string; automatic_tax: number } | undefined

    if (
      !offer ||
      !storedProduct ||
      session.automatic_tax.enabled !== (storedProduct.automatic_tax === 1) ||
      (!session.automatic_tax.enabled &&
        (session.total_details.amount_tax !== 0 ||
          session.automatic_tax.status !== null)) ||
      session.metadata.tadazz_intent_id !== intent.id ||
      session.livemode !== (this.config.environment === "live") ||
      (intent.transaction_id && intent.transaction_id !== session.id) ||
      session.amount_subtotal !== offer.amountMinor ||
      session.amount_total !== offer.amountMinor ||
      session.total_details.amount_discount !== 0 ||
      session.total_details.amount_shipping !== 0 ||
      item.price.id !== offer.priceId ||
      item.price.product !== storedProduct.product_id ||
      item.price.currency !== "gbp" ||
      item.price.unit_amount !== offer.amountMinor ||
      item.price.livemode !== session.livemode
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    return intent
  }
  private bind(session: StripeSession, url?: string) {
    const intent = this.validate(session)
    const pi =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id

    if (pi && !/^pi_[A-Za-z0-9]{8,100}$/u.test(pi)) {
      throw new BillingError("invalidEvent", 400)
    }

    const prior = this.row(session.id)

    if (prior?.payment_intent_id && pi && prior.payment_intent_id !== pi) {
      throw new BillingError("invalidEvent", 400)
    }

    this.db.sql
      .prepare("UPDATE billing_intents SET transaction_id=? WHERE id=?")
      .run(session.id, intent.id)
    this.db.sql
      .prepare(
        `INSERT INTO billing_stripe_sessions (session_id,intent_id,session_url,payment_intent_id) VALUES (?,?,?,?)
      ON CONFLICT(session_id) DO UPDATE SET session_url=COALESCE(excluded.session_url,billing_stripe_sessions.session_url),payment_intent_id=COALESCE(excluded.payment_intent_id,billing_stripe_sessions.payment_intent_id)`,
      )
      .run(session.id, intent.id, url ?? null, pi ?? null)

    return intent
  }
  private applySession(session: StripeSession) {
    const intent = this.bind(session)
    const pi = this.requiredRow(session.id).payment_intent_id

    if (session.status === "complete" && session.payment_status === "paid") {
      if (
        !pi ||
        (session.automatic_tax.enabled &&
          session.automatic_tax.status !== "complete")
      ) {
        throw new BillingError("invalidEvent", 400)
      }

      if (!intent.completed) {
        const paidAt = Date.now()
        const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
        const grantId = recordPurchase(this.db, {
          id: `stripe:${pi}`,
          transactionId: `stripe:${pi}`,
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
          transactionId: `stripe:${pi}`,
          tenantId: intent.tenant_id,
          provider: "stripe",
          providerEnvironment: this.config.environment,
          amountMinor: session.amount_total,
          currency: intent.currency,
          purchasedAt: paidAt,
          grantId,
        })
        markLicenceUpgradeCompleted(this.db, intent.id)
        this.db.sql
          .prepare("UPDATE billing_intents SET completed=1 WHERE id=?")
          .run(intent.id)
      }

      this.db.sql
        .prepare(
          "UPDATE billing_stripe_sessions SET state='completed' WHERE session_id=?",
        )
        .run(session.id)
    } else if (session.status === "expired" && !intent.completed) {
      markLicenceUpgradeCancelled(this.db, intent.id)
      recordBillingCheckoutOutcome(
        this.db,
        "stripe",
        intent.id,
        "cancelled",
        Date.now(),
      )
      this.db.sql
        .prepare(
          "UPDATE billing_stripe_sessions SET state='cancelled' WHERE session_id=?",
        )
        .run(session.id)
    }

    return true
  }
  private async verifySettlement(session: StripeSession) {
    if (session.status !== "complete" || session.payment_status !== "paid") {
      return
    }

    const intent = this.validate(session)
    const paymentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id

    if (!paymentId || !/^pi_[A-Za-z0-9]{8,100}$/u.test(paymentId)) {
      throw new BillingError("invalidEvent", 400)
    }

    const payment = z
      .object({
        id: z.string(),
        livemode: z.boolean(),
        currency: z.literal("gbp"),
        amount: z.number().int(),
        amount_received: z.number().int(),
        status: z.literal("succeeded"),
        metadata: z.object({ tadazz_intent_id: z.string() }),
      })
      .parse(
        await this.client.call(
          `/payment_intents/${encodeURIComponent(paymentId)}`,
        ),
      )
    const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
    const offer = plan.prices.find((p) => p.priceId === intent.price_id)

    if (
      !offer ||
      payment.id !== paymentId ||
      payment.livemode !== session.livemode ||
      payment.metadata.tadazz_intent_id !== intent.id ||
      payment.amount !== offer.amountMinor ||
      payment.amount_received !== offer.amountMinor
    ) {
      throw new BillingError("invalidEvent", 400)
    }
  }
  private static response(row: SessionRow) {
    if (!row.transaction_id) {
      throw new BillingError("invalidEvent", 400)
    }

    return {
      provider: "stripe" as const,
      transactionId: row.transaction_id,
      completed: row.completed === 1,
      status: row.state,
      ...(row.session_url
        ? {
            checkoutUrl: stripeCheckoutUrl(row.session_url, row.transaction_id),
          }
        : {}),
    }
  }
  async status(tenantId: string, sessionId: string) {
    const row = this.row(sessionId, tenantId)

    if (!row) {
      throw new BillingError("notFound", 404)
    }

    if (!row.completed) {
      const session = await this.client.session(sessionId)
      await this.verifySettlement(session)
      this.db.transaction(() => this.applySession(session))
    }

    return StripeBilling.response(this.requiredRow(sessionId, tenantId))
  }
  receive(raw: string, signature: string | undefined, now = Date.now()) {
    if (
      !this.config.webhookSecret ||
      Buffer.byteLength(raw) > 262144 ||
      !signature ||
      signature.length > 4096
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    const parts = signature.split(",").map((p) => p.trim().split("="))
    const timestamps = parts.filter(([k]) => k === "t").map(([, v]) => v)

    if (timestamps.length !== 1 || !/^\d{1,12}$/u.test(timestamps[0])) {
      throw new BillingError("invalidEvent", 400)
    }

    const stamp = Number(timestamps[0])

    if (Math.abs(now / 1000 - stamp) > 300) {
      throw new BillingError("invalidEvent", 400)
    }

    const expected = createHmac("sha256", this.config.webhookSecret)
      .update(`${timestamps[0]}.${raw}`)
      .digest()

    if (
      !parts.some(
        ([k, v]) =>
          k === "v1" &&
          /^[a-f0-9]{64}$/iu.test(v || "") &&
          timingSafeEqual(expected, Buffer.from(v, "hex")),
      )
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    const envelope = z
      .object({
        id: z.string(),
        type: z.string(),
        livemode: z.boolean(),
        account: z.string().optional(),
        data: z.object({ object: z.object({ id: z.string() }) }),
      })
      .parse(JSON.parse(raw))

    if (
      envelope.account ||
      envelope.livemode !== (this.config.environment === "live")
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    if (!events.includes(envelope.type as (typeof events)[number])) {
      return
    }

    const event = eventSchema.parse({
      id: envelope.id,
      type: envelope.type,
      livemode: envelope.livemode,
      objectId: envelope.data.object.id,
    })
    const payload = JSON.stringify(event)
    const prior = this.db.sql
      .prepare("SELECT payload FROM billing_stripe_events WHERE id=?")
      .get(event.id) as { payload: string } | undefined

    if (prior && prior.payload !== payload) {
      throw new BillingError("invalidEvent", 400)
    }

    this.db.sql
      .prepare(
        "INSERT OR IGNORE INTO billing_stripe_events(id,payload,received_at) VALUES (?,?,?)",
      )
      .run(event.id, payload, now)
    this.db.notifyCommitted()
  }
  private async effect(event: StripeEvent): Promise<() => boolean> {
    if (event.type.startsWith("checkout.session.")) {
      const session = await this.client.session(event.objectId)
      this.validate(session)
      await this.verifySettlement(session)

      return () => {
        if (
          event.type === "checkout.session.async_payment_failed" &&
          session.payment_status !== "paid"
        ) {
          const intent = this.bind(session)
          recordBillingCheckoutOutcome(
            this.db,
            "stripe",
            intent.id,
            "failed",
            Date.now(),
          )
          this.db.sql
            .prepare(
              "UPDATE billing_stripe_sessions SET state='failed' WHERE session_id=? AND intent_id IN (SELECT id FROM billing_intents WHERE completed=0)",
            )
            .run(session.id)

          return true
        }

        return this.applySession(session)
      }
    }

    if (event.type === "payment_intent.payment_failed") {
      const payment = z
        .object({
          id: z.string(),
          livemode: z.boolean(),
          currency: z.literal("gbp"),
          metadata: z.object({ tadazz_intent_id: z.string() }),
        })
        .parse(
          await this.client.call(
            `/payment_intents/${encodeURIComponent(event.objectId)}`,
          ),
        )

      if (
        payment.id !== event.objectId ||
        payment.livemode !== event.livemode
      ) {
        throw new BillingError("invalidEvent", 400)
      }

      const row = this.db.sql
        .prepare(
          "SELECT session_id FROM billing_stripe_sessions WHERE intent_id=?",
        )
        .get(payment.metadata.tadazz_intent_id) as
        { session_id: string } | undefined

      if (!row) {
        return () => false
      }

      const session = await this.client.session(row.session_id)
      this.validate(session)
      const pi =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id

      if (pi !== payment.id) {
        throw new BillingError("invalidEvent", 400)
      }

      return () => {
        const intent = this.bind(session)
        recordBillingCheckoutOutcome(
          this.db,
          "stripe",
          intent.id,
          "failed",
          Date.now(),
        )
        this.db.sql
          .prepare(
            "UPDATE billing_stripe_sessions SET state='failed' WHERE session_id=? AND intent_id IN (SELECT id FROM billing_intents WHERE completed=0)",
          )
          .run(session.id)

        return true
      }
    }

    let chargeId = event.objectId,
      disputed: number | null = null

    if (event.type.startsWith("charge.dispute.")) {
      const dispute = z
        .object({
          id: z.string(),
          livemode: z.boolean(),
          charge: z.string(),
          status: z.string(),
        })
        .parse(
          await this.client.call(
            `/disputes/${encodeURIComponent(event.objectId)}`,
          ),
        )

      if (
        dispute.id !== event.objectId ||
        dispute.livemode !== event.livemode
      ) {
        throw new BillingError("invalidEvent", 400)
      }

      chargeId = dispute.charge
      disputed = ["won", "warning_closed"].includes(dispute.status) ? 0 : 1
    }

    const charge = z
      .object({
        id: z.string(),
        livemode: z.boolean(),
        currency: z.literal("gbp"),
        amount: z.number().int().positive(),
        amount_refunded: z.number().int().nonnegative(),
        paid: z.literal(true),
        payment_intent: z.string(),
      })
      .parse(await this.client.call(`/charges/${encodeURIComponent(chargeId)}`))

    if (
      charge.id !== chargeId ||
      charge.livemode !== event.livemode ||
      charge.amount_refunded > charge.amount
    ) {
      throw new BillingError("invalidEvent", 400)
    }

    return () => {
      const row = this.db.sql
        .prepare(
          "SELECT session_id FROM billing_stripe_sessions WHERE payment_intent_id=?",
        )
        .get(charge.payment_intent) as { session_id: string } | undefined

      if (!row) {
        return false
      }

      const intent = this.requiredRow(row.session_id)
      const plan = billingPlanSchema.parse(JSON.parse(intent.plan_json))
      const offer = plan.prices.find((p) => p.priceId === intent.price_id)

      if (
        !offer ||
        offer.amountMinor !== charge.amount ||
        intent.currency !== "GBP"
      ) {
        throw new BillingError("invalidEvent", 400)
      }

      const purchase = this.db.sql
        .prepare(
          "SELECT grant_id FROM billing_purchases WHERE transaction_id=?",
        )
        .get(`stripe:${charge.payment_intent}`) as
        { grant_id: string } | undefined

      if (!purchase) {
        return false
      }

      this.db.sql
        .prepare(
          "UPDATE billing_stripe_sessions SET refunded_minor=MAX(refunded_minor,?),disputed=COALESCE(?,disputed) WHERE session_id=?",
        )
        .run(charge.amount_refunded, disputed, row.session_id)
      const updated = this.requiredRow(row.session_id)
      this.db.sql
        .prepare(
          "UPDATE billing_purchases SET revoked=? WHERE transaction_id=?",
        )
        .run(
          updated.disputed || updated.refunded_minor >= charge.amount ? 1 : 0,
          `stripe:${charge.payment_intent}`,
        )
      recomputePurchaseGrant(this.db, purchase.grant_id)
      recordBillingRefund(
        this.db,
        `stripe:${charge.payment_intent}`,
        updated.refunded_minor,
        Date.now(),
      )

      return true
    }
  }
  async drain() {
    if (this.draining) {
      return
    }

    this.draining = true

    try {
      for (let pass = 0; pass < 3; pass += 1) {
        const rows = this.db.sql
          .prepare(
            "SELECT id,payload FROM billing_stripe_events WHERE processed=0 ORDER BY attempts,received_at LIMIT 30",
          )
          .all() as unknown as Array<{ id: string; payload: string }>
        let progressed = false
        for (const row of rows) {
          try {
            // Ordered effects may depend on an earlier payment in this durable inbox.
            // eslint-disable-next-line no-await-in-loop
            const apply = await this.effect(
              eventSchema.parse(JSON.parse(row.payload)),
            )
            const done = this.db.transaction(() => {
              const applied = apply()
              this.db.sql
                .prepare(
                  "UPDATE billing_stripe_events SET processed=?,attempts=attempts+1 WHERE id=?",
                )
                .run(applied ? 1 : 0, row.id)

              return applied
            })
            progressed ||= done
          } catch (error) {
            const permanent =
              error instanceof z.ZodError ||
              (error instanceof BillingError &&
                error.code !== "providerUnavailable")
            this.db.sql
              .prepare(
                "UPDATE billing_stripe_events SET processed=?,attempts=attempts+1 WHERE id=?",
              )
              .run(permanent ? -1 : 0, row.id)
          }
        }

        if (!progressed) {
          break
        }
      }
    } finally {
      this.draining = false
    }
  }
  async reconcile(tenantId: string) {
    const rows = this.reconciliation.take(tenantId, "stripe")
    let failure: Error | undefined = undefined
    // oxlint-disable no-await-in-loop -- Sequential bounded provider recovery/status requests.
    for (const row of rows) {
      try {
        const transactionId =
          row.transaction_id ??
          (await this.submit(tenantId, row.id)).transactionId
        await this.status(tenantId, transactionId)
      } catch (error) {
        failure ??=
          error instanceof Error
            ? error
            : new Error("Billing reconciliation failed", { cause: error })
      }
    }
    // oxlint-enable no-await-in-loop
    await this.drain()

    if (failure) {
      throw failure
    }
  }
}
