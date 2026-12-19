import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  createHash,
} from "node:crypto"
import { safeId } from "./protocol.mjs"

export const CHANNEL_STORE_SCHEMA_VERSION = 3

export class ChannelStore {
  constructor(policy, secret, clock = Date.now) {
    if (typeof secret !== "string" || secret.length < 32) {
      throw Error("Channel encryption secret required")
    }

    this.policy = policy
    this.db = policy.db
    this.clock = clock
    this.key = createHash("sha256")
      .update(`tadazz-channel-v1\0${secret}`)
      .digest()
    this.policy.tx(() => {
      this.db.exec(
        "CREATE TABLE IF NOT EXISTS tas_nonces(id TEXT PRIMARY KEY, at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS tas_bindings(actor TEXT PRIMARY KEY,channel TEXT NOT NULL,account TEXT NOT NULL,game TEXT NOT NULL,expires INTEGER NOT NULL,session TEXT,human INTEGER NOT NULL DEFAULT 0,lang TEXT NOT NULL DEFAULT 'en',tier TEXT NOT NULL DEFAULT 'verified_web'); CREATE TABLE IF NOT EXISTS tas_inbox(id TEXT PRIMARY KEY,actor TEXT NOT NULL,channel TEXT NOT NULL,payload BLOB NOT NULL,created INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'pending',lease_until INTEGER,lease TEXT); CREATE INDEX IF NOT EXISTS tas_inbox_due ON tas_inbox(state,created); CREATE TABLE IF NOT EXISTS tas_contacts(actor TEXT PRIMARY KEY,channel TEXT NOT NULL,encrypted BLOB NOT NULL,updated INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS tas_intake(id TEXT PRIMARY KEY,actor TEXT NOT NULL,channel TEXT NOT NULL,reason TEXT NOT NULL,account TEXT,game TEXT,created INTEGER NOT NULL,ack INTEGER); CREATE INDEX IF NOT EXISTS tas_intake_actor ON tas_intake(actor,created);",
      )
      const cols = new Set(
        this.db
          .prepare("PRAGMA table_info(tas_bindings)")
          .all()
          .map((c) => c.name),
      )

      if (!cols.has("lang")) {
        this.db.exec(
          "ALTER TABLE tas_bindings ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'",
        )
      }

      if (!cols.has("tier")) {
        this.db.exec(
          "ALTER TABLE tas_bindings ADD COLUMN tier TEXT NOT NULL DEFAULT 'verified_web'",
        )
      }

      const version = this.db.prepare("PRAGMA user_version").get().user_version

      if (version < CHANNEL_STORE_SCHEMA_VERSION) {
        this.db.exec(`PRAGMA user_version = ${CHANNEL_STORE_SCHEMA_VERSION}`)
      }
    })
  }
  actor(channel, actor) {
    return createHmac("sha256", this.key)
      .update(`${channel}\0${actor}`)
      .digest("hex")
  }
  encrypt(v) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", this.key, iv)
    const b = Buffer.concat([c.update(JSON.stringify(v), "utf8"), c.final()])

