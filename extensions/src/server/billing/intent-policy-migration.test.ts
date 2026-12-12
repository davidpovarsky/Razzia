import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { BillingDatabase } from "./database"

interface Connection {
  close: () => void
}

interface Owned {
  raw: () => DatabaseSync
  current: () => BillingDatabase
  close: (connection: Connection) => void
}

function withDatabaseFile(run: (owned: Owned) => void) {
  const directory = mkdtempSync(join(tmpdir(), "tql-policy-migration-"))
  const path = join(directory, "billing.sqlite")
  const connections = new Set<Connection>()
  const failures: unknown[] = []

  try {
    run({
      raw: () => {
        const connection = new DatabaseSync(path)
        connections.add(connection)

        return connection
      },
      current: () => {
        const connection = new BillingDatabase(path)
        connections.add(connection)

        return connection
      },
      close: (connection) => {
        connection.close()
        connections.delete(connection)
      },
    })
  } catch (error) {
    failures.push(error)
  } finally {
    for (const connection of connections) {
      try {
        connection.close()
      } catch (error) {
        failures.push(error)
      }
    }

    try {
      rmSync(directory, { recursive: true, force: true })
    } catch (error) {
      failures.push(error)
    }
  }

  if (failures.length) {
    throw new AggregateError(
      failures,
      "Original migration assertion and owned cleanup failures",
    )
  }
}

beforeEach(() => {
  vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", "30")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("Intent policy migration — nullable storage without historical classification", () => {
  it("TQL-02-POLICY-MIGRATION-NULL", () => {
    withDatabaseFile((owned) => {
      const legacy = owned.raw()

      // Exact pre-C2 billing_intents columns after the existing source_quiz_id migration.
      legacy.exec(`CREATE TABLE billing_intents (
        id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, plan_json TEXT NOT NULL,
        price_id TEXT NOT NULL, currency TEXT NOT NULL, game_id TEXT,
        transaction_id TEXT UNIQUE, created_at INTEGER NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0, source_quiz_id TEXT)`)
      const insert = legacy.prepare(
        "INSERT INTO billing_intents(id,tenant_id,plan_json,price_id,currency,game_id,transaction_id,created_at,completed,source_quiz_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
      )

      insert.run(
        "synthetic-old-a",
        "owner-a",
        '{"id":"single-20","version":1}',
        "price-original-a",
        "GBP",
        null,
        "transaction-original-a",
        1000,
        0,
        "quiz-original-a",
      )
      insert.run(
        "synthetic-old-b",
        "owner-b",
        '{"id":"single-50","version":1}',
        "price-original-b",
        "USD",
        null,
        "transaction-original-b",
        2000,
        1,
        null,
      )
      const oldColumns =
        "id,tenant_id,plan_json,price_id,currency,game_id,transaction_id,created_at,completed,source_quiz_id"
      const before = legacy
        .prepare(`SELECT ${oldColumns} FROM billing_intents ORDER BY id`)
        .all()
      owned.close(legacy)
      const migrated = owned.current()
      const column = z
        .array(
          z.object({
            name: z.string(),
            type: z.string(),
            notnull: z.number(),
            dflt_value: z.unknown(),
          }),
        )
        .parse(migrated.sql.prepare("PRAGMA table_info(billing_intents)").all())
        .find((row) => row.name === "unique_participants")

      expect(
        column,
        "Migration must be nullable with no inferred policy default",
      ).toEqual({
        name: "unique_participants",
        type: "INTEGER",
        notnull: 0,
        dflt_value: null,
      })
      expect(
        migrated.sql
          .prepare(`SELECT ${oldColumns} FROM billing_intents ORDER BY id`)
          .all(),
      ).toEqual(before)
      const after = migrated.sql
        .prepare("SELECT * FROM billing_intents ORDER BY id")
        .all()

      expect(after).toEqual(
        before.map((row) => ({ ...row, unique_participants: null })),
      )
      expect(
        migrated.sql.prepare("SELECT * FROM billing_grants").all(),
      ).toEqual([])
      owned.close(migrated)
      const reopened = owned.current()

      expect(
        reopened.sql.prepare("SELECT * FROM billing_intents ORDER BY id").all(),
      ).toEqual(after)
      expect(
        reopened.sql.prepare("SELECT * FROM billing_grants").all(),
      ).toEqual([])
      console.info(
        "TQL_INTENT_POLICY_OBSERVATION",
        JSON.stringify({
          id: "TQL-02-POLICY-MIGRATION-NULL",
          originalRows: 2,
          migratedNullRows: 2,
          previousColumnsPreserved: true,
          reopenUnchanged: true,
          historicalClassification: "NOT_PERFORMED",
        }),
      )
    })
  })

  it("TQL-02-POLICY-MIGRATION-DOMAIN", () => {
    withDatabaseFile((owned) => {
      const billing = owned.current()
      const insert = billing.sql.prepare(
        "INSERT INTO billing_intents(id,tenant_id,plan_json,price_id,currency,created_at,unique_participants) VALUES (?,?,?,?,?,?,?)",
      )

      insert.run(
        "explicit-zero",
        "synthetic-owner",
        "{}",
        "synthetic-price",
        "GBP",
        1,
        0,
      )
      insert.run(
        "explicit-one",
        "synthetic-owner",
        "{}",
        "synthetic-price",
        "GBP",
        2,
        1,
      )
      insert.run(
        "unknown-null",
        "synthetic-owner",
        "{}",
        "synthetic-price",
        "GBP",
        3,
        null,
      )
      const before = billing.sql
        .prepare(
          "SELECT id,unique_participants FROM billing_intents ORDER BY id",
        )
        .all()

      expect(before).toEqual([
        { id: "explicit-one", unique_participants: 1 },
        { id: "explicit-zero", unique_participants: 0 },
        { id: "unknown-null", unique_participants: null },
      ])
      expect(() =>
        insert.run(
          "invalid-two",
          "synthetic-owner",
          "{}",
          "synthetic-price",
          "GBP",
          4,
          2,
        ),
      ).toThrow(/CHECK constraint failed/u)
      expect(() =>
        insert.run(
          "invalid-negative",
          "synthetic-owner",
          "{}",
          "synthetic-price",
          "GBP",
          5,
          -1,
        ),
      ).toThrow(/CHECK constraint failed/u)
      expect(
        billing.sql
          .prepare(
            "SELECT id,unique_participants FROM billing_intents ORDER BY id",
          )
          .all(),
      ).toEqual(before)
    })
  })
})
