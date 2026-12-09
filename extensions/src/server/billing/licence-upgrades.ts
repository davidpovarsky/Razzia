import {
  billingPlanSchema,
  type BillingPlan,
  type LicenceUpgradeOffer,
} from "../../core/billing"
import type { BillingDatabase } from "./database"
import type { CheckoutRequest } from "./checkout"
import type { IntentRow } from "./paddle/transactions"
import { BillingError } from "./errors"
import { eventLicences } from "./grants"
import { upgradeTiers, validLicenceUpgradePlan } from "./upgrade-plans"

export type UpgradeProvider = "stripe" | "creem"

interface UpgradeCatalog {
  environment: "sandbox" | "live"
  catalog: BillingPlan[]
}
interface Purchase {
  transaction_id: string
  plan_id: string
  provider: string | null
  provider_environment: string | null
  currency: string | null
  amount_minor: number | null
  refunded_minor: number | null
}

// oxlint-disable-next-line eslint/max-params -- Explicit billing coordinates and provider configuration.
function purchaseCredit(
  db: BillingDatabase,
  tenantId: string,
  grantId: string,
  provider: UpgradeProvider,
  config: UpgradeCatalog,
  currency: string,
) {
  const purchases = db.sql
    .prepare(
      `
    SELECT p.transaction_id,g.plan_id,f.provider,f.provider_environment,f.currency,f.amount_minor,f.refunded_minor
    FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id
    LEFT JOIN billing_financial_facts f ON f.transaction_id=p.transaction_id AND f.tenant_id=g.tenant_id
    WHERE g.tenant_id=? AND (g.id=? OR g.target_grant_id=?) AND p.revoked=0 AND g.revoked=0
  `,
    )
    .all(tenantId, grantId, grantId) as unknown as Purchase[]

  if (!purchases.length) {
    return null
  }

  let total = 0
  for (const purchase of purchases) {
    if (
      purchase.provider !== provider ||
      purchase.provider_environment !== config.environment ||
      purchase.currency !== currency ||
      purchase.refunded_minor !== 0 ||
      purchase.amount_minor === null
    ) {
      return null
    }

    // The frozen purchase intent records the original offer before any provider
    // tax. Never guess a historical price from today's plan or customer input.
    const query =
      provider === "stripe"
        ? `SELECT i.plan_json,i.price_id FROM billing_stripe_sessions s JOIN billing_intents i ON i.id=s.intent_id
        WHERE 'stripe:'||s.payment_intent_id=? AND i.tenant_id=? AND i.currency=? AND i.completed=1`
        : `SELECT i.plan_json,i.price_id FROM billing_creem_checkouts s JOIN billing_intents i ON i.id=s.intent_id
        WHERE 'creem:'||s.order_id=? AND i.tenant_id=? AND i.currency=? AND i.completed=1`
    const prior = db.sql
      .prepare(query)
      .get(purchase.transaction_id, tenantId, currency) as
      { plan_json: string; price_id: string } | undefined

    if (!prior) {
      return null
    }

    let original: unknown = undefined

    try {
      original = JSON.parse(prior.plan_json) as unknown
    } catch {
      return null
    }

    const plan = billingPlanSchema.safeParse(original)

    if (!plan.success || plan.data.id !== purchase.plan_id) {
      return null
    }

    const price = plan.data.prices.find(
      (p) => p.priceId === prior.price_id && p.currency === currency,
    )

    if (
      !price ||
      purchase.amount_minor < price.amountMinor ||
      (provider === "stripe" && purchase.amount_minor !== price.amountMinor)
    ) {
      return null
    }

    total += price.amountMinor
  }

  return total
}

export function pendingUpgradeProvider(
  db: BillingDatabase,
  tenantId: string,
  request: CheckoutRequest,
): UpgradeProvider | undefined {
  if (!request.grantId) {
    return undefined
  }

  const row = db.sql
    .prepare(
      `
    SELECT u.provider FROM billing_licence_upgrade_intents u
    JOIN billing_intents i ON i.id=u.intent_id
    WHERE i.tenant_id=? AND u.request_id=? AND u.base_grant_id=?
  `,
    )
    .get(tenantId, request.requestId, request.grantId) as
    { provider: UpgradeProvider } | undefined

  return row?.provider
}