    return Buffer.concat([iv, c.getAuthTag(), b])
  }
  decrypt(v) {
    const b = Buffer.from(v),
      c = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12))
    c.setAuthTag(b.subarray(12, 28))

    return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]))
  }
  nonce(id, now) {
    return this.policy.tx(() => {
      this.db.prepare("DELETE FROM tas_nonces WHERE at<?").run(now - 60000)

      if (
        this.db.prepare("SELECT count(*) AS n FROM tas_nonces").get().n >= 10000
      ) {
        return false
      }

      return (
        this.db
          .prepare("INSERT OR IGNORE INTO tas_nonces VALUES(?,?)")
          .run(id, now).changes === 1
      )
    })
  }
  bind(channelOrOpts, actorArg, optsArg = {}) {
    let channel = undefined
    let actor = undefined
    let p = undefined
    let expires = undefined
    let rawTier = undefined

    if (channelOrOpts && typeof channelOrOpts === "object") {
      ;({ channel, actor } = channelOrOpts)
      p = channelOrOpts.principal ?? channelOrOpts.p
      expires = channelOrOpts.expiresAt ?? channelOrOpts.expires
      rawTier = channelOrOpts.tier ?? "verified_web"
    } else {
      channel = channelOrOpts
      actor = actorArg
      p = optsArg?.principal ?? optsArg?.p
      expires = optsArg?.expiresAt ?? optsArg?.expires
      rawTier = optsArg?.tier ?? "verified_web"
    }

    let tier = null

    if (rawTier === "caller_id_general") {
      tier = "caller_id_general"
    } else if (rawTier === "verified_web") {
      tier = "verified_web"
    }

    const now = this.clock()

    if (
      typeof channel !== "string" ||
      !channel ||
      typeof actor !== "string" ||
      !actor ||
      !tier ||
      !p?.verified ||
      !safeId(p.accountId) ||
      !safeId(p.gameId) ||
      !Number.isSafeInteger(expires) ||
      expires <= now
    ) {
      return false
    }

    const a = this.actor(channel, actor)

    return this.policy.tx(() => {
      const old = this.db
        .prepare("SELECT * FROM tas_bindings WHERE actor=?")
        .get(a)
      let nextSession = null

      if (old && old.expires > now) {
        const oldTier =
          old.tier === "caller_id_general"
            ? "caller_id_general"
            : "verified_web"
        const isUpgrade =
          oldTier === "caller_id_general" && tier === "verified_web"

        if (
          old.human ||
          old.account !== p.accountId ||
          (oldTier === "verified_web" && tier === "caller_id_general")
        ) {
          return false
        }

        if (isUpgrade) {
          if (old.game === p.gameId) {
            nextSession = old.session ?? null
          } else if (old.session) {
            this.policy.end({
              principal: {
                verified: true,
                accountId: old.account,
                gameId: old.game,
              },
              sessionId: old.session,
            })
            nextSession = null
          }
        } else if (old.game !== p.gameId || old.session) {
          return false
        }
      }

      this.db
        .prepare(
          "INSERT INTO tas_bindings(actor,channel,account,game,expires,tier) VALUES(?,?,?,?,?,?) ON CONFLICT(actor) DO UPDATE SET channel=excluded.channel,account=excluded.account,game=excluded.game,expires=excluded.expires,session=?,human=0,tier=excluded.tier",
        )
        .run(a, channel, p.accountId, p.gameId, expires, tier, nextSession)

      return true
    })
  }
  binding(channel, actor) {
    const r = this.db
      .prepare(
        "SELECT * FROM tas_bindings WHERE actor=? AND channel=? AND expires>?",
      )
      .get(this.actor(channel, actor), channel, this.clock())

    return r
      ? {
          principal: { verified: true, accountId: r.account, gameId: r.game },
          sessionId: r.session,
          human: Boolean(r.human),
          expires: r.expires,
          lang: r.lang === "he" ? "he" : "en",
          tier:
            r.tier === "caller_id_general"
              ? "caller_id_general"
              : "verified_web",
        }
      : null
  }
  setLang(channel, actor, lang) {
    if (lang !== "he" && lang !== "en") {
      return false
    }

    return this.policy.tx(
      () =>
        this.db
          .prepare("UPDATE tas_bindings SET lang=? WHERE actor=? AND channel=?")
          .run(lang, this.actor(channel, actor), channel).changes === 1,
    )
  }
  saveContact(channel, actor) {
    if (!["web", "whatsapp"].includes(channel) || !safeId(actor)) {
      return false
    }

    const a = this.actor(channel, actor),
      now = this.clock()

    return this.policy.tx(() => {
      this.db
        .prepare(
          "INSERT INTO tas_contacts VALUES(?,?,?,?) ON CONFLICT(actor) DO UPDATE SET encrypted=excluded.encrypted,updated=excluded.updated",
        )
        .run(a, channel, this.encrypt({ actor }), now)

      return true
    })
  }
  setSession(channel, actor, id) {
    return this.policy.tx(
      () =>
        this.db
          .prepare(
            "UPDATE tas_bindings SET session=? WHERE actor=? AND human=0 AND expires>?",
          )
          .run(id, this.actor(channel, actor), this.clock()).changes === 1,
    )
  }
  takeover(channel, actor) {
    const b = this.binding(channel, actor)

    if (b?.sessionId) {
      this.policy.end({ principal: b.principal, sessionId: b.sessionId })
    }

    this.policy.tx(() =>
      this.db
        .prepare(
          "UPDATE tas_bindings SET human=1,session=CASE WHEN channel='voice' THEN session ELSE NULL END WHERE actor=?",
        )
        .run(this.actor(channel, actor)),
    )
  }
  enqueue(e) {
    const isUnsupported = e?.kind === "unsupported"

    if (
      !["web", "whatsapp"].includes(e?.channel) ||
      !safeId(e.actor) ||
      !safeId(e.eventId) ||
      (!isUnsupported && (typeof e.text !== "string" || e.text.length > 2000))
    ) {
      return false
    }

    const a = this.actor(e.channel, e.actor),
      now = this.clock(),
      id = this.actor(e.channel, e.eventId)

    return this.policy.tx(() => {
      if (this.db.prepare("SELECT 1 FROM tas_inbox WHERE id=?").get(id)) {
        return true
      }

      if (
        this.db
          .prepare(
            "SELECT count(*) AS n FROM tas_inbox WHERE state IN ('pending','processing')",
          )
          .get().n >= 500 ||
        this.db
          .prepare(
            "SELECT count(*) AS n FROM tas_inbox WHERE actor=? AND created>?",
          )
          .get(a, now - 60000).n >= 10
      ) {
        return false
      }

      this.db
        .prepare(
          "INSERT INTO tas_inbox(id,actor,channel,payload,created) VALUES(?,?,?,?,?)",
        )
        .run(id, a, e.channel, this.encrypt(e), now)
      this.db
        .prepare(
          "INSERT INTO tas_contacts VALUES(?,?,?,?) ON CONFLICT(actor) DO UPDATE SET encrypted=excluded.encrypted,updated=excluded.updated",
        )
        .run(a, e.channel, this.encrypt({ actor: e.actor }), now)

      return true
    })
  }
  claim() {
    const now = this.clock()

    return this.policy.tx(() => {
      // Never replay an uncertain provider send or charge. Record as uncertain
      // and route to operator; input is erased, metadata retained for dedup.
      const dead = this.db
        .prepare(
          "SELECT id,actor,channel FROM tas_inbox WHERE state='processing' AND lease_until<=?",
        )
        .all(now)
      for (const r of dead) {
        this.db
          .prepare(
            "UPDATE tas_inbox SET state='uncertain',payload=x'',lease=NULL WHERE id=?",
          )
          .run(r.id)
        this.addIntake(r.actor, {
          channel: r.channel,
          reason: "uncertain_delivery",
          now,
        })
      }
      const stale = this.db
        .prepare(
          "SELECT id,actor,channel FROM tas_inbox WHERE state='pending' AND created<?",
        )
        .all(now - 120000)
      for (const r of stale) {
        this.db
          .prepare(
            "UPDATE tas_inbox SET state='expired',payload=x'' WHERE id=?",
          )
          .run(r.id)
        this.addIntake(r.actor, {
          channel: r.channel,
          reason: "stale_message",
          now,
        })
      }
      const r = this.db
        .prepare(
          "SELECT * FROM tas_inbox i WHERE state='pending' AND NOT EXISTS(SELECT 1 FROM tas_inbox j WHERE j.actor=i.actor AND j.state='processing') ORDER BY created,id LIMIT 1",
        )
        .get()

      if (!r) {
        return null
      }

      const lease = randomUUID()
      this.db
        .prepare(
          "UPDATE tas_inbox SET state='processing',lease=?,lease_until=? WHERE id=?",
        )
        .run(lease, now + 60000, r.id)

      return { id: r.id, lease, event: this.decrypt(r.payload) }
    })
  }
  finish(job, state) {
    if (!["done", "uncertain", "failed", "human"].includes(state)) {
      throw Error("Bad result")
    }

    return this.policy.tx(() => {
      const r = this.db
        .prepare(
          "SELECT actor,channel FROM tas_inbox WHERE id=? AND state='processing' AND lease=?",
        )
        .get(job.id, job.lease)

      if (!r) {
        return false
      }

      this.db
        .prepare(
          "UPDATE tas_inbox SET state=?,payload=x'',lease=NULL WHERE id=?",
        )
        .run(state, job.id)

      if (state === "uncertain" || state === "failed") {
        this.addIntake(r.actor, {
          channel: r.channel,
          reason: state,
          now: this.clock(),
        })
      }

      return true
    })
  }
  addIntake(a, { channel, reason, now, anonymous = false } = {}) {
    if (
      this.db
        .prepare(
          "SELECT 1 FROM tas_intake WHERE actor=? AND reason=? AND created>?",
        )
        .get(a, reason, now - 900000)
    ) {
      return
    }

    if (
      this.db
        .prepare("SELECT count(*) AS n FROM tas_intake WHERE created>?")
        .get(now - 3600000).n >= 200
    ) {
      return
    }

    const b = anonymous
      ? null
      : this.db
          .prepare(
            "SELECT account,game FROM tas_bindings WHERE actor=? AND expires>?",
          )
          .get(a, now)
    this.db
      .prepare(
        "INSERT INTO tas_intake(id,actor,channel,reason,account,game,created) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        a,
        channel,
        reason,
        b?.account ?? null,
        b?.game ?? null,
        now,
      )
  }
  intake(channel, actor, reason, { anonymous = false } = {}) {
    return this.policy.tx(() =>
      this.addIntake(this.actor(channel, actor), {
        channel,
        reason,
        now: this.clock(),
        anonymous,
      }),
    )
  }
  maintain({ operationalDays = 30, auditDays = 90, identity = null } = {}) {
    const now = this.clock()
    const opMs = Math.max(1, operationalDays) * 86400000
    const inboxMs = Math.min(7, Math.max(1, operationalDays)) * 86400000
    const channelStats = this.policy.tx(() => {
      const inbox = this.db
        .prepare(
          "DELETE FROM tas_inbox WHERE created<? AND state NOT IN ('pending','processing')",
        )
        .run(now - inboxMs).changes
      const bindings = this.db
        .prepare(
          "DELETE FROM tas_bindings WHERE expires<? AND NOT (channel='voice' AND session IN (SELECT id FROM sessions WHERE state IN ('open','closing')))",
        )
        .run(now).changes
      const intake = this.db
        .prepare("DELETE FROM tas_intake WHERE created<?")
        .run(now - opMs).changes
      const contacts = this.db
        .prepare("DELETE FROM tas_contacts WHERE updated<?")
        .run(now - opMs).changes
      const nonces = this.db
        .prepare("DELETE FROM tas_nonces WHERE at<?")
        .run(now - 60000).changes

      return { inbox, bindings, intake, contacts, nonces }
    })
    const policyStats = this.policy.maintain({ operationalDays, auditDays })
    const identityStats = identity
      ? identity.maintain({ operationalDays })
      : null

    return {
      ...channelStats,
      ...policyStats,
      ...(identityStats ? { identity: identityStats } : {}),
    }
  }
  customerIntake(account, game, reason) {
    const now = this.clock(),
      actor = this.actor("web", `${account}:${game}`)

    return this.policy.tx(() => {
      if (
        this.db
          .prepare(
            "SELECT 1 FROM tas_intake WHERE actor=? AND reason=? AND created>?",
          )
          .get(actor, reason, now - 900000)
      ) {
        return true
      }

      if (
        this.db
          .prepare("SELECT count(*) AS n FROM tas_intake WHERE created>?")
          .get(now - 3600000).n >= 200
      ) {
        return false
      }

      this.db
        .prepare(
          "INSERT INTO tas_intake(id,actor,channel,reason,account,game,created) VALUES(?,?,?,?,?,?,?)",
        )
        .run(randomUUID(), actor, "web", reason, account, game, now)

      return true
    })
  }
  operatorContact(intakeId) {
    const r = this.db
      .prepare(
        "SELECT c.channel,c.encrypted FROM tas_intake i JOIN tas_contacts c ON c.actor=i.actor WHERE i.id=?",
      )
      .get(intakeId)

    return r ? { channel: r.channel, ...this.decrypt(r.encrypted) } : null
  }
  acknowledgeIntake(id) {
    return this.policy.tx(
      () =>
        this.db
          .prepare("UPDATE tas_intake SET ack=? WHERE id=? AND ack IS NULL")
          .run(this.clock(), id).changes === 1,
    )
  }
  operatorTakeover(id) {
    const c = this.operatorContact(id)

    if (!c) {
      return false
    }

    this.takeover(c.channel, c.actor)

    return true
  }
  exportAccount(accountId, identity = null) {
    if (!safeId(accountId)) {
      return null
    }

    const policyExport = this.policy.exportAccount(accountId)
    const intake = this.db
      .prepare(
        "SELECT id,channel,reason,game,created,ack FROM tas_intake WHERE account=? ORDER BY created DESC",
      )
      .all(accountId)
    const bindings = this.db
      .prepare(
        "SELECT channel,game,expires,human,lang,tier FROM tas_bindings WHERE account=?",
      )
      .all(accountId)

    return {
      accountId,
      exportedAt: this.clock(),
      ...policyExport,
      intake,
      bindings,
      identity: identity ? identity.exportAccount(accountId) : null,
    }
  }
  deleteAccount(accountId, identity = null) {
    if (!safeId(accountId)) {
      return null
    }

    const channelResult = this.policy.tx(() => {
      const actors = new Set([
        ...this.db
          .prepare("SELECT actor FROM tas_bindings WHERE account=?")
          .all(accountId)
          .map((r) => r.actor),
        ...this.db
          .prepare("SELECT actor FROM tas_intake WHERE account=?")
          .all(accountId)
          .map((r) => r.actor),
      ])
      let contacts = 0
      let inbox = 0

      for (const a of actors) {
        contacts += this.db
          .prepare("DELETE FROM tas_contacts WHERE actor=?")
          .run(a).changes
        inbox += this.db
          .prepare("DELETE FROM tas_inbox WHERE actor=?")
          .run(a).changes
      }

      const intake = this.db
        .prepare("DELETE FROM tas_intake WHERE account=?")
        .run(accountId).changes
      const bindings = this.db
        .prepare("DELETE FROM tas_bindings WHERE account=?")
        .run(accountId).changes
      const policyResult = this.policy.deleteAccount(accountId)

      return { ...policyResult, intake, bindings, contacts, inbox }
    })
    const identityResult = identity ? identity.deleteAccount(accountId) : null

    return {
      ...channelResult,
      ...(identityResult ?? { codes: 0, issuance: 0 }),
    }
  }
  overview() {
    const intake = this.db
      .prepare(
        "SELECT id,channel,reason,account,game,created,ack FROM tas_intake ORDER BY created DESC LIMIT 100",
      )
      .all()
    const rawIncidents = this.db
      .prepare(
        "SELECT i.id,i.severity,i.code,i.evidence,i.created,i.account,i.game,i.reminder_count,a.acknowledged,a.owner AS acknowledged_by FROM incidents i LEFT JOIN operator_ack a ON a.incident=i.id ORDER BY i.created DESC LIMIT 100",
      )
      .all()
    const deliveriesByIncident = new Map()

    if (rawIncidents.length > 0) {
      const placeholders = rawIncidents.map(() => "?").join(",")
      const outboxRows = this.db
        .prepare(
          `SELECT incident,recipient,channel,state,attempts,sent_at,delivery_at,error_code FROM alert_outbox WHERE incident IN (${placeholders}) ORDER BY recipient,channel`,
        )
        .all(...rawIncidents.map((r) => r.id))

      for (const o of outboxRows) {
        const list = deliveriesByIncident.get(o.incident) ?? []
        list.push({
          recipient: o.recipient,
          channel: o.channel,
          state: o.state,
          attempts: o.attempts ?? 0,
          sentAt: o.sent_at ?? null,
          deliveryAt: o.delivery_at ?? null,
          errorCode: o.error_code ?? null,
        })
        deliveriesByIncident.set(o.incident, list)
      }
    }

    const incidents = rawIncidents.map((i) => ({
      id: i.id,
      severity: i.severity,
      code: i.code,
      evidence: i.evidence,
      created: i.created,
      account: i.account,
      game: i.game,
      reminderCount: i.reminder_count ?? 0,
      acknowledged: i.acknowledged ?? null,
      acknowledgedBy: i.acknowledged_by ?? null,
      deliveries: deliveriesByIncident.get(i.id) ?? [],
    }))

    const byReason = {}
    const byChannel = {}
    let unacknowledged = 0

    for (const item of intake) {
      if (!item.ack) {
        unacknowledged += 1
      }

      byReason[item.reason] = (byReason[item.reason] ?? 0) + 1
      byChannel[item.channel] = (byChannel[item.channel] ?? 0) + 1
    }

    return {
      intake,
      handoffSummary: {
        total: intake.length,
        unacknowledged,
        byReason,
        byChannel,
      },
      incidents,
      sessions: this.db
        .prepare(
          "SELECT channel,state,count(*) AS count FROM sessions WHERE state IN ('open','closing') GROUP BY channel,state",
        )
        .all(),
      delivery: this.db
        .prepare(
          "SELECT state,channel,count(*) AS count FROM alert_outbox GROUP BY state,channel",
        )
        .all(),
    }
  }
}
