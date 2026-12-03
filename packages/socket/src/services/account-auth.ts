import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto"
import { getAccountDb } from "./account-db"
import { passwordWorkAdmission } from "./password-work"
import { notifyManagedClientAccessChanged } from "./managed-clients"

const OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const VALID_CODE_MS = 10 * 60 * 1000

interface RawAccount {
  id: string
  email: string
  salt: string
  hash: string
  verified_at: number | null
  disabled: number
}

export interface PublicAccount {
  id: string
  email: string
  verified: boolean
}

export const canonicalEmail = (email: string) => email.trim().toLowerCase()

const passwordHash = (password: string, salt: Buffer): Promise<string> =>
  new Promise((resolve, reject) => {
    scryptCb(password, salt, 64, OPTIONS, (error, derived) => {
      if (error) {
        reject(error)
      } else {
        resolve(derived.toString("hex"))
      }
    })
  })

const account = (email: string): RawAccount | undefined =>
  getAccountDb()
    .prepare("SELECT * FROM accounts WHERE email=?")
    .get(canonicalEmail(email)) as RawAccount | undefined

export function activeAccount(id: string): PublicAccount | null {
  const row = getAccountDb()
    .prepare("SELECT id,email,verified_at,disabled FROM accounts WHERE id=?")
    .get(id) as
    Pick<RawAccount, "id" | "email" | "verified_at" | "disabled"> | undefined

  return row?.verified_at && !row.disabled
    ? { id: row.id, email: row.email, verified: true }
    : null
}

export function limitAction(
  key: string,
  limit: number,
  intervalMs: number,
): boolean {
  const now = Date.now()
  const db = getAccountDb()
  const cutoff = now - intervalMs
  // One conditional write keeps the budget effective across connections.
  const admitted = db
    .prepare(
      `INSERT INTO limits(key,period_at,attempts) VALUES(?,?,1)
      ON CONFLICT(key) DO UPDATE SET
        period_at=CASE WHEN limits.period_at<=? THEN excluded.period_at ELSE limits.period_at END,
        attempts=CASE WHEN limits.period_at<=? THEN 1 ELSE limits.attempts+1 END
      WHERE limits.period_at<=? OR limits.attempts<?
      RETURNING attempts`,
    )
    .get(key, now, cutoff, cutoff, cutoff, limit)

  return Boolean(admitted)
}

export function validateNewPassword(password: string): void {
  if (
    password.length < 12 ||
    password.length > 128 ||
    Buffer.byteLength(password) > 256
  ) {
    throw new Error("Password length must be between 12 and 128 characters")
  }
}

export function registerAccount(
  email: string,
  password: string,
): Promise<PublicAccount> {
  return passwordWorkAdmission.run(async () => {
    validateNewPassword(password)
    const norm = canonicalEmail(email)
    const known = account(norm)

    if (known) {
      return {
        id: known.id,
        email: known.email,
        verified: Boolean(known.verified_at),
      }
    }

    const id = randomUUID()
    const salt = randomBytes(16)
    const hash = await passwordHash(password, salt)
    getAccountDb()
      .prepare(
        "INSERT INTO accounts(id,email,salt,hash,created_at) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING",
      )
      .run(id, norm, salt.toString("hex"), hash, Date.now())

    // A concurrent registration must never replace the winning credential.
    const registered = account(norm)

    if (!registered) {
      throw new Error("Registered account is unavailable")
    }

    return {
      id: registered.id,
      email: registered.email,
      verified: Boolean(registered.verified_at),
    }
  })
}

function digestCode(id: string, purpose: string, value: string): string {
  return createHmac("sha256", process.env.JWT_SECRET ?? "")
    .update([id, purpose, value].join(":"))
    .digest("hex")
}

export function canIssueCode(id: string, purpose: string): boolean {
  const row = getAccountDb()
    .prepare("SELECT sent_at FROM codes WHERE user_id=? AND purpose=?")
    .get(id, purpose) as { sent_at: number } | undefined

  return !row || Date.now() - row.sent_at >= 60000
}

