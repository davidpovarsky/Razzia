import { checkoutRequestProvider } from "./checkout-identity"
import {
  billingCurrencies,
  isEventLicence,
  type BillingSnapshot,
} from "../../core/billing"
import { eventLicenceDays } from "./event-licence"
import {
  billingOfferPlans,
  compatibleStripeConfig,
  isBillingCheckoutConfigured,
  isPrimaryBillingCheckoutConfigured,
  type BillingConfig,
} from "./config"
import { BillingDatabase } from "./database"
import { Entitlements } from "./entitlements"
import {
  activeGrants,
  remainingGames,
  eventLicences,
  assignEventLicence,
} from "./grants"
import { BillingCheckout, type CheckoutRequest } from "./checkout"
import { PaddleClient } from "./paddle/client"
import { PaddleInbox } from "./paddle/inbox"
import { reconcileBilling } from "./reconcile"
import { CreemBilling } from "./creem/service"
import { StripeBilling } from "./stripe/service"
import { stripeCheckoutConfigured } from "./stripe/config"
import { BillingError } from "./errors"
import {
  licenceUpgradeOffers,
  pendingUpgradeProvider,
} from "./licence-upgrades"
import { upgradeTiers } from "./upgrade-plans"

export class BillingService {
  readonly database: BillingDatabase
  readonly entitlements: Entitlements
  readonly checkout: BillingCheckout
  readonly inbox: PaddleInbox
  readonly creem?: CreemBilling
  readonly stripe?: StripeBilling
  private readonly provider: PaddleClient
  readonly config: BillingConfig
  constructor(
    config: BillingConfig,
    path: string,
    request: typeof fetch = fetch,
  ) {
    this.config = config
    this.database = new BillingDatabase(path)
    this.entitlements = new Entitlements(this.database)
    this.provider = new PaddleClient(config, request)
    this.checkout = new BillingCheckout(
      this.database,
      config,
      this.provider,
      this.entitlements,
    )
    this.inbox = new PaddleInbox(this.database, this.entitlements, config)

    if (config.provider === "creem") {
      this.creem = new CreemBilling(this.database, config, request)
    }

    const stripe = compatibleStripeConfig(config)

    if (stripe) {
      this.stripe = new StripeBilling(this.database, stripe, request)
    }
  }
  snapshot(tenantId: string): BillingSnapshot {
    const catalog = billingOfferPlans(this.config)

    return {
      enabled: this.config.enabled,
      configured: isBillingCheckoutConfigured(this.config),
      environment: this.config.environment,
      currencies:
        this.creem || this.stripe
          ? [
              ...new Set(
                catalog.flatMap((p) => p.prices.map((price) => price.currency)),
              ),
            ]
          : billingCurrencies,
      plans: catalog
        .filter((plan) => !upgradeTiers(plan.id))
        .map((plan) =>
          isEventLicence(plan.id)
            ? {
                ...plan,
                phoneUnlimited: true as const,
                validityDays: eventLicenceDays(),
              }
            : plan,
        ),
      hasCustomer:
        !this.creem &&
        Boolean(
          this.database.sql
            .prepare("SELECT 1 FROM billing_customers WHERE tenant_id=?")
            .get(tenantId),
        ),
      grants: activeGrants(this.database, tenantId, Date.now())
        .filter((grant) => grant.targetGame === null && !grant.targetGrant)
        .map((g) => ({
          ...g,
          remainingGames: remainingGames(this.database, g),
        })),
      eventLicences: eventLicences(this.database, tenantId, Date.now()),
      licenceUpgradeOffers: [
        ...(this.config.enabled &&
        this.stripe &&
        stripeCheckoutConfigured(this.stripe.config)
          ? licenceUpgradeOffers(
              this.database,
              tenantId,
              "stripe",
              this.stripe.config,
            )
          : []),
        ...(this.creem && isPrimaryBillingCheckoutConfigured(this.config)
          ? licenceUpgradeOffers(this.database, tenantId, "creem", this.config)
          : []),
      ],
      games: this.entitlements.usage(tenantId),
      subscriptions: this.database.sql
        .prepare(
          `SELECT id,status,scheduled_change AS scheduledChange,period_end AS periodEnd
        FROM billing_subscriptions WHERE tenant_id=?`,
        )
        .all(tenantId) as unknown as BillingSnapshot["subscriptions"],
    }
  }
  assignLicence(tenantId: string, grantId: string, quizId: string) {
    assignEventLicence(this.database, tenantId, grantId, quizId)
  }
  async reconcile(tenantId: string) {
    if (!this.stripe) {
      if (this.creem) {
        return this.creem.reconcile(tenantId)
      }

      return reconcileBilling(
        this.database,
        this.provider,
        this.inbox,
        tenantId,
      )
    }

    const results = await Promise.allSettled([
      this.creem
        ? this.creem.reconcile(tenantId)
        : reconcileBilling(this.database, this.provider, this.inbox, tenantId),
      this.stripe.reconcile(tenantId),
    ])

    if (results.some((result) => result.status === "rejected")) {
      throw new BillingError("providerUnavailable", 502)
    }
  }
  checkoutProvider(
    tenantId: string,
    request: CheckoutRequest,
  ): "stripe" | "creem" | "paddle" {
    const existing = pendingUpgradeProvider(this.database, tenantId, request)

    if (existing) {
      return existing
    }

    // A retained purchase identity precedes today's provider routing.
    const prior = checkoutRequestProvider(
      this.database,
      tenantId,
      request.requestId,
    )

    if (prior) {
      if (
        (prior === "stripe" && !this.stripe) ||
        (prior === "creem" && !this.creem) ||
        (prior === "paddle" && this.config.provider === "creem")
      ) {
        throw new BillingError("checkoutPending")
      }

      return prior
    }

    if (
      this.stripe &&
      (this.stripe.ownsRequest(tenantId, request) ||
        (request.currency === "GBP" &&
          stripeCheckoutConfigured(this.stripe.config) &&
          this.stripe.config.catalog.some(
            (plan) => plan.id === request.planId,
          )))
    ) {
      return "stripe"
    }

    if (this.creem) {
      return "creem"
    }

    return "paddle"
  }
  async createCheckout(
    tenantId: string,
    request: CheckoutRequest,
    validateSourceQuiz?: () => void,
  ) {
    const provider = this.checkoutProvider(tenantId, request)

    if (provider === "stripe" && this.stripe) {
      return this.stripe.create(tenantId, request, validateSourceQuiz)
    }

    if (provider === "creem" && this.creem) {
      return this.creem.create(tenantId, request, validateSourceQuiz)
    }

    return this.checkout.create(tenantId, request, validateSourceQuiz)
  }
  close() {
    this.database.close()
  }
}