// oxlint-disable-next-line eslint/max-params -- Explicit billing coordinates and provider configuration.
export function licenceUpgradeOffers(
  db: BillingDatabase,
  tenantId: string,
  provider: UpgradeProvider,
  config: UpgradeCatalog,
): LicenceUpgradeOffer[] {
  const offers: LicenceUpgradeOffer[] = []
  const pending = db.sql
    .prepare(
      `
    SELECT u.base_grant_id,u.request_id,u.provider,i.plan_json,i.price_id,i.currency
    FROM billing_licence_upgrade_intents u JOIN billing_intents i ON i.id=u.intent_id
    WHERE i.tenant_id=? AND u.state='pending'
  `,
    )
    .all(tenantId) as unknown as Array<{
    base_grant_id: string
    request_id: string
    provider: UpgradeProvider
    plan_json: string
    price_id: string
    currency: string
  }>
  for (const item of pending) {
    if (item.provider !== provider) {
      continue
    }

    const plan = billingPlanSchema.parse(JSON.parse(item.plan_json))
    const price = plan.prices.find(
      (p) => p.priceId === item.price_id && p.currency === item.currency,
    )

    if (price) {
      offers.push({
        grantId: item.base_grant_id,
        planId: plan.id,
        currency: price.currency,
        participants: plan.participants,
        amountMinor: price.amountMinor,
        pendingRequestId: item.request_id,
      })
    }
  }
  for (const licence of eventLicences(db, tenantId, Date.now())) {
    if (
      !["active", "unassigned"].includes(licence.status) ||
      pending.some((p) => p.base_grant_id === licence.id)
    ) {
      continue
    }

    for (const plan of config.catalog) {
      const tiers = upgradeTiers(plan.id)

      if (
        !tiers ||
        tiers.from !== licence.participants ||
        !validLicenceUpgradePlan(plan, config.catalog)
      ) {
        continue
      }

      const destination = config.catalog.find(
        (p) => p.id === `single-${tiers.to}`,
      )

      if (!destination) {
        continue
      }

      for (const price of plan.prices) {
        const full = destination.prices.find(
          (p) => p.currency === price.currency,
        )
        const credit = purchaseCredit(
          db,
          tenantId,
          licence.id,
          provider,
          config,
          price.currency,
        )

        if (
          full &&
          credit !== null &&
          full.amountMinor - credit === price.amountMinor
        ) {
          offers.push({
            grantId: licence.id,
            planId: plan.id,
            currency: price.currency,
            participants: plan.participants,
            amountMinor: price.amountMinor,
          })
        }
      }
    }
  }

  return offers
}

// oxlint-disable-next-line eslint/max-params -- Explicit billing coordinates and provider configuration.
export function validateLicenceUpgrade(
  db: BillingDatabase,
  tenantId: string,
  request: CheckoutRequest,
  plan: BillingPlan,
  provider: UpgradeProvider,
  config: UpgradeCatalog,
) {
  if (plan.kind !== "upgrade") {
    if (request.grantId) {
      throw new BillingError("invalidRequest", 400)
    }

    return
  }

  if (
    !request.grantId ||
    request.gameId ||
    request.quizId ||
    !licenceUpgradeOffers(db, tenantId, provider, config).some(
      (offer) =>
        !offer.pendingRequestId &&
        offer.grantId === request.grantId &&
        offer.planId === plan.id &&
        offer.currency === request.currency,
    )
  ) {
    throw new BillingError("invalidRequest", 400)
  }
}

// oxlint-disable-next-line eslint/max-params -- Explicit billing coordinates and provider configuration.
export function reserveLicenceUpgrade(
  db: BillingDatabase,
  tenantId: string,
  request: CheckoutRequest,
  plan: BillingPlan,
  provider: UpgradeProvider,
  config: UpgradeCatalog,
  intentId: string,
) {
  validateLicenceUpgrade(db, tenantId, request, plan, provider, config)

  if (request.grantId) {
    db.sql
      .prepare(
        "INSERT INTO billing_licence_upgrade_intents(intent_id,base_grant_id,provider,request_id) VALUES (?,?,?,?)",
      )
      .run(intentId, request.grantId, provider, request.requestId)
  }
}

export function existingUpgradeMatches(
  db: BillingDatabase,
  intentId: string,
  request: CheckoutRequest,
) {
  const row = db.sql
    .prepare(
      "SELECT base_grant_id FROM billing_licence_upgrade_intents WHERE intent_id=?",
    )
    .get(intentId) as { base_grant_id: string } | undefined

  return (row?.base_grant_id ?? null) === (request.grantId ?? null)
}

export function settledLicenceUpgrade(
  db: BillingDatabase,
  intent: IntentRow,
  plan: BillingPlan,
) {
  if (plan.kind !== "upgrade") {
    return {}
  }

  const row = db.sql
    .prepare(
      `
    SELECT u.base_grant_id,u.state FROM billing_licence_upgrade_intents u
    JOIN billing_grants g ON g.id=u.base_grant_id
    WHERE u.intent_id=? AND g.tenant_id=?
  `,
    )
    .get(intent.id, intent.tenant_id) as
    { base_grant_id: string; state: string } | undefined

  if (row?.state !== "pending" || !upgradeTiers(plan.id)) {
    throw new BillingError("invalidEvent", 400)
  }

  return { targetGrant: row.base_grant_id }
}

export function markLicenceUpgradeCompleted(
  db: BillingDatabase,
  intentId: string,
) {
  db.sql
    .prepare(
      "UPDATE billing_licence_upgrade_intents SET state='completed' WHERE intent_id=? AND state='pending'",
    )
    .run(intentId)
}

export function markLicenceUpgradeCancelled(
  db: BillingDatabase,
  intentId: string,
) {
  db.sql
    .prepare(
      "UPDATE billing_licence_upgrade_intents SET state='cancelled' WHERE intent_id=? AND state='pending'",
    )
    .run(intentId)
}