export function issueCode(id: string, purpose: "verify" | "reset"): string {
  const value = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const now = Date.now()
  getAccountDb()
    .prepare(
      `INSERT INTO codes(user_id,purpose,digest,expires_at,sent_at) VALUES(?,?,?,?,?)
    ON CONFLICT(user_id,purpose) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,sent_at=excluded.sent_at,attempts=0`,
    )
    .run(id, purpose, digestCode(id, purpose, value), now + VALID_CODE_MS, now)

  return value
}

export function accountForEmail(email: string): PublicAccount | null {
  const item = account(email)

  return item && !item.disabled
    ? { id: item.id, email: item.email, verified: Boolean(item.verified_at) }
    : null
}

interface VerifiedCode {
  user: RawAccount
  purpose: "verify" | "reset"
  digest: string
  expiresAt: number
  sentAt: number
}

/** Charge an attempt atomically before any expensive password operation. */
function verifyCode(
  email: string,
  purpose: "verify" | "reset",
  value: string,
): VerifiedCode | null {
  if (!/^\d{6}$/u.test(value)) {
    return null
  }

  const user = account(email)

  if (!user || user.disabled) {
    return null
  }

  const row = getAccountDb()
    .prepare(
      `UPDATE codes SET attempts=attempts+1
      WHERE user_id=? AND purpose=? AND expires_at>=? AND attempts<5
      RETURNING digest,expires_at,sent_at`,
    )
    .get(user.id, purpose, Date.now()) as
    { digest: string; expires_at: number; sent_at: number } | undefined

  if (!row) {
    return null
  }

  const actual = Buffer.from(digestCode(user.id, purpose, value), "hex")
  const expected = Buffer.from(row.digest, "hex")

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null
  }

  return {
    user,
    purpose,
    digest: row.digest,
    expiresAt: row.expires_at,
    sentAt: row.sent_at,
  }
}

/** Call within the same transaction as the action authorized by the code. */
function consumeVerifiedCode(verified: VerifiedCode): PublicAccount | null {
  const { user, purpose, digest, expiresAt, sentAt } = verified
  const db = getAccountDb()
  const current = account(user.email)

  if (!current || current.id !== user.id || current.disabled) {
    return null
  }

  // A code replaced, expired or consumed while scrypt ran cannot authorize
  // this operation. Matching the issuance also preserves any newer code.
  const consumed = db
    .prepare(
      `DELETE FROM codes WHERE user_id=? AND purpose=? AND digest=?
      AND expires_at=? AND sent_at=? AND expires_at>=?
      RETURNING user_id`,
    )
    .get(user.id, purpose, digest, expiresAt, sentAt, Date.now())

  if (!consumed) {
    return null
  }

  if (purpose === "verify") {
    db.prepare(
      "UPDATE accounts SET verified_at=COALESCE(verified_at,?) WHERE id=?",
    ).run(Date.now(), user.id)
  }

  return {
    id: current.id,
    email: current.email,
    verified: purpose === "verify" || Boolean(current.verified_at),
  }
}

