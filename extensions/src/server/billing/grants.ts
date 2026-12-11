import {
  isEventLicence,
  type BillingGrant,
  type BillingPlan,
  type EventLicence,
} from "../../core/billing"
import { BillingError } from "./errors"
import type { BillingDatabase } from "./database"
import { eventLicenceExpiry } from "./event-licence"
import { upgradeTiers } from "./upgrade-plans"
import {
  countLicenceParticipants,
  PRACTICE_PARTICIPANT_LIMIT,
  usesUniqueParticipants,
} from "./unique-participants"

export const grantColumns = `id, tenant_id AS tenantId, plan_id AS planId,
  participants, games, phone_minutes AS phoneMinutes, starts_at AS startsAt,
  COALESCE(expires_at,legacy_event_expires_at) AS expiresAt, revoked, target_game AS targetGame, target_grant_id AS targetGrant, source_quiz_id AS sourceQuizId`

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
    targetGrant?: string | null
    sourceQuizId?: string | null
    uniqueParticipants?: boolean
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
    (id,tenant_id,plan_id,participants,games,phone_minutes,starts_at,expires_at,subscription_id,transaction_id,target_game,paid_ends_at,source_quiz_id,unique_participants,target_grant_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
      isEventLicence(args.plan.id)
        ? Number(args.uniqueParticipants ?? true)
        : 0,
      args.targetGrant ?? null,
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

// A paid, active upgrade attached to any room of this licence raises the
// licence-wide ceiling, never resets its identities. Refunded upgrades do not count.
//
export function licenceParticipantLimit(
  db: BillingDatabase,
  input: {
    tenantId: string
    grantId: string
    base: number
    now: number
    includeRoomUpgrades?: boolean
  },
): number {
  const upgrades = activeGrants(db, input.tenantId, input.now).filter(
    (grant) =>
      grant.targetGrant === input.grantId ||
      (input.includeRoomUpgrades !== false &&
        grant.targetGame &&
        db.sql
          .prepare(
            "SELECT 1 FROM billing_games WHERE game_id=? AND tenant_id=? AND grant_id=?",
          )
          .get(grant.targetGame, input.tenantId, input.grantId)),
  )

  let limit = Math.max(
    input.base,
    ...upgrades.filter((g) => !g.targetGrant).map((g) => g.participants),
  )
  // Stable upgrades may be purchased successively. A refunded earlier step
  // must not leave an unsupported later step independently effective.
  for (const grant of upgrades
    .filter((g) => g.targetGrant)
    .sort((a, b) => a.participants - b.participants)) {
    const pair = upgradeTiers(grant.planId)

    if (pair && pair.from <= limit && pair.to === grant.participants) {
      limit = Math.max(limit, pair.to)
    }
  }

  return limit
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
      const expiresAt = eventLicenceExpiry(g.planId, g.startsAt, g.expiresAt)

      if (expiresAt === null) {
        throw new BillingError("invalidRequest", 400)
      }

      const unique = usesUniqueParticipants(db, g.id)

      let status: EventLicence["status"] = "unassigned"

      if (g.revoked) {
        status = "revoked"
      } else if (expiresAt <= now) {
        status = "expired"
      } else if (g.sourceQuizId) {
        status = "active"
      }

      return {
        id: g.id,
        sourceQuizId: g.sourceQuizId ?? null,
        participants: licenceParticipantLimit(db, {
          tenantId,
          grantId: g.id,
          base: g.participants,
          now,
          includeRoomUpgrades: unique,
        }),
        ...(unique
          ? {
              uniqueParticipantsUsed: countLicenceParticipants(
                db,
                g.id,
                "live",
              ),
              practiceParticipantsUsed: countLicenceParticipants(
                db,
                g.id,
                "practice",
              ),
              practiceParticipantLimit: PRACTICE_PARTICIPANT_LIMIT,
            }
          : {}),
        expiresAt,
        status,
      }
    })
}

/** Explicit one-time assignment. The caller must authenticate ownership of the quiz. */
// oxlint-disable-next-line eslint/max-params -- Account, licence and quiz coordinates.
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
