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

export const PILOT = Object.freeze({
  enabled: false,
  maxSessions: 4,
  voiceHardSeconds: 720,
  voiceSoftSeconds: 480,
  textHardSeconds: 720,
  idleSeconds: 45,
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
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS sessions(
        id TEXT PRIMARY KEY, account TEXT NOT NULL, game TEXT NOT NULL, channel TEXT NOT NULL,
        opened INTEGER NOT NULL, deadline INTEGER NOT NULL, last_seen INTEGER NOT NULL,
        state TEXT NOT NULL, strikes INTEGER NOT NULL DEFAULT 0, turns INTEGER NOT NULL DEFAULT 0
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
        severity TEXT NOT NULL, code TEXT NOT NULL, evidence TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS alert_outbox(
        incident TEXT NOT NULL REFERENCES incidents(id), recipient TEXT NOT NULL, channel TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY(incident,recipient,channel)
      );
    `)
  }
  tx(fn) {
    this.db.exec("BEGIN IMMEDIATE")

    try {
      const r = fn()
      this.db.exec("COMMIT")

      return r
    } catch (e) {
      this.db.exec("ROLLBACK")
      throw e
    }
  }
  close() {
    this.db.close()
  }
  // A provider watchdog MUST disconnect audio by deadline; admission is not a hangup implementation.
  expire(now) {
    this.db
      .prepare(
        "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'expired' END WHERE state='open' AND (deadline<=? OR last_seen<=?)",
      )
      .run(now, now - this.config.idleSeconds * 1000)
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
  reserve(
    account,
    now,
    { voice, turns, cost, trustedEmergency, sessionId = null } = {},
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
      return "account_soft_limit"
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
      return "global_budget"
    }

    this.db
      .prepare(
        "INSERT INTO usage_reservations(id,account,day,month,voice_seconds,text_turns,micro_usd,session_id,reserved_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(randomUUID(), account, d, m, voice, turns, cost, sessionId, now)

    return "allowed"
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
      const code = this.reserve(principal.accountId, now, {
        voice,
        turns: 0,
        cost: voice * c.voiceReserveMicroUsdPerSecond,
        trustedEmergency: emergency,
        sessionId: sid,
      })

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
        this.db
          .prepare(
            "UPDATE sessions SET strikes=?,state=?,last_seen=? WHERE id=?",
          )
          .run(strikes, offTopicState(s, closed), now, sessionId)

        return result(closed ? "off_topic_closed" : "scope_refusal", {
          humanIntake: true,
        })
      }

      if (s.turns >= c.maxTextPerSession) {
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'limit' END WHERE id=?",
          )
          .run(sessionId)

        return result("session_turn_limit", { humanIntake: true })
      }

      const emergency = this.isEmergency(emergencyIncidentId, principal)
      const code = this.reserve(s.account, now, {
        voice: 0,
        turns: 1,
        cost: c.textReserveMicroUsdPerTurn,
        trustedEmergency: emergency,
      })

      if (code !== "allowed") {
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'budget' END WHERE id=?",
          )
          .run(sessionId)

        return result(code, { humanIntake: true })
      }

      this.db
        .prepare("UPDATE sessions SET turns=turns+1,last_seen=? WHERE id=?")
        .run(now, sessionId)

      return result("allowed", {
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

    return this.tx(
      () =>
        this.db
          .prepare(
            "UPDATE sessions SET state=CASE WHEN channel='voice' THEN 'closing' ELSE 'closed' END WHERE id=? AND account=? AND game=? AND state='open'",
          )
          .run(sessionId, principal.accountId, principal.gameId).changes === 1,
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
            "UPDATE usage_reservations SET voice_seconds=?,micro_usd=?,settled=1 WHERE session_id=? AND settled=0",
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
          "SELECT id,account,game,deadline FROM sessions WHERE channel='voice' AND state='closing'",
        )
        .all()
    })
  }
  // Only the trusted diagnostic/incident service may call this, including when AI is off.
  // No transcript, phone, email, or secrets in the outbox. Delivery worker is a separate task.
  incident({ principal, severity, code, evidence, correlationId }) {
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

    return this.tx(() => {
      const existing = this.db
        .prepare("SELECT id,severity FROM incidents WHERE fingerprint=?")
        .get(fp)

      if (existing) {
        if (existing.severity === "P1" && severity === "P0") {
          this.db
            .prepare(
              "UPDATE incidents SET severity='P0', evidence=? WHERE id=?",
            )
            .run(evidence, existing.id)
          const cols = new Set(
            this.db
              .prepare("PRAGMA table_info(alert_outbox)")
              .all()
              .map((c) => c.name),
          )

          if (cols.has("attempts")) {
            this.db
              .prepare(
                "UPDATE alert_outbox SET state='pending', attempts=0,next_at=0,lease_token=NULL,lease_until=NULL,receipt=NULL,sent_at=NULL,delivery_at=NULL,error_code=NULL WHERE incident=?",
              )
              .run(existing.id)
          } else {
            this.db
              .prepare(
                "UPDATE alert_outbox SET state='pending' WHERE incident=?",
              )
              .run(existing.id)
          }
        }

        return { incidentId: existing.id, duplicate: true }
      }

      const incidentId = randomUUID()
      this.db
        .prepare("INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?)")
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
    })
  }
}

function offTopicState(session, closed) {
  if (!closed) {
    return "open"
  }

  return session.channel === "voice" ? "closing" : "off_topic"
}
