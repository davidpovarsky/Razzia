import { createHash } from "node:crypto"
import type { BillingDatabase } from "./database"
import { BillingError } from "./errors"

export function checkoutRequestProvider(
  db: BillingDatabase,
  tenantId: string,
  requestId: string,
): "paddle" | "creem" | "stripe" | undefined {
  const owners = (["paddle", "creem", "stripe"] as const).filter((provider) => {
    const prefix = provider === "paddle" ? "" : `${provider}:`
    const id = createHash("sha256")
      .update(`${prefix}${tenantId}:${requestId}`)
      .digest("hex")

    return Boolean(
      db.sql
        .prepare("SELECT 1 FROM billing_intents WHERE id=? AND tenant_id=?")
        .get(id, tenantId),
    )
  })

  if (owners.length > 1) {
    throw new BillingError("checkoutPending")
  }

  return owners.at(0)
}
