/**
 * Isolated support admission/usage policy. NOT an HTTP authentication layer.
 * Inputs MUST come from trusted server adapters, never from caller/model JSON.
 * No game DB writes, provider calls, secrets, or general-purpose AI.
 * Usage reservations are intentionally conservative until provider settlement exists.
 */
import { DatabaseSync } from "node:sqlite"
import { randomUUID, createHash } from "node:crypto"
const channels = new Set(["voice", "web", "whatsapp"])
const allowedIntents = new Set(["support", "clarification"])

export const POLICY_SCHEMA_VERSION = 2

export const PILOT = Object.freeze({
  enabled: false,
  maxSessions: 4,
  voiceHardSeconds: 720,
  voiceSoftSeconds: 480,
  textHardSeconds: 720,
  idleSeconds: 45,
  voiceClosingGraceSeconds: 180,
  voiceDailySoftSeconds: 1200,
  voiceMonthlySoftSeconds: 3600,
  textDailySoftTurns: 40,
  textMonthlySoftTurns: 150,
  maxTextPerSession: 30,
  maxInputChars: 2000,
  maxOffTopic: 2,
  voiceReserveMicroUsdPerSecond: 1000,
  textReserveMicroUsdPerTurn: 10000,
  globalDailyMicroUsd: 5000000,
  globalMonthlyMicroUsd: 30000000,
  emergencyDailyReserveMicroUsd: 1000000,
  emergencyMonthlyReserveMicroUsd: 5000000,
})

