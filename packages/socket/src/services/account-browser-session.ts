import { createHash, randomBytes } from "node:crypto"
import { getAccountDb } from "./account-db"

export const ACCOUNT_BROWSER_TTL = 30 * 24 * 60 * 60

interface BrowserSessionRow {
  session_id: string
  user_id: string
  expires_at: number
}

interface BrowserOwner {
  sub: string
  sid?: string
}

const digest = (credential: string) =>
  createHash("sha256").update(credential).digest("hex")

const validCredential = (credential: string) =>
  /^[A-Za-z0-9_-]{43}$/u.test(credential)

function lookup(credential: string): BrowserSessionRow | undefined {
  if (!validCredential(credential)) {
    return undefined
  }

  return getAccountDb()
    .prepare(
      `SELECT b.session_id, s.user_id, b.expires_at
       FROM account_browser_sessions b
       JOIN sessions s ON s.id=b.session_id
       JOIN accounts a ON a.id=s.user_id
       WHERE b.digest=? AND b.expires_at>? AND a.disabled=0
         AND a.verified_at IS NOT NULL`,
    )
    .get(digest(credential), Date.now()) as BrowserSessionRow | undefined
}

// A separate, high-entropy credential is issued only after real account login.
// The database stores its digest, never the browser's credential.
export function createAccountBrowserSession(owner: BrowserOwner): string {
  if (!owner.sid) {
    throw new Error("Account session required")
  }

  const db = getAccountDb()
  const now = Date.now()
  const credential = randomBytes(32).toString("base64url")
  db.exec("BEGIN IMMEDIATE")

  try {
    if (
      !db
        .prepare(
          `SELECT 1 FROM sessions s JOIN accounts a ON a.id=s.user_id
       WHERE s.id=? AND s.user_id=? AND s.expires_at>?
         AND a.disabled=0 AND a.verified_at IS NOT NULL`,
        )
        .get(owner.sid, owner.sub, now)
    ) {
      throw new Error("Account session inactive")
    }

    db.prepare(
      "DELETE FROM account_browser_sessions WHERE expires_at<=? OR session_id=?",
    ).run(now, owner.sid)
    db.prepare(
      "INSERT INTO account_browser_sessions(digest,session_id,expires_at) VALUES(?,?,?)",
    ).run(digest(credential), owner.sid, now + ACCOUNT_BROWSER_TTL * 1000)
    db.exec("COMMIT")

    return credential
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}

// Renew access on the same revocable account anchor, with a fixed browser
// expiry. A former bearer JWT is not sufficient to call this function.
export function renewAccountBrowserSession(
  credential: string,
  accessTtlSeconds: number,
  expected?: BrowserOwner,
): { sub: string; sid: string; expiresAt: number } | null {
  const db = getAccountDb()
  db.exec("BEGIN IMMEDIATE")

  try {
    const row = lookup(credential)

    if (
      !row ||
      (expected &&
        (expected.sub !== row.user_id || expected.sid !== row.session_id))
    ) {
      db.exec("COMMIT")

      return null
    }

    const expiresAt = Math.min(
      Math.floor(Date.now() / 1000) + accessTtlSeconds,
      Math.floor(row.expires_at / 1000),
    )

    if (expiresAt <= Math.floor(Date.now() / 1000)) {
      db.exec("COMMIT")

      return null
    }

    db.prepare(
      "UPDATE sessions SET expires_at=MAX(expires_at,?) WHERE id=? AND user_id=?",
    ).run(expiresAt * 1000, row.session_id, row.user_id)
    db.exec("COMMIT")

    return { sub: row.user_id, sid: row.session_id, expiresAt }
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}

// Superseding a browser cookie doesn't implicitly revoke unrelated
// external OAuth connections anchored to the earlier access session.
export function forgetAccountBrowserCredential(credential: string): void {
  if (!validCredential(credential)) {
    return
  }

  getAccountDb()
    .prepare("DELETE FROM account_browser_sessions WHERE digest=?")
    .run(digest(credential))
}

export function revokeAccountBrowserSession(
  credential: string,
): BrowserOwner | null {
  const db = getAccountDb()
  db.exec("BEGIN IMMEDIATE")

  try {
    const row = lookup(credential)

    if (row) {
      // Foreign-key cascade invalidates the refresh credential too.
      db.prepare("DELETE FROM sessions WHERE id=? AND user_id=?").run(
        row.session_id,
        row.user_id,
      )
    }

    db.exec("COMMIT")

    return row ? { sub: row.user_id, sid: row.session_id } : null
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
