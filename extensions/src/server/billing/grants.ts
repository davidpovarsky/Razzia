import {
  isEventLicence,
  type BillingGrant,
  type BillingPlan,
  type EventLicence,
} from "../../core/billing"
import { BillingError } from "./errors"
import type { BillingDatabase } from "./database"
import { eventLicenceExpiry } from "./event-licence"

export const grantColumns = `id, tenant_id AS tenantId, plan_id AS planId,
  participants, games, phone_minutes AS phoneMinutes, starts_at AS startsAt,
  COALESCE(expires_at,legacy_event_expires_at) AS expiresAt, revoked, target_game AS targetGame, source_quiz_id AS sourceQuizId`

export function activeGrants(
  db: BillingDatabase,
  tenantId: string,
  now: number,
): BillingGrant[] {
  const grants = db.sql
    .prepare(
      `SELECT ${grantColumns} FROM billing_grants
    WHERE tenant_id=? AND revoked=0 AND starts_at<=? AND (expires_at IS NULL OR expires_at>?)
    AND (subscription_id IS NULL OR EXISTS (SELECT 1 FROM billing_subscriptions s
      WHERE s.id=billing_grants.subscription_id AND s.status IN ('active','trialing','past_due')))
    ORDER BY expires_at IS NULL, expires_at, id`,
    )
    .all(tenantId, now, now) as unknown as BillingGrant[]

  return grants
    .map((grant) => ({
      ...grant,
      expiresAt: eventLicenceExpiry(
        grant.planId,
        grant.startsAt,
        grant.expiresAt,
      ),
    }))
    .filter((grant) => grant.expiresAt === null || grant.expiresAt > now)
    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
}

export function insertGrant(
  db: BillingDatabase,
  args: {
    id: string
    tenantId: string
    plan: BillingPlan
    startsAt: number
    expiresAt: number | null
    subscriptionId?: string | null
    transactionId: string
    targetGame?: string | null
    sourceQuizId?: string | null
  },
) {
  const expiresAt = eventLicenceExpiry(
    args.plan.id,
    args.startsAt,
    args.expiresAt,
  )
  db.sql
    .prepare(
      `INSERT OR IGNORE INTO billing_grants
    (id,tenant_id,plan_id,participants,games,phone_minutes,starts_at,expires_at,subscription_id,transaction_id,target_game,paid_ends_at,source_quiz_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      args.id,
      args.tenantId,
      args.plan.id,
      args.plan.participants,
      args.plan.games,
      args.plan.phoneMinutes,
      args.startsAt,
      expiresAt,
      args.subscriptionId ?? null,
      args.transactionId,
      args.targetGame ?? null,
      expiresAt,
      isEventLicence(args.plan.id) ? (args.sourceQuizId ?? null) : null,
    )
}

export function remainingGames(
  db: BillingDatabase,
  grant: BillingGrant,
): number {
  if (isEventLicence(grant.planId)) {
    return grant.sourceQuizId ? 0 : 1
  }

  const row = db.sql
    .prepare(
      "SELECT COUNT(*) AS n FROM billing_games WHERE grant_id=? AND started_at IS NOT NULL",
    )
    .get(grant.id) as { n: number }

  return Math.max(0, grant.games - row.n)
}

/** This list is account-scoped and includes expired grants for the account UI. */
export function eventLicences(
  db: BillingDatabase,
  tenantId: string,
  now: number,
): EventLicence[] {
  const rows = db.sql
    .prepare(
      `SELECT ${grantColumns} FROM billing_grants WHERE tenant_id=? ORDER BY starts_at DESC,id`,
    )
    .all(tenantId) as unknown as BillingGrant[]

  return rows
    .filter((g) => isEventLicence(g.planId))
    .map((g) => {
      const expiresAt = eventLicenceExpiry(g.planId, g.startsAt, g.expiresAt)!

      return {
        id: g.id,
        sourceQuizId: g.sourceQuizId ?? null,
        participants: g.participants,
        expiresAt,
        status: g.revoked
          ? "revoked"
          : expiresAt <= now
            ? "expired"
            : g.sourceQuizId
              ? "active"
              : "unassigned",
      }
    })
}

/** Explicit one-time assignment. The caller must authenticate ownership of the quiz. */
export function assignEventLicence(
  db: BillingDatabase,
  tenantId: string,
  grantId: string,
  quizId: string,
  now = Date.now(),
) {
  return db.transaction(() => {
    const grant = activeGrants(db, tenantId, now).find(
      (g) => g.id === grantId && isEventLicence(g.planId),
    )

    if (!grant) {
      throw new BillingError("notFound", 404)
    }

    if (grant.sourceQuizId === quizId) {
      return
    }

    if (grant.sourceQuizId) {
      throw new BillingError("invalidRequest", 400)
    }

    if (
      activeGrants(db, tenantId, now).some(
        (g) => isEventLicence(g.planId) && g.sourceQuizId === quizId,
      )
    ) {
      throw new BillingError("invalidRequest", 400)
    }

    const result = db.sql
      .prepare(
        "UPDATE billing_grants SET source_quiz_id=? WHERE id=? AND tenant_id=? AND source_quiz_id IS NULL AND revoked=0",
      )
      .run(quizId, grantId, tenantId)

    if (Number(result.changes) !== 1) {
      throw new BillingError("invalidRequest", 400)
    }
  })
}
