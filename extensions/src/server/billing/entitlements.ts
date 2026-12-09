import { createHash } from "node:crypto"
import { isEventLicence, type BillingUsage } from "../../core/billing"
import type { BillingDatabase } from "./database"
import { BillingError } from "./errors"
import { activeGrants, remainingGames, licenceParticipantLimit } from "./grants"
import {
  admitLicenceIdentity,
  PRACTICE_PARTICIPANT_LIMIT,
  usesUniqueParticipants,
  type LicenceRoomMode,
} from "./unique-participants"
import { phoneSeconds } from "./phone-meter"
import { JoinRejected } from "./join-rejected"

interface GameRow {
  game_id: string
  tenant_id: string
  grant_id: string
  participants: number
  started_at: number | null
  phone_minutes: number
  plan_id: string
  source_quiz_id: string | null
  unique_participants: number
  room_mode: LicenceRoomMode
  grant_participants: number
}

export class Entitlements {
  private readonly db: BillingDatabase
  constructor(db: BillingDatabase) {
    this.db = db
  }
  private game(tenantId: string, gameId: string): GameRow | undefined {
    const row = this.db.sql
      .prepare(
        "SELECT b.*,g.plan_id,g.unique_participants,g.participants AS grant_participants FROM billing_games b JOIN billing_grants g ON g.id=b.grant_id WHERE b.game_id=? AND g.tenant_id=b.tenant_id",
      )
      .get(gameId) as GameRow | undefined

    if (row && row.tenant_id !== tenantId) {
      throw new BillingError("notFound", 404)
    }

    return row
  }
  // oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
  private bind(
    tenantId: string,
    gameId: string,
    now: number,
    minimum = 0,
    sourceQuizId?: string,
    mode?: LicenceRoomMode,
  ): GameRow {
    const existing = this.game(tenantId, gameId)

    if (existing && sourceQuizId && existing.source_quiz_id !== sourceQuizId) {
      throw new BillingError("invalidRequest", 400)
    }

    if (existing && mode !== undefined && mode !== existing.room_mode) {
      throw new BillingError("invalidRequest", 400)
    }

    if (existing && isEventLicence(existing.plan_id)) {
      // An opened room must not silently move to a different licence on renewal.
      if (
        existing.started_at === null &&
        !activeGrants(this.db, tenantId, now).some(
          (g) =>
            g.id === existing.grant_id &&
            g.sourceQuizId === existing.source_quiz_id,
        )
      ) {
        throw new BillingError("noGames")
      }

      return existing
    }

    const roomMode = existing?.room_mode ?? mode ?? "live"
    const quizId = existing?.source_quiz_id ?? sourceQuizId ?? null

    if (existing?.started_at !== null && existing) {
      return existing
    }

    const grants = activeGrants(this.db, tenantId, now)
    const upgrades = grants.filter((g) =>
      this.db.sql
        .prepare("SELECT 1 FROM billing_grants WHERE id=? AND target_game=?")
        .get(g.id, gameId),
    )
    const extraParticipants = Math.max(
      0,
      ...upgrades.map((g) => g.participants),
    )
    const extraPhoneMinutes = Math.max(
      0,
      ...upgrades.map((g) => g.phoneMinutes),
    )
    const grant = grants.find(
      (g) =>
        Math.max(g.participants, extraParticipants) >= minimum &&
        (roomMode !== "practice" ||
          (isEventLicence(g.planId) &&
            usesUniqueParticipants(this.db, g.id))) &&
        (isEventLicence(g.planId)
          ? Boolean(quizId && g.sourceQuizId === quizId)
          : remainingGames(this.db, g) > 0) &&
        !this.db.sql
          .prepare(
            "SELECT 1 FROM billing_grants WHERE id=? AND (target_game IS NOT NULL OR target_grant_id IS NOT NULL)",
          )
          .get(g.id),
    )

    if (!grant) {
      throw new BillingError("noGames")
    }

    const unique = usesUniqueParticipants(this.db, grant.id)
    let limit = Math.max(grant.participants, extraParticipants)

    if (roomMode === "practice") {
      limit = PRACTICE_PARTICIPANT_LIMIT
    } else if (unique) {
      limit = licenceParticipantLimit(this.db, {
        tenantId,
        grantId: grant.id,
        base: grant.participants,
        now,
      })
    }

    this.db.sql
      .prepare(
        `INSERT INTO billing_games (game_id,tenant_id,grant_id,participants,phone_minutes,source_quiz_id,room_mode)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(game_id) DO UPDATE SET grant_id=excluded.grant_id,
      participants=excluded.participants,phone_minutes=excluded.phone_minutes,source_quiz_id=excluded.source_quiz_id`,
      )
      .run(
        gameId,
        tenantId,
        grant.id,
        limit,
        Math.max(grant.phoneMinutes, extraPhoneMinutes),
        quizId,
        roomMode,
      )

    const bound = this.game(tenantId, gameId)

    if (!bound) {
      throw new BillingError("unavailable", 503)
    }

    return bound
  }
  // oxlint-disable-next-line eslint/max-params -- Explicit room reservation coordinates.
  reserve(
    tenantId: string,
    gameId: string,
    now = Date.now(),
    sourceQuizId?: string,
    mode: LicenceRoomMode = "live",
  ) {
    this.db.transaction(() => {
      this.bind(tenantId, gameId, now, 0, sourceQuizId, mode)
    })
  }
  start(tenantId: string, gameId: string, now = Date.now()) {
    this.db.transaction(() => {
      const existing = this.game(tenantId, gameId)

      if (existing && existing.started_at !== null) {
        return
      }

      const count = this.count(gameId)
      this.bind(tenantId, gameId, now, count)
      this.db.sql
        .prepare("UPDATE billing_games SET started_at=? WHERE game_id=?")
        .run(now, gameId)
    })
  }
  count(gameId: string): number {
    return (
      this.db.sql
        .prepare(
          "SELECT COUNT(*) AS n FROM billing_participants WHERE game_id=?",
        )
        .get(gameId) as { n: number }
    ).n
  }
  // oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
  admit(
    tenantId: string,
    gameId: string,
    identity: string,
    action: () => string | null,
    licenceIdentity = identity,
    rebind = false,
  ): string | null {
    try {
      this.db.transaction(() => {
        const existing = this.game(tenantId, gameId)
        const now = Date.now()
        const game = existing ?? this.bind(tenantId, gameId, now)

        if (
          isEventLicence(game.plan_id) &&
          game.started_at === null &&
          !activeGrants(this.db, tenantId, now).some(
            (grant) =>
              grant.id === game.grant_id &&
              Boolean(game.source_quiz_id) &&
              grant.sourceQuizId === game.source_quiz_id,
          )
        ) {
          throw new BillingError("noGames")
        }

        // Legacy room rebinds already passed native roster admission. For the
        // new policy, a different verified client/device must consume a seat.
        if (rebind && game.unique_participants !== 1) {
          const result = action()

          if (result) {
            throw new JoinRejected(result)
          }

          return
        }

        const unique = game.unique_participants === 1
        const key = unique
          ? admitLicenceIdentity(this.db, {
              grantId: game.grant_id,
              mode: game.room_mode,
              identity: licenceIdentity,
              limit:
                game.room_mode === "practice"
                  ? PRACTICE_PARTICIPANT_LIMIT
                  : licenceParticipantLimit(this.db, {
                      tenantId,
                      grantId: game.grant_id,
                      base: game.grant_participants,
                      now,
                    }),
            })
          : createHash("sha256").update(identity).digest("hex")
        const known = this.db.sql
          .prepare(
            "SELECT 1 FROM billing_participants WHERE game_id=? AND identity=?",
          )
          .get(gameId, key)

        if (!known) {
          if (
            !unique &&
            this.count(gameId) >= this.gameParticipantLimit(game, now)
          ) {
            throw new BillingError("participantLimit")
          }

          this.db.sql
            .prepare("INSERT INTO billing_participants VALUES (?,?)")
            .run(gameId, key)
        }

        const result = action()

        if (result) {
          throw new JoinRejected(result)
        }
      })

      return null
    } catch (error) {
      if (error instanceof JoinRejected) {
        return error.reason
      }

      if (error instanceof BillingError) {
        return error.message
      }

      throw error
    }
  }
  // oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
  upgrade(
    tenantId: string,
    gameId: string,
    participants: number,
    phoneMinutes: number,
  ) {
    if (!this.game(tenantId, gameId)) {
      throw new BillingError("notFound", 404)
    }

    this.db.sql
      .prepare(
        `UPDATE billing_games SET participants=MAX(participants,?),
      phone_minutes=MAX(phone_minutes,?) WHERE game_id=?`,
      )
      .run(participants, phoneMinutes, gameId)
  }
  // Cumulative server/provider duration per call, not additive per webhook retry.
  // oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
  recordPhoneUsage(
    tenantId: string,
    gameId: string,
    callId: string,
    seconds: number,
  ) {
    if (
      !Number.isSafeInteger(seconds) ||
      seconds < 0 ||
      seconds > 86400 ||
      !callId ||
      callId.length > 128
    ) {
      throw new BillingError("invalidRequest", 400)
    }

    this.db.transaction(() => {
      if (!this.game(tenantId, gameId)) {
        throw new BillingError("notFound", 404)
      }

      const key = createHash("sha256").update(callId).digest("hex")
      this.db.sql
        .prepare(
          `INSERT INTO billing_phone_usage VALUES (?,?,?)
        ON CONFLICT(game_id,call_id) DO UPDATE SET seconds=MAX(seconds,excluded.seconds)`,
        )
        .run(gameId, key, seconds)
    })
  }
  assertOwned(tenantId: string, gameId: string) {
    if (!this.game(tenantId, gameId)) {
      throw new BillingError("notFound", 404)
    }
  }
  private gameParticipantLimit(game: GameRow, now: number): number {
    if (!isEventLicence(game.plan_id)) {
      return game.participants
    }

    if (game.room_mode === "practice") {
      return PRACTICE_PARTICIPANT_LIMIT
    }

    const limit = licenceParticipantLimit(this.db, {
      tenantId: game.tenant_id,
      grantId: game.grant_id,
      base: game.grant_participants,
      now,
      includeRoomUpgrades: game.unique_participants === 1,
    })

    return game.unique_participants === 1
      ? limit
      : Math.max(game.participants, limit)
  }
  usage(tenantId: string): BillingUsage[] {
    return (
      this.db.sql
        .prepare(
          "SELECT b.*,g.plan_id,g.unique_participants,g.participants AS grant_participants FROM billing_games b JOIN billing_grants g ON g.id=b.grant_id WHERE b.tenant_id=? AND g.tenant_id=b.tenant_id ORDER BY b.rowid DESC LIMIT 100",
        )
        .all(tenantId) as unknown as GameRow[]
    ).map((game) => ({
      gameId: game.game_id,
      ...(isEventLicence(game.plan_id)
        ? { licenceId: game.grant_id, roomMode: game.room_mode }
        : {}),
      participantLimit: this.gameParticipantLimit(game, Date.now()),
      participants: this.count(game.game_id),
      started: game.started_at !== null,
      phoneMinutes: game.phone_minutes,
      ...(isEventLicence(game.plan_id) ? { phoneUnlimited: true } : {}),
      phoneSeconds: phoneSeconds(this.db, game.game_id),
    }))
  }
}
