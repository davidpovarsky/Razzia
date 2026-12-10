import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { getAccountDb } from "./account-db"
import { getPath } from "./config"

export interface AccountProfile {
  id: string
  email: string
  verified: boolean
  supportPhoneE164: string | null
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }

  const sqliteError = error as Error & { errcode?: number; errstr?: string }
  const detail = `${sqliteError.message} ${sqliteError.errstr ?? ""}`

  return (
    sqliteError.errcode === 2067 ||
    /UNIQUE constraint failed/iu.test(detail)
  )
}

export function getAccount(id: string): AccountProfile | null {
  const record = getAccountDb()
    .prepare(
      `SELECT a.id,a.email,a.verified_at,a.disabled,p.support_phone_e164
       FROM accounts a
       LEFT JOIN account_support_phones p ON p.user_id=a.id
       WHERE a.id=?`,
    )
    .get(id) as
    | {
        id: string
        email: string
        verified_at: number | null
        disabled: number
        support_phone_e164: string | null
      }
    | undefined

  if (!record?.verified_at || record.disabled) {
    return null
  }

  return {
    id: record.id,
    email: record.email,
    verified: true,
    supportPhoneE164: record.support_phone_e164 ?? null,
  }
}

export function updateAccountSupportPhone(
  accountId: string,
  phoneE164: string | null,
):
  | { ok: true; supportPhoneE164: string | null }
  | { ok: false; error: "not_found" | "phone_in_use" } {
  const db = getAccountDb()
  const active = db
    .prepare(
      "SELECT 1 FROM accounts WHERE id=? AND verified_at IS NOT NULL AND disabled=0",
    )
    .get(accountId)

  if (!active) {
    return { ok: false, error: "not_found" }
  }

  if (phoneE164 === null) {
    db.prepare("DELETE FROM account_support_phones WHERE user_id=?").run(
      accountId,
    )

    return { ok: true, supportPhoneE164: null }
  }

  try {
    db.prepare(
      `INSERT INTO account_support_phones(user_id,support_phone_e164,updated_at)
       VALUES(?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         support_phone_e164=excluded.support_phone_e164,
         updated_at=excluded.updated_at`,
    ).run(accountId, phoneE164, Date.now())

    return { ok: true, supportPhoneE164: phoneE164 }
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { ok: false, error: "phone_in_use" }
    }

    throw error
  }
}

export function findAccountIdBySupportPhone(phoneE164: string): string | null {
  const record = getAccountDb()
    .prepare(
      `SELECT a.id
       FROM account_support_phones p
       JOIN accounts a ON a.id=p.user_id
       WHERE p.support_phone_e164=? AND a.verified_at IS NOT NULL AND a.disabled=0`,
    )
    .get(phoneE164) as { id: string } | undefined

  return record?.id ?? null
}

export function ensureAccountStorage(id: string): void {
  const root = getPath(`tenants/${id}`)
  for (const folder of ["quizz", "results", "media", "extensions/quizzes"]) {
    mkdirSync(join(root, folder), { recursive: true })
  }
}
