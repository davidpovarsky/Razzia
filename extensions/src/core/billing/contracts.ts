import { z } from "zod"

export const billingCurrencies = ["ILS", "GBP", "USD", "EUR"] as const

export const billingCurrencySchema = z.enum(billingCurrencies)

export type BillingCurrency = z.infer<typeof billingCurrencySchema>

export const billingPriceSchema = z.strictObject({
  currency: billingCurrencySchema,
  priceId: z
    .string()
    .regex(
      /^(?:pri_[a-z0-9]{26}|prod_[A-Za-z0-9]{10,64}|price_[A-Za-z0-9]{8,80})$/u,
    ),
  amountMinor: z.number().int().positive().max(100_000_000),
})

export const billingPlanSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u),
    version: z.number().int().positive(),
    kind: z.enum(["single", "monthly", "upgrade"]),
    participants: z.number().int().min(1).max(10_000),
    games: z.number().int().min(1).max(10_000),
    phoneMinutes: z.number().int().min(0).max(1_000_000).default(0),
    prices: z.array(billingPriceSchema).min(1).max(4),
  })
  .superRefine((plan, ctx) => {
    if (
      new Set(plan.prices.map((p) => p.currency)).size !== plan.prices.length
    ) {
      ctx.addIssue({ code: "custom", message: "Duplicate currency" })
    }
  })

export type BillingPlan = z.infer<typeof billingPlanSchema>

// Public prices never include provider identifiers or account entitlements.
export const billingPublicPlanSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u),
  version: z.number().int().positive(),
  kind: z.enum(["single", "monthly"]),
  participants: z.number().int().min(1).max(10_000),
  games: z.number().int().min(1).max(10_000),
  phoneMinutes: z.number().int().min(0).max(1_000_000),
  phoneUnlimited: z.literal(true).optional(),
  validityDays: z.number().int().positive().optional(),
  prices: z
    .array(billingPriceSchema.omit({ priceId: true }))
    .min(1)
    .max(4),
})

export const billingPublicCatalogSchema = z
  .strictObject({
    enabled: z.boolean(),
    configured: z.boolean(),
    pricingPublished: z.literal(true).optional(),
    environment: z.enum(["sandbox", "live"]),
    currencies: z.array(billingCurrencySchema).max(4),
    plans: z.array(billingPublicPlanSchema).max(100),
  })
  .superRefine((catalog, ctx) => {
    if (
      (catalog.environment !== "live" ||
        ((!catalog.enabled || !catalog.configured) &&
          !catalog.pricingPublished)) &&
      (catalog.plans.length > 0 || catalog.currencies.length > 0)
    ) {
      ctx.addIssue({ code: "custom", message: "Public catalog is unavailable" })
    }

    if (catalog.pricingPublished && catalog.environment !== "live") {
      ctx.addIssue({
        code: "custom",
        message: "Published pricing must be live",
      })
    }
  })

export type BillingPublicCatalog = z.infer<typeof billingPublicCatalogSchema>

export const billingCatalogSchema = z
  .array(billingPlanSchema)
  .max(100)
  .superRefine((plans, ctx) => {
    const ids = plans.map((p) => p.id)
    const prices = plans.flatMap((p) => p.prices.map((price) => price.priceId))

    if (
      new Set(ids).size !== ids.length ||
      new Set(prices).size !== prices.length
    ) {
      ctx.addIssue({ code: "custom", message: "Duplicate plan or price" })
    }
  })

export interface BillingGrant {
  id: string
  tenantId: string
  planId: string
  participants: number
  games: number
  phoneMinutes: number
  startsAt: number
  expiresAt: number | null
  revoked: number
  targetGame: string | null
  targetGrant?: string | null
  sourceQuizId?: string | null
}

export interface BillingUsage {
  gameId: string
  licenceId?: string
  roomMode?: "live" | "practice"
  participants: number
  participantLimit: number
  started: boolean
  phoneSeconds: number
  phoneMinutes: number
  phoneUnlimited?: boolean
}

export interface EventLicence {
  id: string
  sourceQuizId: string | null
  participants: number
  expiresAt: number
  /** Present for licences sold under the unique-participant policy. */
  uniqueParticipantsUsed?: number
  practiceParticipantsUsed?: number
  practiceParticipantLimit?: number
  status: "active" | "unassigned" | "expired" | "revoked"
}

export interface LicenceUpgradeOffer {
  grantId: string
  planId: string
  currency: BillingCurrency
  participants: number
  amountMinor: number
  pendingRequestId?: string
}

export interface BillingSnapshot {
  legacyAccess?: boolean
  enabled: boolean
  configured: boolean
  environment: "sandbox" | "live"
  currencies: readonly BillingCurrency[]
  plans: Array<BillingPlan & { phoneUnlimited?: true; validityDays?: number }>
  grants: Array<BillingGrant & { remainingGames: number }>
  eventLicences?: EventLicence[]
  licenceUpgradeOffers?: LicenceUpgradeOffer[]
  games: BillingUsage[]
  hasCustomer: boolean
  subscriptions: Array<{
    id: string
    status: string
    scheduledChange: string | null
    periodEnd: number | null
  }>
}
