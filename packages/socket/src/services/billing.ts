import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  BillingError,
  BillingService,
  readBillingConfig,
  beginPhoneCall,
  cancelPhoneCallReservation,
  endPhoneCall,
  startBillingMaintenance,
} from "@razzia/extensions/server"
import { invalidInput } from "./errors"
import { getAccountDb } from "./account-db"
import { startBillingActivity } from "./activity-billing"
import { roomAdmissionDraining } from "./release-admission"
import { resolveSiteMaintenance } from "./site-maintenance"

let service: BillingService | null = null
let stopMaintenance: (() => void) | null = null
let stopActivity: (() => void) | null = null

/** Explicit migration cutoff preserves the access existing pilot accounts had. */
export function isLegacyBillingAccount(tenantId: string): boolean {
  const cutoff = Number(process.env.TADAZZ_BILLING_LEGACY_BEFORE ?? 0)

  if (cutoff > 0 && Number.isSafeInteger(cutoff)) {
    const account = getAccountDb()
      .prepare("SELECT created_at FROM accounts WHERE id=?")
      .get(tenantId) as { created_at: number } | undefined

    if (account && account.created_at < cutoff) {
      return true
    }
  }

  return false
}

function gameBilling(tenantId: string) {
  return isLegacyBillingAccount(tenantId) ? null : getBilling()
}

export function getBilling(): BillingService | null {
  if (process.env.TADAZZ_BILLING_ENABLED !== "true") {
    return null
  }

  if (!service) {
    const config = readBillingConfig()
    service = new BillingService(config, billingDatabasePath())
    const maintenance = resolveSiteMaintenance()
    if (maintenance.kind !== "follower") {
      stopMaintenance = startBillingMaintenance(
        service,
        () => maintenance.kind === "owner" || !roomAdmissionDraining(),
      )

      try {
        stopActivity = startBillingActivity(service)
      } catch {
        /* Analytics must not block billing startup. */
      }
    }
  }

  return service
}

function billingDatabasePath() {
  return resolve(process.env.CONFIG_PATH ?? "config", "tadazz-billing.sqlite")
}

function openBillingDeletionGuard() {
  const path = billingDatabasePath()
  const prior = process.platform === "win32" ? null : process.umask(0o077)

  try {
    mkdirSync(dirname(path), { recursive: true })

    return new DatabaseSync(path, { timeout: 3000 })
  } finally {
    if (prior !== null) {
      process.umask(prior)
    }
  }
}

/** Protect the saved source without starting providers or migrating licences. */
export function withPendingCheckoutDeletionGuard(
  tenantId: string,
  quizId: string,
  remove: () => void,
) {
  // Open even an empty store: an absence check would race its first creation.
  // This connection performs no schema migration or payment/entitlement write.
  const sql = openBillingDeletionGuard()

  try {
    sql.exec("BEGIN IMMEDIATE")

    try {
      const hasIntents = sql
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='billing_intents'",
        )
        .get()

      const hasSourceBindings =
        hasIntents &&
        sql
          .prepare("PRAGMA table_info(billing_intents)")
          .all()
          .some((column) => column.name === "source_quiz_id")

      if (
        hasSourceBindings &&
        sql
          .prepare(
            "SELECT 1 FROM billing_intents WHERE tenant_id=? AND source_quiz_id=? AND completed=0 LIMIT 1",
          )
          .get(tenantId, quizId)
      ) {
        throw new BillingError("checkoutPending")
      }

      remove()
      sql.exec("COMMIT")
    } catch (error) {
      sql.exec("ROLLBACK")
      throw error
    }
  } finally {
    sql.close()
  }
}

export function closeBilling() {
  stopActivity?.()
  stopActivity = null
  stopMaintenance?.()
  stopMaintenance = null
  service?.close()
  service = null
}

export function requireBilling(): BillingService {
  const billing = getBilling()

  if (!billing) {
    throw new BillingError("disabled", 404)
  }

  return billing
}

// oxlint-disable-next-line eslint/max-params -- Trusted game reservation coordinates.
export function reserveBilledGame(
  tenantId: string,
  gameId: string,
  sourceQuizId?: string,
  mode: "live" | "practice" = "live",
) {
  try {
    const billing = gameBilling(tenantId)

    if (!billing && mode === "practice") {
      throw new BillingError("noGames")
    }

    billing?.entitlements.reserve(
      tenantId,
      gameId,
      Date.now(),
      sourceQuizId,
      mode,
    )
  } catch (error) {
    if (error instanceof BillingError) {
      throw invalidInput(error.message)
    }

    throw invalidInput("extensions:billing.errors.unavailable")
  }
}

export function startBilledGame(
  tenantId: string,
  gameId: string,
): string | null {
  try {
    gameBilling(tenantId)?.entitlements.start(tenantId, gameId)

    return null
  } catch (error) {
    if (error instanceof BillingError) {
      return error.message
    }

    return "extensions:billing.errors.unavailable"
  }
}

// oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
export function admitBilledParticipant(
  tenantId: string,
  gameId: string,
  identity: string,
  join: () => string | null,
  licenceIdentity = identity,
  rebind = false,
) {
  try {
    const billing = gameBilling(tenantId)

    return billing
      ? billing.entitlements.admit(
          tenantId,
          gameId,
          identity,
          join,
          licenceIdentity,
          rebind,
        )
      : join()
  } catch {
    return "extensions:billing.errors.unavailable"
  }
}

// oxlint-disable-next-line eslint/max-params -- Explicit account/game coordinates and injected dependencies form this boundary.
export function admitBilledPhone(
  tenantId: string,
  gameId: string,
  identity: string,
  callId: string,
  join: () => string | null,
  licenceIdentity = identity,
): string | null {
  const billing = gameBilling(tenantId)

  if (!billing) {
    return join()
  }

  let created = false

  try {
    created = beginPhoneCall(billing.database, tenantId, gameId, callId)
    const error = billing.entitlements.admit(
      tenantId,
      gameId,
      identity,
      join,
      licenceIdentity,
    )

    if (error && created) {
      cancelPhoneCallReservation(billing.database, gameId, callId)
    }

    return error
  } catch (error) {
    if (created) {
      cancelPhoneCallReservation(billing.database, gameId, callId)
    }

    return error instanceof BillingError
      ? error.message
      : "extensions:billing.errors.unavailable"
  }
}

export function finishBilledPhone(gameId: string, callId: string | undefined) {
  const billing = getBilling()

  if (billing && callId) {
    endPhoneCall(billing.database, gameId, callId)
  }
}
