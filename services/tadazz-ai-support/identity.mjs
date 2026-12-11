// Trusted-channel credential issuance/redemption; no public listener.
// Caller identity is established outside this class by an authenticated provider adapter.
import { DatabaseSync } from "node:sqlite"
import { randomBytes, randomInt, createHmac } from "node:crypto"
const ident = (x) =>
  typeof x === "string" && /^[A-Za-z0-9_.:+-]{1,128}$/.test(x)
const codeShape = {
  voice: /^\d{10}$/,
  whatsapp: /^[A-Za-z0-9_-]{43}$/,
  web: /^[A-Za-z0-9_-]{43}$/,
}

export const IDENTITY_SCHEMA_VERSION = 1

export class SupportIdentity {
  constructor(path, pepper, clock = Date.now) {
    if (!Buffer.isBuffer(pepper) || pepper.length < 32) {
      throw Error("Identity pepper required")
    }

    this.pepper = Buffer.from(pepper)
    this.clock = clock
    this.db = new DatabaseSync(path)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;")
    this.migrate()
  }
  migrate() {
    this.tx(() => {
      const version = this.db.prepare("PRAGMA user_version").get().user_version

      if (version < 1) {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS support_codes(
            digest TEXT PRIMARY KEY, account TEXT NOT NULL, game TEXT NOT NULL, channel TEXT NOT NULL,
            expires INTEGER NOT NULL, redeemed INTEGER
          );
          CREATE TABLE IF NOT EXISTS support_attempts(
            actor TEXT NOT NULL, window INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(actor,window)
          );
          CREATE TABLE IF NOT EXISTS support_issuance(
            account TEXT NOT NULL, window INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(account,window)
          );
          CREATE INDEX IF NOT EXISTS code_expiry ON support_codes(expires);
          CREATE INDEX IF NOT EXISTS code_account ON support_codes(account);
          PRAGMA user_version = ${IDENTITY_SCHEMA_VERSION};
        `)
      }
    })
  }
  hash(label, value) {
    return createHmac("sha256", this.pepper)
      .update(`${label}\0${value}`)
      .digest("hex")
  }
  tx(fn) {
    this.db.exec("BEGIN IMMEDIATE")

    try {
      const v = fn()
      this.db.exec("COMMIT")

      return v
    } catch (e) {
      this.db.exec("ROLLBACK")
      throw e
    }
  }
  close() {
    this.db.close()
    this.pepper.fill(0)
  }
  maintain({ operationalDays = 30 } = {}) {
    const now = this.clock()
    const opCutoff = now - Math.max(1, operationalDays) * 86400000
    const windowCutoff = Math.floor(opCutoff / 900000)

    return this.tx(() => {
      const codes = this.db
        .prepare(
          "DELETE FROM support_codes WHERE expires<? OR (redeemed IS NOT NULL AND redeemed<?)",
        )
        .run(opCutoff, opCutoff).changes
      const attempts = this.db
        .prepare("DELETE FROM support_attempts WHERE window<?")
        .run(windowCutoff).changes
      const issuance = this.db
        .prepare("DELETE FROM support_issuance WHERE window<?")
        .run(windowCutoff).changes

      return { codes, attempts, issuance }
    })
  }
  exportAccount(accountId) {
    if (!ident(accountId)) {
      return null
    }

    // Never export raw code digests.
    const codes = this.db
      .prepare(
        "SELECT game,channel,expires,redeemed FROM support_codes WHERE account=? ORDER BY expires DESC",
      )
      .all(accountId)
    const issuance = this.db
      .prepare(
        "SELECT window,count FROM support_issuance WHERE account=? ORDER BY window DESC",
      )
      .all(accountId)

    return { codes, issuance }
  }
  deleteAccount(accountId) {
    if (!ident(accountId)) {
      return null
    }

    return this.tx(() => {
      const codes = this.db
        .prepare("DELETE FROM support_codes WHERE account=?")
        .run(accountId).changes
      const issuance = this.db
        .prepare("DELETE FROM support_issuance WHERE account=?")
        .run(accountId).changes

      return { codes, issuance }
    })
  }
  // Only authenticated web account with independently verified game ownership and paid licence.
  issue({ principal, entitlement, channel }) {
    const now = this.clock()

    if (
      !Object.hasOwn(codeShape, channel) ||
      principal?.verified !== true ||
      !ident(principal.accountId) ||
      !ident(principal.gameId) ||
      entitlement?.verified !== true ||
      entitlement.active !== true ||
      entitlement.accountId !== principal.accountId ||
      entitlement.gameId !== principal.gameId ||
      !Number.isSafeInteger(entitlement.expiresAt) ||
      entitlement.expiresAt <= now ||
      !Number.isSafeInteger(entitlement.checkedAt) ||
      entitlement.checkedAt > now ||
      now - entitlement.checkedAt > 15000
    ) {
      return { ok: false }
    }

    return this.tx(() => {
      const w = Math.floor(now / 900000)
      const issued =
        this.db
          .prepare(
            "SELECT count FROM support_issuance WHERE account=? AND window=?",
          )
          .get(principal.accountId, w)?.count ?? 0

      if (issued >= 5) {
        return { ok: false }
      }

      this.db
        .prepare(
          "INSERT INTO support_issuance VALUES(?,?,1) ON CONFLICT(account,window) DO UPDATE SET count=count+1",
        )
        .run(principal.accountId, w)
      // One active credential per account/game/channel. Never store plaintext.
      this.db
        .prepare(
          "UPDATE support_codes SET redeemed=? WHERE account=? AND game=? AND channel=? AND redeemed IS NULL",
        )
        .run(now, principal.accountId, principal.gameId, channel)
      const expires = Math.min(
        entitlement.expiresAt,
        now + (channel === "voice" ? 24 * 3600000 : 10 * 60000),
      )
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code =
          channel === "voice"
            ? String(randomInt(0, 10000000000)).padStart(10, "0")
            : randomBytes(32).toString("base64url")
        const inserted = this.db
          .prepare("INSERT OR IGNORE INTO support_codes VALUES(?,?,?,?,?,NULL)")
          .run(
            this.hash(channel, code),
            principal.accountId,
            principal.gameId,
            channel,
            expires,
          )

        if (inserted.changes === 1) {
          return { ok: true, code, expires }
        }
      }
      throw Error("Credential generation failed")
    })
  }
  redeem({ channel, code, actor, providerAuthenticated }) {
    const now = this.clock()
    const refused = { ok: false, humanIntake: true }

    if (
      providerAuthenticated !== true ||
      !Object.hasOwn(codeShape, channel) ||
      !ident(actor)
    ) {
      return refused
    }

    return this.tx(() => {
      const w = Math.floor(now / 900000)
      const key = this.hash(`actor:${channel}`, actor)
      const get = (k) =>
        this.db
          .prepare(
            "SELECT count FROM support_attempts WHERE actor=? AND window=?",
          )
          .get(k, w)?.count ?? 0
      const global = `global:${channel}`

      if (get(key) >= 3 || get(global) >= 100) {
        return refused
      }

      const inc = (k) =>
        this.db
          .prepare(
            "INSERT INTO support_attempts VALUES(?,?,1) ON CONFLICT(actor,window) DO UPDATE SET count=count+1",
          )
          .run(k, w)
      // Count invalid formats too. Successful redemptions do not consume the failure budget.
      const fail = () => {
        inc(key)
        inc(global)

        return refused
      }

      if (typeof code !== "string" || !codeShape[channel].test(code)) {
        return fail()
      }

      const digest = this.hash(channel, code)
      const row = this.db
        .prepare(
          "SELECT account,game,expires FROM support_codes WHERE digest=? AND channel=? AND redeemed IS NULL AND expires>?",
        )
        .get(digest, channel, now)

      if (!row) {
        return fail()
      }

      const updated = this.db
        .prepare(
          "UPDATE support_codes SET redeemed=? WHERE digest=? AND redeemed IS NULL",
        )
        .run(now, digest)

      if (updated.changes !== 1) {
        return fail()
      }

      // Recheck current account ownership and paid licence before using this principal.
      return {
        ok: true,
        principal: { verified: true, accountId: row.account, gameId: row.game },
        bindingExpiresAt: row.expires,
      }
    })
  }
}
