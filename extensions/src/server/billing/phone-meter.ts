import { createHash } from "node:crypto"
import type { BillingDatabase } from "./database"
import { BillingError } from "./errors"
import { isEventLicence } from "../../core/billing"
import { activeGrants } from "./grants"

const callKey = (callId: string) =>
  createHash("sha256").update(callId).digest("hex")

export function phoneSeconds(db: BillingDatabase, gameId: string): number {
  const totals = db.sql
    .prepare(
      `SELECT COALESCE(SUM(seconds),0) AS n FROM (
        SELECT call_id,MAX(seconds) AS seconds FROM (
          SELECT call_id,MAX(0,MIN(86400,(COALESCE(ended_at,last_seen_at)-started_at)/1000)) AS seconds
            FROM billing_phone_calls WHERE game_id=?
          UNION ALL SELECT call_id,seconds FROM billing_phone_usage WHERE game_id=?
        ) GROUP BY call_id
      )`,
    )
    .get(gameId, gameId) as { n: number }

  return Math.floor(totals.n)
}

// oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
export function beginPhoneCall(
  db: BillingDatabase,
  tenantId: string,
  gameId: string,
  callId: string,
  now = Date.now(),
): boolean {
  return db.transaction(() => {
    const game = db.sql
      .prepare(
        `SELECT b.tenant_id,b.phone_minutes,b.started_at,b.grant_id,g.plan_id,b.source_quiz_id
          FROM billing_games b JOIN billing_grants g ON g.id=b.grant_id
          WHERE b.game_id=? AND g.tenant_id=b.tenant_id`,
      )
      .get(gameId) as
      | {
          tenant_id: string
          phone_minutes: number
          started_at: number | null
          grant_id: string
          plan_id: string
          source_quiz_id: string | null
        }
      | undefined

    if (!game || game.tenant_id !== tenantId) {
      throw new BillingError("notFound", 404)
    }

    const unlimited = isEventLicence(game.plan_id)

    // Started rooms retain their existing continuity guarantee. An unstarted
    // event must still have a valid paid grant; analytics never gates calls.
    if (
      unlimited &&
      game.started_at === null &&
      !activeGrants(db, tenantId, now).some(
        (grant) =>
          grant.id === game.grant_id &&
          Boolean(game.source_quiz_id) &&
          grant.sourceQuizId === game.source_quiz_id,
      )
    ) {
      throw new BillingError("noGames")
    }

    const known = db.sql
      .prepare(
        "SELECT ended_at FROM billing_phone_calls WHERE game_id=? AND call_id=?",
      )
      .get(gameId, callKey(callId)) as { ended_at: number | null } | undefined

    if (known) {
      if (known.ended_at !== null) {
        throw new BillingError("invalidRequest", 400)
      }

      db.sql
        .prepare(
          "UPDATE billing_phone_calls SET last_seen_at=MAX(last_seen_at,?) WHERE game_id=? AND call_id=?",
        )
        .run(now, gameId, callKey(callId))

      return false
    }

    if (!unlimited && phoneSeconds(db, gameId) >= game.phone_minutes * 60) {
      throw new BillingError("phoneLimit")
    }

    db.sql
      .prepare("INSERT INTO billing_phone_calls VALUES (?,?,?,NULL,?)")
      .run(gameId, callKey(callId), now, now)

    return true
  })
}

// oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
export function endPhoneCall(
  db: BillingDatabase,
  gameId: string,
  callId: string,
  now = Date.now(),
) {
  db.sql
    .prepare(
      "UPDATE billing_phone_calls SET ended_at=? WHERE game_id=? AND call_id=? AND ended_at IS NULL",
    )
    .run(now, gameId, callKey(callId))
}

// Undo only a fresh reservation whose native participant admission failed.
// A rejected attempt did not end the still-connected provider call. Never erase
// an ended call, a heartbeat, or provider usage that proves accepted activity.
// The caller must pass only a call newly created by beginPhoneCall.
export function cancelPhoneCallReservation(
  db: BillingDatabase,
  gameId: string,
  callId: string,
): boolean {
  const key = callKey(callId)
  const result = db.sql
    .prepare(
      `DELETE FROM billing_phone_calls
       WHERE game_id=? AND call_id=? AND ended_at IS NULL
         AND started_at=last_seen_at
         AND NOT EXISTS (
           SELECT 1 FROM billing_phone_usage u
           WHERE u.game_id=billing_phone_calls.game_id
             AND u.call_id=billing_phone_calls.call_id
         )`,
    )
    .run(gameId, key)

  if (Number(result.changes) > 0) {
    db.notifyCommitted()
  }

  return Number(result.changes) === 1
}