export function consumeCode(
  email: string,
  purpose: "verify" | "reset",
  value: string,
): PublicAccount | null {
  const db = getAccountDb()
  db.exec("BEGIN IMMEDIATE")

  try {
    const verified = verifyCode(email, purpose, value)
    const user = verified ? consumeVerifiedCode(verified) : null
    db.exec("COMMIT")

    return user
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}

export function authenticate(
  email: string,
  password: string,
): Promise<PublicAccount | null> {
  return passwordWorkAdmission.run(async () => {
    if (
      typeof password !== "string" ||
      password.length > 128 ||
      Buffer.byteLength(password) > 256
    ) {
      return null
    }

    const normalized = canonicalEmail(email)
    const key = createHmac("sha256", process.env.JWT_SECRET ?? "")
      .update(`login:${normalized}`)
      .digest("hex")

    if (!limitAction(key, 12, 15 * 60 * 1000)) {
      return null
    }

    const user = account(normalized)
    const actual = await passwordHash(
      password,
      user ? Buffer.from(user.salt, "hex") : Buffer.alloc(16, 0x45),
    )

    const current = account(normalized)

    if (
      !user ||
      !current ||
      current.disabled ||
      !current.verified_at ||
      current.id !== user.id ||
      current.salt !== user.salt ||
      current.hash !== user.hash
    ) {
      return null
    }

    const a = Buffer.from(actual, "hex"),
      b = Buffer.from(user.hash, "hex")

    return a.length === b.length && timingSafeEqual(a, b)
      ? { id: user.id, email: user.email, verified: true }
      : null
  })
}

export function resetPassword(
  email: string,
  code: string,
  password: string,
): Promise<boolean> {
  return passwordWorkAdmission.run(async () => {
    validateNewPassword(password)
    const verified = verifyCode(email, "reset", code)

    if (!verified) {
      return false
    }

    const salt = randomBytes(16)
    const hash = await passwordHash(password, salt)
    const db = getAccountDb()
    db.exec("BEGIN IMMEDIATE")

    try {
      const user = consumeVerifiedCode(verified)

      if (!user) {
        db.exec("COMMIT")

        return false
      }

      // Mailbox proof allows the legitimate owner to recover an unverified
      // registration without knowing a password chosen by an email squatter.
      db.prepare(
        "UPDATE accounts SET salt=?,hash=?,verified_at=COALESCE(verified_at,?) WHERE id=?",
      ).run(salt.toString("hex"), hash, Date.now(), user.id)
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id)
      db.prepare(
        `DELETE FROM managed_client_sessions WHERE client_id IN
        (SELECT id FROM managed_clients WHERE owner_id=?)`,
      ).run(user.id)
      db.prepare("DELETE FROM codes WHERE user_id=?").run(user.id)
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }

    // Client credentials, assignments and games survive; only sessions retire.
    notifyManagedClientAccessChanged()

    return true
  })
}

export function createAccountSession(id: string, expiresAt: number): string {
  const sid = randomUUID()
  getAccountDb()
    .prepare("INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)")
    .run(sid, id, expiresAt * 1000)

  return sid
}

export function isAccountSessionValid(userId: string, sid?: string): boolean {
  if (!sid) {
    return false
  }

  const row = getAccountDb()
    .prepare(
      `SELECT 1 AS present FROM sessions s JOIN accounts a ON a.id=s.user_id
    WHERE s.id=? AND s.user_id=? AND s.expires_at>? AND a.disabled=0 AND a.verified_at IS NOT NULL`,
    )
    .get(sid, userId, Date.now())

  return Boolean(row)
}

// A consented external connection survives ordinary browser-session expiry.
// The retained session remains its revocation anchor: logout/password reset
// deletes it, and disabled or unverified accounts cannot use the connection.
// This never authorizes a native browser session or extends its JWT lifetime.
export function isAccountConnectionValid(userId: string, sid: string): boolean {
  const row = getAccountDb()
    .prepare(
      `SELECT 1 AS present FROM sessions s JOIN accounts a ON a.id=s.user_id
    WHERE s.id=? AND s.user_id=? AND a.disabled=0 AND a.verified_at IS NOT NULL`,
    )
    .get(sid, userId)

  return Boolean(row)
}

export function revokeAccountSession(sid: string): void {
  getAccountDb().prepare("DELETE FROM sessions WHERE id=?").run(sid)
}

/** Confirmation requires the password chosen by this registrant, not just an email code. */
export function verifyRegistrationPassword(
  email: string,
  password: string,
): Promise<boolean> {
  return passwordWorkAdmission.run(async () => {
    const user = account(email)

    if (
      !user ||
      user.disabled ||
      typeof password !== "string" ||
      password.length > 128 ||
      Buffer.byteLength(password) > 256
    ) {
      return false
    }

    const hash = await passwordHash(password, Buffer.from(user.salt, "hex"))
    const current = account(email)

    if (
      !current ||
      current.disabled ||
      current.id !== user.id ||
      current.salt !== user.salt ||
      current.hash !== user.hash
    ) {
      return false
    }

    const actual = Buffer.from(hash, "hex")
    const expected = Buffer.from(user.hash, "hex")

    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    )
  })
}
