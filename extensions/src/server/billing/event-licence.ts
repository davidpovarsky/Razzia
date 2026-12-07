import { isEventLicence } from "../../core/billing"
import { BillingError } from "./errors"

const dayMs = 86_400_000

export function eventLicenceDays(env = process.env): number {
  const days = Number(env.TADAZZ_EVENT_LICENCE_DAYS ?? 30)

  if (!Number.isSafeInteger(days) || days < 1 || days > 3650) {
    throw new BillingError("configuration", 503)
  }

  return days
}

export function eventLicenceExpiry(
  planId: string,
  startsAt: number,
  expiresAt: number | null,
): number | null {
  if (!isEventLicence(planId) || expiresAt !== null) {
    return expiresAt
  }

  return startsAt + eventLicenceDays() * dayMs
}
