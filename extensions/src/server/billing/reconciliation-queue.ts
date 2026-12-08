import type { BillingDatabase } from "./database"

type Provider = "stripe" | "creem"
interface PendingIntent {
  id: string
  transaction_id: string | null
}

export class ReconciliationQueue {
  private readonly db: BillingDatabase

  constructor(db: BillingDatabase) {
    this.db = db
    // Scheduling metadata is separate from immutable purchase and intent history.
    db.sql.exec(`CREATE TABLE IF NOT EXISTS billing_reconciliation_queue (
      intent_id TEXT PRIMARY KEY REFERENCES billing_intents(id),
      tenant_id TEXT NOT NULL, provider TEXT NOT NULL, turn INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS billing_reconciliation_turn
      ON billing_reconciliation_queue(tenant_id,provider,turn);
      CREATE INDEX IF NOT EXISTS billing_intents_reconciliation
      ON billing_intents(tenant_id,completed,created_at,id);`)
  }

  take(tenantId: string, provider: Provider): PendingIntent[] {
    return this.db.transaction(() => {
      const latest = this.db.sql
        .prepare(
          "SELECT MAX(turn) AS turn FROM billing_reconciliation_queue WHERE tenant_id=? AND provider=?",
        )
        .get(tenantId, provider) as { turn: number | null }
      let turn = latest.turn ?? 0
      const ownership =
        provider === "stripe"
          ? "EXISTS (SELECT 1 FROM billing_stripe_intents s WHERE s.intent_id=i.id)"
          : "i.price_id LIKE 'prod_%'"
      const arrivals = this.db.sql
        .prepare(
          `SELECT i.id,i.transaction_id FROM billing_intents i WHERE i.tenant_id=? AND i.completed=0
          AND ${ownership}
          AND NOT EXISTS (SELECT 1 FROM billing_reconciliation_queue q WHERE q.intent_id=i.id)
          ORDER BY i.created_at,i.id LIMIT 20`,
        )
        .all(tenantId) as unknown as PendingIntent[]
      const pending = this.db.sql
        .prepare(
          `SELECT i.id,i.transaction_id FROM billing_reconciliation_queue q
          JOIN billing_intents i ON i.id=q.intent_id
          WHERE q.tenant_id=? AND q.provider=? AND i.tenant_id=? AND i.completed=0
          ORDER BY q.turn LIMIT 20`,
        )
        .all(tenantId, provider, tenantId) as unknown as PendingIntent[]

      // Both pools progress under continued arrivals or persistent failures.
      // Unused slots transfer to the other pool, keeping at most twenty intents.
      const freshCount = Math.min(
        arrivals.length,
        Math.max(10, 20 - pending.length),
      )
      const rows = [
        ...pending.slice(0, 20 - freshCount),
        ...arrivals.slice(0, freshCount),
      ]
      const rotate = this.db.sql.prepare(
        `INSERT INTO billing_reconciliation_queue(intent_id,tenant_id,provider,turn)
        VALUES (?,?,?,?) ON CONFLICT(intent_id) DO UPDATE SET turn=excluded.turn`,
      )

      // Only selected intents gain metadata. Advance before I/O so a restart or
      // uncertain provider response cannot repeatedly monopolize the same slots.
      for (const row of rows) {
        turn += 1
        rotate.run(row.id, tenantId, provider, turn)
      }

      return rows
    })
  }
}
