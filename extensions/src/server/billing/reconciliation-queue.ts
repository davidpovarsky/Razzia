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
      ON billing_reconciliation_queue(tenant_id,provider,turn);`)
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
          `SELECT i.id FROM billing_intents i WHERE i.tenant_id=? AND i.completed=0
          AND ${ownership}
          AND NOT EXISTS (SELECT 1 FROM billing_reconciliation_queue q WHERE q.intent_id=i.id)
          ORDER BY i.created_at,i.id`,
        )
        .all(tenantId) as Array<{ id: string }>
      const append = this.db.sql.prepare(
        "INSERT INTO billing_reconciliation_queue(intent_id,tenant_id,provider,turn) VALUES (?,?,?,?)",
      )

      // New arrivals join behind pending turns; they cannot postpone existing work.
      for (const row of arrivals) {
        turn += 1
        append.run(row.id, tenantId, provider, turn)
      }

      const rows = this.db.sql
        .prepare(
          `SELECT i.id,i.transaction_id FROM billing_reconciliation_queue q
          JOIN billing_intents i ON i.id=q.intent_id
          WHERE q.tenant_id=? AND q.provider=? AND i.tenant_id=? AND i.completed=0
          ORDER BY q.turn LIMIT 20`,
        )
        .all(tenantId, provider, tenantId) as unknown as PendingIntent[]
      const rotate = this.db.sql.prepare(
        "UPDATE billing_reconciliation_queue SET turn=? WHERE intent_id=?",
      )

      // Advance before I/O, including failed attempts. Restart preserves progress;
      // one uncertain provider response cannot monopolize each bounded cycle.
      for (const row of rows) {
        turn += 1
        rotate.run(turn, row.id)
      }

      return rows
    })
  }
}
