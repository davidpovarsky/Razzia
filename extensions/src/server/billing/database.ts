import { DatabaseSync } from "node:sqlite"
import { chmodSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { eventLicenceDays } from "./event-licence"

export class BillingDatabase {
  readonly sql: DatabaseSync
  /** Native observability hook runs only after an accepted business commit. */
  onCommitted?: () => void
  constructor(path: string) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true })
    }

    const prior = process.platform === "win32" ? null : process.umask(0o077)

    try {
      this.sql = new DatabaseSync(path, { timeout: 3000 })
      this.sql.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS billing_intents (
          id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, plan_json TEXT NOT NULL,
          price_id TEXT NOT NULL, currency TEXT NOT NULL, game_id TEXT,
          transaction_id TEXT UNIQUE, created_at INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS billing_customers (
          tenant_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS billing_subscriptions (
          id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, customer_id TEXT NOT NULL,
          plan_json TEXT NOT NULL, status TEXT NOT NULL, scheduled_change TEXT,
          period_end INTEGER, updated_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS billing_grants (
          id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, plan_id TEXT NOT NULL,
          participants INTEGER NOT NULL, games INTEGER NOT NULL, phone_minutes INTEGER NOT NULL,
          starts_at INTEGER NOT NULL, expires_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0,
          subscription_id TEXT, transaction_id TEXT NOT NULL, target_game TEXT, paid_ends_at INTEGER);
        CREATE TABLE IF NOT EXISTS billing_games (
          game_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, grant_id TEXT NOT NULL REFERENCES billing_grants(id),
          participants INTEGER NOT NULL, started_at INTEGER, phone_minutes INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS billing_purchases (
          transaction_id TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES billing_grants(id),
          participants INTEGER NOT NULL, games INTEGER NOT NULL, phone_minutes INTEGER NOT NULL,
          revoked INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS billing_participants (
          game_id TEXT NOT NULL REFERENCES billing_games(game_id), identity TEXT NOT NULL,
          PRIMARY KEY(game_id, identity));
        CREATE TABLE IF NOT EXISTS billing_grant_identity_keys (
          grant_id TEXT PRIMARY KEY REFERENCES billing_grants(id), secret TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS billing_grant_participants (
          grant_id TEXT NOT NULL REFERENCES billing_grants(id),
          mode TEXT NOT NULL CHECK(mode IN ('live','practice')),
          identity TEXT NOT NULL, PRIMARY KEY(grant_id,mode,identity));
        CREATE TABLE IF NOT EXISTS billing_phone_usage (
          game_id TEXT NOT NULL REFERENCES billing_games(game_id), call_id TEXT NOT NULL,
          seconds INTEGER NOT NULL, PRIMARY KEY(game_id,call_id));
        CREATE TABLE IF NOT EXISTS billing_events (
          -- Whitelisted provider metadata only; no card/customer address payloads.
          id TEXT PRIMARY KEY, payload TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
          attempts INTEGER NOT NULL DEFAULT 0, received_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS billing_financial_facts (
          transaction_id TEXT PRIMARY KEY REFERENCES billing_purchases(transaction_id),
          tenant_id TEXT NOT NULL,provider TEXT NOT NULL,amount_minor INTEGER NOT NULL,
          currency TEXT NOT NULL,purchased_at INTEGER NOT NULL,grant_id TEXT NOT NULL,
          refunded_minor INTEGER NOT NULL DEFAULT 0,refunded_at INTEGER,
          provider_environment TEXT NOT NULL DEFAULT 'unknown');
        CREATE TABLE IF NOT EXISTS billing_financial_refunds (
          id INTEGER PRIMARY KEY,transaction_id TEXT NOT NULL REFERENCES billing_financial_facts(transaction_id),
          amount_minor INTEGER NOT NULL,cumulative_minor INTEGER NOT NULL,refunded_at INTEGER NOT NULL,
          UNIQUE(transaction_id,cumulative_minor));
        CREATE TABLE IF NOT EXISTS billing_checkout_outcomes (
          id TEXT PRIMARY KEY,intent_id TEXT NOT NULL REFERENCES billing_intents(id),
          provider TEXT NOT NULL,state TEXT NOT NULL,occurred_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS billing_refund_adjustments (
          id TEXT PRIMARY KEY,transaction_id TEXT NOT NULL,amount_minor INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS billing_grants_tenant ON billing_grants(tenant_id);
        CREATE TABLE IF NOT EXISTS billing_phone_calls (
          game_id TEXT NOT NULL REFERENCES billing_games(game_id), call_id TEXT NOT NULL,
          started_at INTEGER NOT NULL, ended_at INTEGER, last_seen_at INTEGER NOT NULL, PRIMARY KEY(game_id,call_id));
        CREATE INDEX IF NOT EXISTS billing_games_tenant ON billing_games(tenant_id);
      `)

      // Additive, atomic and idempotent. Preserve every historical payment
      // column; the remediation deadline is fixed once on first activation.
      this.transaction(() => {
        for (const table of [
          "billing_grants",
          "billing_games",
          "billing_intents",
        ]) {
          const columns = this.sql
            .prepare(`PRAGMA table_info(${table})`)
            .all() as unknown as Array<{ name: string }>

          if (!columns.some((column) => column.name === "source_quiz_id")) {
            this.sql.exec(`ALTER TABLE ${table} ADD COLUMN source_quiz_id TEXT`)
          }

          // NULL means the existing intent has no proven terms snapshot.
          // Never infer an old or new cohort from this migration's wall clock.
          if (
            table === "billing_intents" &&
            !columns.some((column) => column.name === "unique_participants")
          ) {
            this.sql.exec(
              "ALTER TABLE billing_intents ADD COLUMN unique_participants INTEGER CHECK(unique_participants IN (0,1))",
            )
          }
        }
        const columns = this.sql
          .prepare("PRAGMA table_info(billing_grants)")
          .all() as unknown as Array<{ name: string }>

        if (
          !columns.some((column) => column.name === "legacy_event_expires_at")
        ) {
          this.sql.exec(
            "ALTER TABLE billing_grants ADD COLUMN legacy_event_expires_at INTEGER",
          )
        }

        // Existing licences retain the terms under which they were sold.
        if (!columns.some((column) => column.name === "unique_participants")) {
          this.sql.exec(
            "ALTER TABLE billing_grants ADD COLUMN unique_participants INTEGER NOT NULL DEFAULT 0",
          )
        }

        const gameColumns = this.sql
          .prepare("PRAGMA table_info(billing_games)")
          .all() as unknown as Array<{ name: string }>

        if (!gameColumns.some((column) => column.name === "room_mode")) {
          this.sql.exec(
            "ALTER TABLE billing_games ADD COLUMN room_mode TEXT NOT NULL DEFAULT 'live' CHECK(room_mode IN ('live','practice'))",
          )
        }

        this.sql
          .prepare(
            `UPDATE billing_grants SET legacy_event_expires_at=MAX(starts_at,?)+?
          WHERE expires_at IS NULL AND legacy_event_expires_at IS NULL
          AND plan_id IN ('single-20','single-50','single-100','single-250')`,
          )
          .run(Date.now(), eventLicenceDays() * 86_400_000)

        if (!columns.some((column) => column.name === "target_grant_id")) {
          this.sql.exec(
            "ALTER TABLE billing_grants ADD COLUMN target_grant_id TEXT REFERENCES billing_grants(id)",
          )
        }

        this.sql.exec(`
          CREATE INDEX IF NOT EXISTS billing_grants_quiz ON billing_grants(tenant_id,source_quiz_id);
          CREATE TABLE IF NOT EXISTS billing_licence_upgrade_intents (
            intent_id TEXT PRIMARY KEY REFERENCES billing_intents(id),
            base_grant_id TEXT NOT NULL REFERENCES billing_grants(id),
            provider TEXT NOT NULL CHECK(provider IN ('stripe','creem')),
            request_id TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','completed','cancelled'))
          );
          CREATE UNIQUE INDEX IF NOT EXISTS billing_licence_one_pending_upgrade
            ON billing_licence_upgrade_intents(base_grant_id) WHERE state='pending';
        `)
      })

      const financialColumns = this.sql
        .prepare("PRAGMA table_info(billing_financial_facts)")
        .all() as unknown as Array<{ name: string }>

      if (
        !financialColumns.some(
          (column) => column.name === "provider_environment",
        )
      ) {
        this.sql.exec(
          "ALTER TABLE billing_financial_facts ADD COLUMN provider_environment TEXT NOT NULL DEFAULT 'unknown'",
        )
      }

      if (path !== ":memory:" && process.platform !== "win32") {
        for (const file of [path, `${path}-wal`, `${path}-shm`]) {
          try {
            chmodSync(file, 0o600)
          } catch {
            /* WAL may not exist yet. */
          }
        }
      }
    } finally {
      if (prior !== null) {
        process.umask(prior)
      }
    }
  }
  transaction<T>(fn: () => T): T {
    this.sql.exec("BEGIN IMMEDIATE")

    try {
      const result = fn()
      this.sql.exec("COMMIT")
      this.notifyCommitted()

      return result
    } catch (error) {
      this.sql.exec("ROLLBACK")
      throw error
    }
  }
  notifyCommitted() {
    try {
      this.onCommitted?.()
    } catch {
      /* Telemetry never rolls back an accepted payment. */
    }
  }
  close() {
    this.sql.close()
  }
}
