// Durable, bounded alert delivery. No public endpoints or provider credentials.
// API acceptance and final delivery are intentionally distinct.
import { randomUUID, createHash } from "node:crypto"
const channels = new Set(["email", "whatsapp"])
const owners = new Set(["owner_a", "owner_b"])
const safeId = (x) =>
  typeof x === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(x)
const maxAttempts = 5
const retryMs = [15000, 60000, 300000, 900000, 3600000]

export class AlertWorker {
  constructor(
    policy,
    transports = {},
    { clock = Date.now, options = {} } = {},
  ) {
    this.policy = policy
    this.db = policy.db
    this.transports = transports
    this.clock = clock
    this.reminderIntervalMs =
      Number.isSafeInteger(options.reminderIntervalMs) &&
      options.reminderIntervalMs > 0
        ? options.reminderIntervalMs
        : 10 * 60_000
    this.maxReminders =
      Number.isSafeInteger(options.maxReminders) &&
      options.maxReminders >= 0 &&
      options.maxReminders <= 10
        ? options.maxReminders
        : 2
    this.unconfiguredChannels = new Set(options.unconfiguredChannels ?? [])
    // This is a new isolated database. All workers must use this same schema.
    this.policy.tx(() => {
      const cols = new Set(
        this.db
          .prepare("PRAGMA table_info(alert_outbox)")
          .all()
          .map((c) => c.name),
      )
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
        if (!cols.has(name)) {
          this.db.exec(`ALTER TABLE alert_outbox ADD COLUMN ${name} ${def}`)
        }
      }
      const incCols = new Set(
        this.db
          .prepare("PRAGMA table_info(incidents)")
          .all()
          .map((c) => c.name),
      )

      if (!incCols.has("reminder_count")) {
        this.db.exec(
          "ALTER TABLE incidents ADD COLUMN reminder_count INTEGER NOT NULL DEFAULT 0",
        )
      }

      if (!incCols.has("last_reminder_at")) {
        this.db.exec(
          "ALTER TABLE incidents ADD COLUMN last_reminder_at INTEGER",
        )
      }

      this.db.exec(`
        CREATE INDEX IF NOT EXISTS alert_due ON alert_outbox(state,next_at);
        CREATE TABLE IF NOT EXISTS operator_ack(incident TEXT PRIMARY KEY REFERENCES incidents(id),owner TEXT NOT NULL,acknowledged INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS alert_pending_receipts(channel TEXT NOT NULL,receipt TEXT NOT NULL,delivered INTEGER NOT NULL,received_at INTEGER NOT NULL,PRIMARY KEY(channel,receipt));
      `)
    })
  }
  scheduleReminders() {
    if (this.maxReminders <= 0) {
      return 0
    }

    const now = this.clock()
    const cutoff = now - this.reminderIntervalMs

    return this.policy.tx(() => {
      const due = this.db
        .prepare(
          `SELECT i.id FROM incidents i
           WHERE i.severity='P0'
             AND i.reminder_count < ?
             AND COALESCE(i.last_reminder_at, i.created) <= ?
             AND NOT EXISTS (SELECT 1 FROM operator_ack a WHERE a.incident=i.id)
             AND NOT EXISTS (SELECT 1 FROM alert_outbox o WHERE o.incident=i.id AND o.state IN ('pending','retry','sending','in_flight'))
             AND EXISTS (SELECT 1 FROM alert_outbox o WHERE o.incident=i.id AND o.state != 'skipped_unconfigured')`,
        )
        .all(this.maxReminders, cutoff)

      for (const row of due) {
        this.db
          .prepare(
            "UPDATE incidents SET reminder_count=reminder_count+1, last_reminder_at=? WHERE id=?",
          )
          .run(now, row.id)
        this.db
          .prepare(
            "UPDATE alert_outbox SET state='pending', attempts=0, next_at=?, lease_token=NULL, lease_until=NULL, receipt=NULL, sent_at=NULL, delivery_at=NULL, error_code=NULL WHERE incident=? AND state != 'skipped_unconfigured'",
          )
          .run(now, row.id)
      }

      return due.length
    })
  }
  claim() {
    const now = this.clock()

    return this.policy.tx(() => {
      // A dead worker may have reached a provider before crashing. Bounded
      // retry + stable ticket/idempotency key. Exactly-once external delivery
      // cannot be guaranteed if the provider lacks idempotency.
      this.db
        .prepare(
          "UPDATE alert_outbox SET state=CASE WHEN attempts>=? THEN 'dead' ELSE 'retry' END, error_code='lease_expired',next_at=?,lease_token=NULL,lease_until=NULL WHERE state IN ('sending','in_flight') AND lease_until<=?",
        )
        .run(maxAttempts, now, now)
      const r = this.db
        .prepare(
          `SELECT o.*,i.severity,i.code,i.evidence,i.created,i.reminder_count FROM alert_outbox o JOIN incidents i ON i.id=o.incident
        WHERE o.state IN ('pending','retry') AND o.next_at<=? AND o.attempts<? ORDER BY CASE i.severity WHEN 'P0' THEN 0 ELSE 1 END,i.created LIMIT 1`,
        )
        .get(now, maxAttempts)

      if (!r) {
        return null
      }

      const lease = randomUUID()
      this.db
        .prepare(
          "UPDATE alert_outbox SET state='sending',attempts=attempts+1,lease_until=?,lease_token=? WHERE incident=? AND recipient=? AND channel=?",
        )
        .run(now + 60000, lease, r.incident, r.recipient, r.channel)

      return { ...r, attempts: r.attempts + 1, lease_token: lease }
    })
  }
  settle(row, outcome) {
    const now = this.clock()

    return this.policy.tx(() => {
      let state = undefined,
        error = null,
        receipt = null,
        next = now,
        sentAt = null,
        deliveryAt = null

      if (outcome?.kind === "skipped_unconfigured") {
        state = "skipped_unconfigured"
        error = "channel_unconfigured"
      } else if (outcome?.kind === "accepted" && safeId(outcome.receipt)) {
        ;({ receipt } = outcome)
        sentAt = now
        const pending = this.db
          .prepare(
            "SELECT delivered, received_at FROM alert_pending_receipts WHERE channel=? AND receipt=?",
          )
          .get(row.channel, receipt)

        if (pending) {
          this.db
            .prepare(
              "DELETE FROM alert_pending_receipts WHERE channel=? AND receipt=?",
            )
            .run(row.channel, receipt)
          state = pending.delivered ? "delivered" : "dead"
          deliveryAt = pending.delivered ? pending.received_at : null
          error = pending.delivered ? null : "delivery_failed"
        } else {
          state = "accepted"
        }
      } else {
        const retryable =
          outcome?.kind === "retry" || outcome?.kind === "uncertain"
        state = retryable && row.attempts < maxAttempts ? "retry" : "dead"
        error = retryable ? "provider_retry" : "provider_unavailable"
        next = now + retryMs[Math.min(row.attempts - 1, retryMs.length - 1)]
      }

      return (
        this.db
          .prepare(
            "UPDATE alert_outbox SET state=?,receipt=?,error_code=?,next_at=?,sent_at=?,delivery_at=?,lease_token=NULL,lease_until=NULL WHERE incident=? AND recipient=? AND channel=? AND state IN ('sending','in_flight') AND lease_token=?",
          )
          .run(
            state,
            receipt,
            error,
            next,
            sentAt,
            deliveryAt,
            row.incident,
            row.recipient,
            row.channel,
            row.lease_token,
          ).changes === 1
      )
    })
  }
  async runOne() {
    const row = this.claim()

    if (!row) {
      return false
    }

    const transport =
      channels.has(row.channel) && owners.has(row.recipient)
        ? this.transports[row.channel]
        : null
    let outcome = undefined

    if (this.unconfiguredChannels.has(row.channel)) {
      outcome = { kind: "skipped_unconfigured" }
    } else if (!transport) {
      outcome = { kind: "permanent" }
    } else {
      const reminderCount = row.reminder_count ?? 0
      const keyParts = [row.incident, row.severity, row.recipient, row.channel]

      if (reminderCount > 0) {
        keyParts.push(`r${reminderCount}`)
      }

      const key = createHash("sha256").update(keyParts.join(":")).digest("hex")

      try {
        outcome = await transport({
          recipient: row.recipient,
          incidentId: row.incident,
          severity: row.severity,
          code: row.code,
          evidence: row.evidence,
          reminderCount,
          idempotencyKey: key,
        })
      } catch {
        outcome = { kind: "uncertain" }
      }
    }

    this.settle(row, outcome)

    return true
  }
  async runBatch(concurrency = 4) {
    if (
      !Number.isSafeInteger(concurrency) ||
      concurrency < 1 ||
      concurrency > 8
    ) {
      throw Error("Invalid dispatch concurrency")
    }

    this.scheduleReminders()

    return (
      await Promise.all(
        Array.from({ length: concurrency }, () => this.runOne()),
      )
    ).filter(Boolean).length
  }
  // Only after verified provider webhook. "accepted" is not "delivered".
  // Accepts receipts while in sending/in_flight OR accepted state, and buffers
  // early authenticated receipts arriving before settle() records the receipt ID.
  receipt({ channel, receipt, delivered, providerAuthenticated }) {
    if (
      providerAuthenticated !== true ||
      !channels.has(channel) ||
      !safeId(receipt) ||
      typeof delivered !== "boolean"
    ) {
      return false
    }

    const now = this.clock()

    return this.policy.tx(() => {
      const updated = this.db
        .prepare(
          "UPDATE alert_outbox SET state=?,delivery_at=?,error_code=?,lease_token=NULL,lease_until=NULL WHERE channel=? AND receipt=? AND state IN ('sending','in_flight','accepted')",
        )
        .run(
          delivered ? "delivered" : "dead",
          delivered ? now : null,
          delivered ? null : "delivery_failed",
          channel,
          receipt,
        )

      if (updated.changes === 1) {
        return true
      }

      const inFlight = this.db
        .prepare(
          "SELECT 1 FROM alert_outbox WHERE channel=? AND state IN ('sending','in_flight') LIMIT 1",
        )
        .get(channel)

      if (!inFlight) {
        return false
      }

      this.db
        .prepare("DELETE FROM alert_pending_receipts WHERE received_at<?")
        .run(now - 600000)

      if (
        this.db
          .prepare("SELECT count(*) AS n FROM alert_pending_receipts")
          .get().n >= 500
      ) {
        return false
      }

      return (
        this.db
          .prepare(
            "INSERT OR IGNORE INTO alert_pending_receipts(channel,receipt,delivered,received_at) VALUES(?,?,?,?)",
          )
          .run(channel, receipt, delivered ? 1 : 0, now).changes === 1
      )
    })
  }
  acknowledge({ incidentId, owner, authenticatedOperator }) {
    if (
      authenticatedOperator !== true ||
      !owners.has(owner) ||
      !safeId(incidentId)
    ) {
      return false
    }

    return this.policy.tx(() => {
      if (
        !this.db.prepare("SELECT 1 FROM incidents WHERE id=?").get(incidentId)
      ) {
        return false
      }

      this.db
        .prepare("INSERT OR IGNORE INTO operator_ack VALUES(?,?,?)")
        .run(incidentId, owner, this.clock())

      return true
    })
  }
}