function parsePositiveNumber(env, key, scale = 1) {
  const raw = env?.[key]

  if (raw === undefined || raw === "") {
    return undefined
  }

  const num = Number(raw)

  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid numeric policy environment variable: ${key}`)
  }

  const scaled = Math.round(num * scale)

  if (!Number.isSafeInteger(scaled) || scaled <= 0) {
    throw new Error(`Invalid scaled policy environment variable: ${key}`)
  }

  return scaled
}

export function policyConfigFromEnv(env = process.env) {
  const out = {}
  const mappings = [
    ["TAS_DAILY_BUDGET_USD", "globalDailyMicroUsd", 1_000_000],
    ["TAS_MONTHLY_BUDGET_USD", "globalMonthlyMicroUsd", 1_000_000],
    ["TAS_EMERGENCY_DAILY_USD", "emergencyDailyReserveMicroUsd", 1_000_000],
    ["TAS_EMERGENCY_MONTHLY_USD", "emergencyMonthlyReserveMicroUsd", 1_000_000],
    ["TAS_VOICE_DAILY_MIN", "voiceDailySoftSeconds", 60],
    ["TAS_VOICE_MONTHLY_MIN", "voiceMonthlySoftSeconds", 60],
    ["TAS_TEXT_DAILY_TURNS", "textDailySoftTurns", 1],
    ["TAS_TEXT_MONTHLY_TURNS", "textMonthlySoftTurns", 1],
    ["TAS_VOICE_CLOSING_GRACE_SECONDS", "voiceClosingGraceSeconds", 1],
  ]

  for (const [envKey, configKey, scale] of mappings) {
    const val = parsePositiveNumber(env, envKey, scale)

    if (val !== undefined) {
      out[configKey] = val
    }
  }

  return out
}

function id(v) {
  return typeof v === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(v)
}
function scopes(p, e, now) {
  return (
    p?.verified === true &&
    id(p.accountId) &&
    id(p.gameId) &&
    e?.verified === true &&
    e.active === true &&
    e.accountId === p.accountId &&
    e.gameId === p.gameId &&
    Number.isSafeInteger(e.checkedAt) &&
    e.checkedAt <= now &&
    now - e.checkedAt <= 15000 &&
    Number.isSafeInteger(e.expiresAt) &&
    e.expiresAt > now
  )
}
const result = (code, extra = {}) => ({
  ok: code === "allowed",
  code,
  ...extra,
})
const day = (n) => new Date(n).toISOString().slice(0, 10)
const month = (n) => day(n).slice(0, 7)

function tableExists(db, name) {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(name),
  )
}

function columnSet(db, table) {
  return new Set(
    db
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((c) => c.name),
  )
}

export class SupportPolicy {
  constructor(path, config = {}, clock = Date.now) {
    this.config = { ...PILOT, ...config }
    for (const [key, val] of Object.entries(this.config)) {
      if (
        !(key in PILOT) ||
        (key === "enabled"
          ? typeof val !== "boolean"
          : !Number.isSafeInteger(val) || val <= 0)
      ) {
        throw new Error(`Invalid policy configuration: ${key}`)
      }
    }
    const c = this.config

    if (
      c.voiceSoftSeconds > c.voiceHardSeconds ||
      c.emergencyDailyReserveMicroUsd >= c.globalDailyMicroUsd ||
      c.emergencyMonthlyReserveMicroUsd >= c.globalMonthlyMicroUsd ||
      c.idleSeconds > c.voiceHardSeconds
    ) {
      throw new Error("Invalid policy limits")
    }

    this.clock = clock
    this._txDepth = 0
    this.db = new DatabaseSync(path)
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;",
    )
    this.migrate()
  }
  migrate() {
    this.tx(() => {
      const version = this.db.prepare("PRAGMA user_version").get().user_version

      if (version < 1) {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS sessions(
            id TEXT PRIMARY KEY, account TEXT NOT NULL, game TEXT NOT NULL, channel TEXT NOT NULL,
            opened INTEGER NOT NULL, deadline INTEGER NOT NULL, last_seen INTEGER NOT NULL,
            state TEXT NOT NULL, strikes INTEGER NOT NULL DEFAULT 0, turns INTEGER NOT NULL DEFAULT 0,
            closing_at INTEGER
          );
          CREATE UNIQUE INDEX IF NOT EXISTS one_session ON sessions(account) WHERE state IN ('open','closing');
          CREATE TABLE IF NOT EXISTS usage_reservations(
            id TEXT PRIMARY KEY, account TEXT NOT NULL, day TEXT NOT NULL, month TEXT NOT NULL,
            voice_seconds INTEGER NOT NULL, text_turns INTEGER NOT NULL, micro_usd INTEGER NOT NULL,
            session_id TEXT, reserved_at INTEGER NOT NULL, settled INTEGER NOT NULL DEFAULT 0
          );
          CREATE INDEX IF NOT EXISTS usage_day ON usage_reservations(day,account);
          CREATE INDEX IF NOT EXISTS usage_month ON usage_reservations(month,account);
          CREATE INDEX IF NOT EXISTS usage_time ON usage_reservations(reserved_at,account);
          CREATE TABLE IF NOT EXISTS seen_turns(session TEXT NOT NULL, event TEXT NOT NULL, PRIMARY KEY(session,event));
          CREATE TABLE IF NOT EXISTS incidents(
            id TEXT PRIMARY KEY, fingerprint TEXT UNIQUE NOT NULL, account TEXT NOT NULL, game TEXT NOT NULL,
            severity TEXT NOT NULL, code TEXT NOT NULL, evidence TEXT NOT NULL, created INTEGER NOT NULL,
            reminder_count INTEGER NOT NULL DEFAULT 0, last_reminder_at INTEGER
          );
          CREATE TABLE IF NOT EXISTS alert_outbox(
            incident TEXT NOT NULL REFERENCES incidents(id), recipient TEXT NOT NULL, channel TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY(incident,recipient,channel)
          );
        `)
      }

      if (version < 2) {
        const sessionCols = columnSet(this.db, "sessions")

        if (!sessionCols.has("closing_at")) {
          this.db.exec("ALTER TABLE sessions ADD COLUMN closing_at INTEGER")
        }

        const incidentCols = columnSet(this.db, "incidents")

        if (!incidentCols.has("reminder_count")) {
          this.db.exec(
            "ALTER TABLE incidents ADD COLUMN reminder_count INTEGER NOT NULL DEFAULT 0",
          )
        }

        if (!incidentCols.has("last_reminder_at")) {
          this.db.exec(
            "ALTER TABLE incidents ADD COLUMN last_reminder_at INTEGER",
          )
        }

        const outboxCols = columnSet(this.db, "alert_outbox")
        for (const [name, def] of Object.entries({
          attempts: "INTEGER NOT NULL DEFAULT 0",
          next_at: "INTEGER NOT NULL DEFAULT 0",
          lease_until: "INTEGER",
          lease_token: "TEXT",
          receipt: "TEXT",
          sent_at: "INTEGER",
          delivery_at: "INTEGER",
          error_code: "TEXT",
        })) {
          if (!outboxCols.has(name)) {
            this.db.exec(`ALTER TABLE alert_outbox ADD COLUMN ${name} ${def}`)
          }
        }
        this.db.exec(`
          CREATE INDEX IF NOT EXISTS alert_due ON alert_outbox(state,next_at);
          CREATE TABLE IF NOT EXISTS operator_ack(incident TEXT PRIMARY KEY REFERENCES incidents(id),owner TEXT NOT NULL,acknowledged INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS alert_pending_receipts(channel TEXT NOT NULL,receipt TEXT NOT NULL,delivered INTEGER NOT NULL,received_at INTEGER NOT NULL,PRIMARY KEY(channel,receipt));
        `)
        this.db.exec(`PRAGMA user_version = ${POLICY_SCHEMA_VERSION}`)
      }
    })
  }
  tx(fn) {
    if (this._txDepth > 0) {
      return fn()
    }

    this.db.exec("BEGIN IMMEDIATE")
    this._txDepth += 1

    try {
      const r = fn()
      this.db.exec("COMMIT")

      return r
    } catch (e) {
      this.db.exec("ROLLBACK")
      throw e
    } finally {
      this._txDepth -= 1
    }
  }
  close() {
    this.db.close()
  }
  reapZombieVoiceSlots(now = this.clock()) {
    return this.tx(() => {
      const cutoff = now - this.config.voiceClosingGraceSeconds * 1000
      const zombies = this.db
        .prepare(
          "SELECT id FROM sessions WHERE channel='voice' AND state='closing' AND COALESCE(closing_at, deadline)<=?",
        )
        .all(cutoff)

      for (const z of zombies) {
        this.db
          .prepare(
            "UPDATE sessions SET state='reaped' WHERE id=? AND state='closing'",
          )
          .run(z.id)
        this.db
          .prepare(
            "UPDATE usage_reservations SET settled=1 WHERE session_id=? AND settled=0",
          )
          .run(z.id)
      }

      return zombies.map((z) => z.id)
    })
  }
  // A provider watchdog MUST disconnect audio by deadline; admission is not a hangup implementation.
  expire(now) {
    this.db
      .prepare(
        "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'expired' END, closing_at=CASE WHEN channel='voice' THEN COALESCE(closing_at, ?) ELSE closing_at END WHERE state='open' AND (deadline<=? OR last_seen<=?)",
      )
      .run(now, now, now - this.config.idleSeconds * 1000)
    this.reapZombieVoiceSlots(now)
  }
  usage(period, value, account = null) {
    const clause = period === "day" ? "day" : "month"
    const sql = `SELECT COALESCE(SUM(voice_seconds),0) AS voice, COALESCE(SUM(text_turns),0) AS turns, COALESCE(SUM(micro_usd),0) AS cost FROM usage_reservations WHERE ${clause}=?${account === null ? "" : " AND account=?"}`

    return account === null
      ? this.db.prepare(sql).get(value)
      : this.db.prepare(sql).get(value, account)
  }
  rollingUsage(windowMs, now, account = null) {
    const sql = `SELECT COALESCE(SUM(voice_seconds),0) AS voice, COALESCE(SUM(text_turns),0) AS turns, COALESCE(SUM(micro_usd),0) AS cost FROM usage_reservations WHERE reserved_at>?${account === null ? "" : " AND account=?"}`

    return account === null
      ? this.db.prepare(sql).get(now - windowMs)
      : this.db.prepare(sql).get(now - windowMs, account)
  }
  checkBudgetAlerts(now = this.clock()) {
    return this.tx(() => {
      const c = this.config
      const daySpend = this.rollingUsage(86400000, now).cost
      const monthSpend = this.rollingUsage(30 * 86400000, now).cost
      const triggered = []
      const checks = [
        ["daily", daySpend, c.globalDailyMicroUsd, day(now)],
        ["monthly", monthSpend, c.globalMonthlyMicroUsd, month(now)],
      ]

      for (const [period, spend, cap, corr] of checks) {
        if (spend >= cap) {
          const res = this._incidentLocked({
            principal: {
              verified: true,
              accountId: "system",
              gameId: "budget",
            },
            severity: "P0",
            code: `budget_${period}_100`,
            evidence: "verified",
            correlationId: corr,
          })

          if (!res.duplicate) {
            triggered.push({
              period,
              threshold: 100,
              incidentId: res.incidentId,
            })
          }
        } else if (spend * 100 >= cap * 80) {
          const res = this._incidentLocked({
            principal: {
              verified: true,
              accountId: "system",
              gameId: "budget",
            },
            severity: "P1",
            code: `budget_${period}_80`,
            evidence: "verified",
            correlationId: corr,
          })

          if (!res.duplicate) {
            triggered.push({
              period,
              threshold: 80,
              incidentId: res.incidentId,
            })
          }
        }
      }

      return triggered
    })
  }
  reserveEntry(
    account,
    now,
    {
      voice = 0,
      turns = 0,
      cost = 0,
      trustedEmergency = false,
      sessionId = null,
    } = {},
  ) {
    const c = this.config,
      d = day(now),
      m = month(now)
    const du = this.rollingUsage(86400000, now, account),
      mu = this.rollingUsage(30 * 86400000, now, account)

    if (
      !trustedEmergency &&
      (du.voice + voice > c.voiceDailySoftSeconds ||
        mu.voice + voice > c.voiceMonthlySoftSeconds ||
        du.turns + turns > c.textDailySoftTurns ||
        mu.turns + turns > c.textMonthlySoftTurns)
    ) {
      return { code: "account_soft_limit", reservationId: null }
    }

    const dailyCap =
      c.globalDailyMicroUsd -
      (trustedEmergency ? 0 : c.emergencyDailyReserveMicroUsd)
    const monthlyCap =
      c.globalMonthlyMicroUsd -
      (trustedEmergency ? 0 : c.emergencyMonthlyReserveMicroUsd)

    if (
      this.rollingUsage(86400000, now).cost + cost > dailyCap ||
      this.rollingUsage(30 * 86400000, now).cost + cost > monthlyCap
    ) {
      this.checkBudgetAlerts(now)

      return { code: "global_budget", reservationId: null }
    }

    const reservationId = randomUUID()
    this.db
      .prepare(
        "INSERT INTO usage_reservations(id,account,day,month,voice_seconds,text_turns,micro_usd,session_id,reserved_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(reservationId, account, d, m, voice, turns, cost, sessionId, now)

    if (cost > 0) {
      this.checkBudgetAlerts(now)
    }

    return { code: "allowed", reservationId }
  }
  reserve(account, now, opts = {}) {
    return this.reserveEntry(account, now, opts).code
  }
  settleUsage({ reservationId, actualMicroUsd }) {
    if (
      !id(reservationId) ||
      !Number.isSafeInteger(actualMicroUsd) ||
      actualMicroUsd < 0 ||
      actualMicroUsd > 100_000_000
    ) {
      return false
    }

    return this.tx(() => {
      const updated = this.db
        .prepare(
          "UPDATE usage_reservations SET micro_usd=?, settled=1 WHERE id=? AND settled=0",
        )
        .run(actualMicroUsd, reservationId)

      if (updated.changes !== 1) {
        return false
      }

      this.checkBudgetAlerts(this.clock())

      return true
    })
  }
  activeEmergencyIncident(p) {
    if (p?.verified !== true || !id(p.accountId) || !id(p.gameId)) {
      return null
    }

    const row = this.db
      .prepare(
        "SELECT id FROM incidents WHERE account=? AND game=? AND severity='P0' AND created>=? ORDER BY created DESC LIMIT 1",
      )
      .get(p.accountId, p.gameId, this.clock() - 3600000)

    return row?.id ?? null
  }
  admit({ principal, entitlement, channel, emergencyIncidentId }) {
    const now = this.clock(),
      c = this.config

    if (!c.enabled) {
      return result("disabled", { humanIntake: true })
    }

    if (!channels.has(channel) || !scopes(principal, entitlement, now)) {
      return result("verification_required", { humanIntake: true })
    }

    return this.tx(() => {
      this.expire(now)

      if (
        this.db
          .prepare(
            "SELECT 1 FROM sessions WHERE account=? AND state IN ('open','closing')",
          )
          .get(principal.accountId)
      ) {
        return result("existing_session", { humanIntake: true })
      }

      if (
        this.db
          .prepare(
            "SELECT count(*) AS n FROM sessions WHERE state IN ('open','closing')",
          )
          .get().n >= c.maxSessions
      ) {
        return result("capacity", { humanIntake: true })
      }

      const seconds =
        channel === "voice" ? c.voiceHardSeconds : c.textHardSeconds
      const deadline = Math.min(now + seconds * 1000, entitlement.expiresAt)
      const voice = channel === "voice" ? Math.ceil((deadline - now) / 1000) : 0
      const emergency = this.isEmergency(emergencyIncidentId, principal)
      const sid = randomUUID()
      const { code, reservationId } = this.reserveEntry(
        principal.accountId,
        now,
        {
          voice,
          turns: 0,
          cost: voice * c.voiceReserveMicroUsdPerSecond,
          trustedEmergency: emergency,
          sessionId: sid,
        },
      )

      if (code !== "allowed") {
        return result(code, { humanIntake: true })
      }

      this.db
        .prepare(
          "INSERT INTO sessions(id,account,game,channel,opened,deadline,last_seen,state) VALUES(?,?,?,?,?,?,?,'open')",
        )
        .run(
          sid,
          principal.accountId,
          principal.gameId,
          channel,
          now,
          deadline,
          now,
        )

      return result("allowed", {
        sessionId: sid,
        reservationId,
        deadline,
        softDeadline: Math.min(deadline, now + c.voiceSoftSeconds * 1000),
      })
    })
  }
  isEmergency(incidentId, p) {
    if (!id(incidentId)) {
      return false
    }

    return Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM incidents WHERE id=? AND account=? AND game=? AND severity='P0' AND created>=?",
        )
        .get(incidentId, p.accountId, p.gameId, this.clock() - 3600000),
    )
  }
  // Classifier output is a trusted server result; unknown never authorizes inference.
  turn({
    principal,
    entitlement,
    sessionId,
    eventId,
    intent,
    inputChars,
    emergencyIncidentId,
    preReservedId = null,
  }) {
    const now = this.clock(),
      c = this.config

    if (!c.enabled) {
      return result("disabled", { humanIntake: true })
    }

    if (
      !scopes(principal, entitlement, now) ||
      !id(sessionId) ||
      !id(eventId)
    ) {
      return result("verification_required", { humanIntake: true })
    }

    return this.tx(() => {
      this.expire(now)
      const s = this.db
        .prepare(
          "SELECT * FROM sessions WHERE id=? AND account=? AND game=? AND state='open'",
        )
        .get(sessionId, principal.accountId, principal.gameId)

      if (!s) {
        return result("session_closed", { humanIntake: true })
      }

      if (
        this.db
          .prepare("SELECT 1 FROM seen_turns WHERE session=? AND event=?")
          .get(sessionId, eventId)
      ) {
        return result("duplicate")
      }

      this.db
        .prepare("INSERT INTO seen_turns VALUES(?,?)")
        .run(sessionId, eventId)

      if (
        !Number.isSafeInteger(inputChars) ||
        inputChars < 0 ||
        inputChars > c.maxInputChars ||
        !allowedIntents.has(intent)
      ) {
        const strikes = s.strikes + 1,
          closed = strikes >= c.maxOffTopic
        const nextState = offTopicState(s, closed)
        this.db
          .prepare(
            "UPDATE sessions SET strikes=?,state=?,last_seen=?,closing_at=CASE WHEN ?='closing' THEN COALESCE(closing_at,?) ELSE closing_at END WHERE id=?",
          )
          .run(strikes, nextState, now, nextState, now, sessionId)

        return result(closed ? "off_topic_closed" : "scope_refusal", {
          humanIntake: true,
        })
      }

      if (s.turns >= c.maxTextPerSession) {
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'limit' END, closing_at=CASE WHEN channel='voice' THEN COALESCE(closing_at,?) ELSE closing_at END WHERE id=?",
          )
          .run(now, sessionId)

        return result("session_turn_limit", { humanIntake: true })
      }

      const emergency = this.isEmergency(emergencyIncidentId, principal)
      let code = "allowed"
      let reservationId = null

      if (preReservedId && id(preReservedId)) {
        const existingRes = this.db
          .prepare(
            "SELECT id FROM usage_reservations WHERE id=? AND account=? AND session_id=? AND text_turns=0",
          )
          .get(preReservedId, s.account, sessionId)

        if (existingRes) {
          const du = this.rollingUsage(86400000, now, s.account),
            mu = this.rollingUsage(30 * 86400000, now, s.account)

          if (
            !emergency &&
            (du.turns + 1 > c.textDailySoftTurns ||
              mu.turns + 1 > c.textMonthlySoftTurns)
          ) {
            code = "account_soft_limit"
          } else {
            this.db
              .prepare("UPDATE usage_reservations SET text_turns=1 WHERE id=?")
              .run(existingRes.id)
            reservationId = existingRes.id
          }
        } else {
          ;({ code, reservationId } = this.reserveEntry(s.account, now, {
            voice: 0,
            turns: 1,
            cost: c.textReserveMicroUsdPerTurn,
            trustedEmergency: emergency,
            sessionId,
          }))
        }
      } else {
        ;({ code, reservationId } = this.reserveEntry(s.account, now, {
          voice: 0,
          turns: 1,
          cost: c.textReserveMicroUsdPerTurn,
          trustedEmergency: emergency,
          sessionId,
        }))
      }

      if (code !== "allowed") {
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'budget' END, closing_at=CASE WHEN channel='voice' THEN COALESCE(closing_at,?) ELSE closing_at END WHERE id=?",
          )
          .run(now, sessionId)

        return result(code, { humanIntake: true })
      }

      this.db
        .prepare("UPDATE sessions SET turns=turns+1,last_seen=? WHERE id=?")
        .run(now, sessionId)

      return result("allowed", {
        reservationId,
        deadline: Math.min(s.deadline, entitlement.expiresAt),
      })
    })
  }
  end({ principal, sessionId }) {
    if (
      principal?.verified !== true ||
      !id(principal.accountId) ||
      !id(principal.gameId) ||
      !id(sessionId)
    ) {
      return false
    }

    const now = this.clock()

    return this.tx(
      () =>
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'closed' END, closing_at=CASE WHEN channel='voice' THEN COALESCE(closing_at,?) ELSE closing_at END WHERE id=? AND account=? AND game=? AND state='open'",
          )
          .run(now, sessionId, principal.accountId, principal.gameId)
          .changes === 1,
    )
  }
  // A timeout or policy refusal DOES NOT release a voice slot; the transport
  // must hang up and a trusted adapter must confirm termination first.
  // Provider duration is conservatively charged; unknown duration keeps the
  // original reservation. This does not settle text/tool/provider fees.
  confirmVoiceEnded({
    principal,
    sessionId,
    providerConfirmed,
    actualSeconds,
  }) {
    if (
      providerConfirmed !== true ||
      principal?.verified !== true ||
      !id(sessionId) ||
      !id(principal.accountId) ||
      !id(principal.gameId) ||
      (actualSeconds !== undefined &&
        (!Number.isSafeInteger(actualSeconds) ||
          actualSeconds < 0 ||
          actualSeconds > 86400))
    ) {
      return false
    }

    return this.tx(() => {
      const row = this.db
        .prepare(
          "SELECT * FROM sessions WHERE id=? AND account=? AND game=? AND channel='voice' AND state IN ('open','closing')",
        )
        .get(sessionId, principal.accountId, principal.gameId)

      if (!row) {
        return false
      }

      if (actualSeconds !== undefined) {
        this.db
          .prepare(
            "UPDATE usage_reservations SET voice_seconds=?,micro_usd=?,settled=1 WHERE session_id=? AND voice_seconds>0 AND settled=0",
          )
          .run(
            actualSeconds,
            actualSeconds * this.config.voiceReserveMicroUsdPerSecond,
            sessionId,
          )
      }

      this.db
        .prepare("UPDATE sessions SET state='closed' WHERE id=?")
        .run(sessionId)

      return true
    })
  }
  pendingVoiceDisconnects() {
    return this.tx(() => {
      this.expire(this.clock())

      return this.db
        .prepare(
          "SELECT id,account,game,deadline,closing_at FROM sessions WHERE channel='voice' AND state='closing'",
        )
        .all()
    })
  }
  _incidentLocked({ principal, severity, code, evidence, correlationId }) {
    if (
      principal?.verified !== true ||
      !id(principal.accountId) ||
      !id(principal.gameId) ||
      !["P0", "P1"].includes(severity) ||
      !id(code) ||
      !id(correlationId) ||
      ![
        "verified",
        "suspected_live_failure",
        "customer_reported_unresolved",
      ].includes(evidence)
    ) {
      throw new Error("Invalid incident evidence")
    }

    const now = this.clock()
    const fp = createHash("sha256")
      .update(
        JSON.stringify([
          principal.accountId,
          principal.gameId,
          code,
          correlationId,
        ]),
      )
      .digest("hex")
    const existing = this.db
      .prepare("SELECT id,severity FROM incidents WHERE fingerprint=?")
      .get(fp)

    if (existing) {
      if (existing.severity === "P1" && severity === "P0") {
        this.db
          .prepare("UPDATE incidents SET severity='P0', evidence=? WHERE id=?")
          .run(evidence, existing.id)
        const cols = columnSet(this.db, "alert_outbox")

        if (cols.has("attempts")) {
          this.db
            .prepare(
              "UPDATE alert_outbox SET state='pending', attempts=0,next_at=0,lease_token=NULL,lease_until=NULL,receipt=NULL,sent_at=NULL,delivery_at=NULL,error_code=NULL WHERE incident=? AND state!='skipped_unconfigured'",
            )
            .run(existing.id)
        } else {
          this.db
            .prepare("UPDATE alert_outbox SET state='pending' WHERE incident=?")
            .run(existing.id)
        }
      }

      return { incidentId: existing.id, duplicate: true }
    }

    const incidentId = randomUUID()
    this.db
      .prepare(
        "INSERT INTO incidents(id,fingerprint,account,game,severity,code,evidence,created,reminder_count,last_reminder_at) VALUES(?,?,?,?,?,?,?,?,0,NULL)",
      )
      .run(
        incidentId,
        fp,
        principal.accountId,
        principal.gameId,
        severity,
        code,
        evidence,
        now,
      )
    for (const recipient of ["owner_a", "owner_b"]) {
      for (const channel of ["email", "whatsapp"]) {
        this.db
          .prepare(
            "INSERT INTO alert_outbox(incident,recipient,channel) VALUES(?,?,?)",
          )
          .run(incidentId, recipient, channel)
      }
    }

    return { incidentId, duplicate: false, queued: 4 }
  }
  // Only the trusted diagnostic/incident service may call this, including when AI is off.
  // No transcript, phone, email, or secrets in the outbox. Delivery worker is a separate task.
  incident(args) {
    return this.tx(() => this._incidentLocked(args))
  }
  maintain({ operationalDays = 30, auditDays = 90 } = {}) {
    const now = this.clock()
    const opCutoff = now - Math.max(1, operationalDays) * 86400000
    const auditCutoff = now - Math.max(31, auditDays) * 86400000

    return this.tx(() => {
      this.expire(now)
      const oldSessions = this.db
        .prepare(
          "SELECT id FROM sessions WHERE state NOT IN ('open','closing') AND opened<?",
        )
        .all(opCutoff)
        .map((r) => r.id)
      let seenTurnsDeleted = 0
      let voiceTurnsDeleted = 0
      const hasVoiceTurns = tableExists(this.db, "tas_voice_turns")

      for (const sid of oldSessions) {
        seenTurnsDeleted += this.db
          .prepare("DELETE FROM seen_turns WHERE session=?")
          .run(sid).changes

        if (hasVoiceTurns) {
          voiceTurnsDeleted += this.db
            .prepare("DELETE FROM tas_voice_turns WHERE session=?")
            .run(sid).changes
        }
      }

      const sessionsDeleted = this.db
        .prepare(
          "DELETE FROM sessions WHERE state NOT IN ('open','closing') AND opened<?",
        )
        .run(opCutoff).changes
      seenTurnsDeleted += this.db
        .prepare(
          "DELETE FROM seen_turns WHERE session NOT IN (SELECT id FROM sessions)",
        )
        .run().changes

      if (hasVoiceTurns) {
        voiceTurnsDeleted += this.db
          .prepare(
            "DELETE FROM tas_voice_turns WHERE session NOT IN (SELECT id FROM sessions)",
          )
          .run().changes
      }

      const usageDeleted = this.db
        .prepare("DELETE FROM usage_reservations WHERE reserved_at<?")
        .run(auditCutoff).changes
      let pendingReceiptsDeleted = 0

      if (tableExists(this.db, "alert_pending_receipts")) {
        pendingReceiptsDeleted = this.db
          .prepare("DELETE FROM alert_pending_receipts WHERE received_at<?")
          .run(now - 600000).changes
      }

      let ackDeleted = 0

      if (tableExists(this.db, "operator_ack")) {
        ackDeleted = this.db
          .prepare(
            "DELETE FROM operator_ack WHERE incident IN (SELECT id FROM incidents WHERE created<?)",
          )
          .run(auditCutoff).changes
      }

      const outboxDeleted = this.db
        .prepare(
          "DELETE FROM alert_outbox WHERE incident IN (SELECT id FROM incidents WHERE created<?)",
        )
        .run(auditCutoff).changes
      const incidentsDeleted = this.db
        .prepare("DELETE FROM incidents WHERE created<?")
        .run(auditCutoff).changes

      return {
        sessions: sessionsDeleted,
        seenTurns: seenTurnsDeleted,
        voiceTurns: voiceTurnsDeleted,
        usageReservations: usageDeleted,
        pendingReceipts: pendingReceiptsDeleted,
        operatorAck: ackDeleted,
        alertOutbox: outboxDeleted,
        incidents: incidentsDeleted,
      }
    })
  }
  exportAccount(accountId) {
    if (!id(accountId)) {
      return null
    }

    const sessions = this.db
      .prepare(
        "SELECT id,game,channel,opened,deadline,last_seen,state,strikes,turns FROM sessions WHERE account=? ORDER BY opened DESC",
      )
      .all(accountId)
    const usageReservations = this.db
      .prepare(
        "SELECT id,day,month,voice_seconds,text_turns,micro_usd,session_id,reserved_at,settled FROM usage_reservations WHERE account=? ORDER BY reserved_at DESC",
      )
      .all(accountId)
    const incidents = this.db
      .prepare(
        "SELECT id,game,severity,code,evidence,created,reminder_count FROM incidents WHERE account=? ORDER BY created DESC",
      )
      .all(accountId)

    return { sessions, usageReservations, incidents }
  }
  deleteAccount(accountId) {
    if (!id(accountId)) {
      return null
    }

    return this.tx(() => {
      const sids = this.db
        .prepare("SELECT id FROM sessions WHERE account=?")
        .all(accountId)
        .map((r) => r.id)
      const hasVoiceTurns = tableExists(this.db, "tas_voice_turns")
      let seenTurns = 0
      let voiceTurns = 0

      for (const sid of sids) {
        seenTurns += this.db
          .prepare("DELETE FROM seen_turns WHERE session=?")
          .run(sid).changes

        if (hasVoiceTurns) {
          voiceTurns += this.db
            .prepare("DELETE FROM tas_voice_turns WHERE session=?")
            .run(sid).changes
        }
      }

      const sessions = this.db
        .prepare("DELETE FROM sessions WHERE account=?")
        .run(accountId).changes
      const usageReservations = this.db
        .prepare("DELETE FROM usage_reservations WHERE account=?")
        .run(accountId).changes
      let operatorAck = 0

      if (tableExists(this.db, "operator_ack")) {
        operatorAck = this.db
          .prepare(
            "DELETE FROM operator_ack WHERE incident IN (SELECT id FROM incidents WHERE account=?)",
          )
          .run(accountId).changes
      }

      const alertOutbox = this.db
        .prepare(
          "DELETE FROM alert_outbox WHERE incident IN (SELECT id FROM incidents WHERE account=?)",
        )
        .run(accountId).changes
      const incidents = this.db
        .prepare("DELETE FROM incidents WHERE account=?")
        .run(accountId).changes

      return {
        sessions,
        seenTurns,
        voiceTurns,
        usageReservations,
        operatorAck,
        alertOutbox,
        incidents,
      }
    })
  }
}

function offTopicState(session, closed) {
  if (!closed) {
    return "open"
  }

  return session.channel === "voice" ? "closing" : "off_topic"
}
