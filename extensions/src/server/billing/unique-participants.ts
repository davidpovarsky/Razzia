import { createHmac, randomBytes } from "node:crypto"
import type { BillingDatabase } from "./database"
import { BillingError } from "./errors"

export type LicenceRoomMode = "live" | "practice"

export const PRACTICE_PARTICIPANT_LIMIT = 5

export function usesUniqueParticipants(
  db: BillingDatabase,
  grantId: string,
): boolean {
  const row = db.sql
    .prepare("SELECT unique_participants FROM billing_grants WHERE id=?")
    .get(grantId) as { unique_participants: number } | undefined

  return row?.unique_participants === 1
}

export function countLicenceParticipants(
  db: BillingDatabase,
  grantId: string,
  mode: LicenceRoomMode,
): number {
  return (
    db.sql
      .prepare(
        "SELECT COUNT(*) AS n FROM billing_grant_participants WHERE grant_id=? AND mode=?",
      )
      .get(grantId, mode) as { n: number }
  ).n
}

// Call only inside the same BEGIN IMMEDIATE transaction as native room admission.
// A per-grant persistent random HMAC key avoids storing phone numbers or
// globally linkable identity digests in the entitlement ledger.
//
export function admitLicenceIdentity(
  db: BillingDatabase,
  input: {
    grantId: string
    mode: LicenceRoomMode
    identity: string
    limit: number
  },
): string {
  if (!input.identity || input.identity.length > 512) {
    throw new BillingError("invalidRequest", 400)
  }

  let row = db.sql
    .prepare("SELECT secret FROM billing_grant_identity_keys WHERE grant_id=?")
    .get(input.grantId) as { secret: string } | undefined

  if (!row) {
    row = { secret: randomBytes(32).toString("hex") }
    db.sql
      .prepare(
        "INSERT INTO billing_grant_identity_keys(grant_id,secret) VALUES (?,?)",
      )
      .run(input.grantId, row.secret)
  }

  const key = createHmac("sha256", Buffer.from(row.secret, "hex"))
    .update(input.identity)
    .digest("hex")
  const known = db.sql
    .prepare(
      "SELECT 1 FROM billing_grant_participants WHERE grant_id=? AND mode=? AND identity=?",
    )
    .get(input.grantId, input.mode, key)

  if (!known) {
    if (
      countLicenceParticipants(db, input.grantId, input.mode) >= input.limit
    ) {
      throw new BillingError(
        input.mode === "practice"
          ? "practiceParticipantLimit"
          : "participantLimit",
      )
    }

    db.sql
      .prepare(
        "INSERT INTO billing_grant_participants(grant_id,mode,identity) VALUES (?,?,?)",
      )
      .run(input.grantId, input.mode, key)
  }

  return key
}
