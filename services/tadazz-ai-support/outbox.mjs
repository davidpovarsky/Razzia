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
  constructor(policy, transports = {}, clock = Date.now) {
    this.policy = policy
    this.db = policy.db
    this.transports = transports
    this.clock = clock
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
      this.db
        .exec(`CREATE INDEX IF NOT EXISTS alert_due ON alert_outbox(state,next_at);
        CREATE TABLE IF NOT EXISTS operator_ack(incident TEXT PRIMARY KEY REFERENCES incidents(id),owner TEXT NOT NULL,acknowledged INTEGER NOT NULL);`)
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
          "UPDATE alert_outbox SET state=CASE WHEN attempts>=? THEN 'dead' ELSE 'retry' END, error_code='lease_expired',next_at=?,lease_token=NULL,lease_until=NULL WHERE state='sending' AND lease_until<=?",
        )
        .run(maxAttempts, now, now)
      const r = this.db
        .prepare(
          `SELECT o.*,i.severity,i.code,i.evidence,i.created FROM alert_outbox o JOIN incidents i ON i.id=o.incident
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
        next = now

      if (outcome?.kind === "accepted" && safeId(outcome.receipt)) {
        state = "accepted"
        ;({ receipt } = outcome)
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
            "UPDATE alert_outbox SET state=?,receipt=?,error_code=?,next_at=?,sent_at=?,lease_token=NULL,lease_until=NULL WHERE incident=? AND recipient=? AND channel=? AND state='sending' AND lease_token=?",
          )
          .run(
            state,
            receipt,
            error,
            next,
            state === "accepted" ? now : null,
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

    if (!transport) {
      outcome = { kind: "permanent" }
    } else {
      const key = createHash("sha256")
        .update(
          [row.incident, row.severity, row.recipient, row.channel].join(":"),
        )
        .digest("hex")

      try {
        outcome = await transport({
          recipient: row.recipient,
          incidentId: row.incident,
          severity: row.severity,
          code: row.code,
          evidence: row.evidence,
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

    return (
      await Promise.all(
        Array.from({ length: concurrency }, () => this.runOne()),
      )
    ).filter(Boolean).length
  }
  // Only after verified provider webhook. "accepted" is not "delivered".
  receipt({ channel, receipt, delivered, providerAuthenticated }) {
    if (
      providerAuthenticated !== true ||
      !channels.has(channel) ||
      !safeId(receipt) ||
      typeof delivered !== "boolean"
    ) {
      return false
    }

    return this.policy.tx(
      () =>
        this.db
          .prepare(
            "UPDATE alert_outbox SET state=?,delivery_at=?,error_code=? WHERE channel=? AND receipt=? AND state='accepted'",
          )
          .run(
            delivered ? "delivered" : "dead",
            delivered ? this.clock() : null,
            delivered ? null : "delivery_failed",
            channel,
            receipt,
          ).changes === 1,
    )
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
