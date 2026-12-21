import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it, vi } from "vitest"
import { getBilling, withPendingCheckoutDeletionGuard } from "./billing"

function competingWriter(path: string) {
  const other = new DatabaseSync(path, { timeout: 1 })
  let acquired = false
  let failure: unknown = undefined

  try {
    try {
      other.exec("BEGIN IMMEDIATE")
      acquired = true
    } catch (error) {
      failure = error
    }

    return {
      acquired,
      sqliteCode:
        typeof failure === "object" && failure !== null && "errcode" in failure
          ? failure.errcode
          : null,
      message: failure instanceof Error ? failure.message.slice(0, 160) : null,
    }
  } finally {
    // A broken guard may unexpectedly permit this writer. Release that
    // transaction as well, so the negative does not replace the original error.
    try {
      if (acquired) {
        other.exec("ROLLBACK")
      }
    } finally {
      other.close()
    }
  }
}

function afterReleaseWriter(path: string) {
  const other = new DatabaseSync(path, { timeout: 1 })
  let acquired = false

  try {
    other.exec("BEGIN IMMEDIATE")
    acquired = true
    other.exec("COMMIT")
    acquired = false

    return true
  } finally {
    try {
      if (acquired) {
        other.exec("ROLLBACK")
      }
    } finally {
      other.close()
    }
  }
}

function inPrivateConfig(task: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tql-pending-delete-"))
  const config = process.env.CONFIG_PATH
  const enabled = process.env.TADAZZ_BILLING_ENABLED
  vi.stubEnv("CONFIG_PATH", root)
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "false")

  try {
    task(root)
  } finally {
    vi.stubEnv("CONFIG_PATH", config)
    vi.stubEnv("TADAZZ_BILLING_ENABLED", enabled)
    rmSync(root, { recursive: true, force: true })
  }
}

const originalIntentsSchema = `CREATE TABLE billing_intents (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, plan_json TEXT NOT NULL,
  price_id TEXT NOT NULL, currency TEXT NOT NULL, game_id TEXT,
  transaction_id TEXT UNIQUE, created_at INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0)`

function historicalSnapshot(sql: DatabaseSync) {
  return {
    schema: sql
      .prepare(
        "SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name",
      )
      .all(),
    columns: sql.prepare("PRAGMA table_info(billing_intents)").all(),
    rows: sql.prepare("SELECT * FROM billing_intents ORDER BY id").all(),
    schemaVersion: sql.prepare("PRAGMA schema_version").get(),
    userVersion: sql.prepare("PRAGMA user_version").get(),
  }
}

function createHistoricalDatabase(path: string) {
  const setup = new DatabaseSync(path)

  try {
    setup.exec(originalIntentsSchema)
    setup
      .prepare(
        "INSERT INTO billing_intents (id,tenant_id,plan_json,price_id,currency,game_id,transaction_id,created_at,completed) VALUES (?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "old-intent",
        "historical-owner",
        JSON.stringify({ id: "historical-single" }),
        "historical-price",
        "GBP",
        null,
        "historical-transaction",
        1,
        0,
      )

    return historicalSnapshot(setup)
  } finally {
    setup.close()
  }
}

describe("Pending checkout deletion — actual SQLite lock compatibility", () => {
  it("TQL-02-DELETE-INITIAL-STORE-LOCK", () => {
    inPrivateConfig((root) => {
      const path = join(root, "tadazz-billing.sqlite")
      const saved = join(root, "saved-quiz.json")
      writeFileSync(saved, JSON.stringify({ id: "saved-first-store" }), {
        flag: "wx",
      })
      expect(existsSync(path)).toBe(false)
      const lockObservation: {
        during: ReturnType<typeof competingWriter> | undefined
      } = { during: undefined }
      let removals = 0

      withPendingCheckoutDeletionGuard(
        "tenant-first",
        "saved-first-store",
        () => {
          lockObservation.during = competingWriter(path)
          unlinkSync(saved)
          removals += 1
        },
      )
      const { during } = lockObservation
      const availableAfter = afterReleaseWriter(path)
      const inspect = new DatabaseSync(path, { readOnly: true })

      try {
        const tables = inspect
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
          )
          .all()
        console.info(
          "TQL_PENDING_DELETE_LOCK_OBSERVATION",
          JSON.stringify({
            scenario: "TQL-02-DELETE-INITIAL-STORE-LOCK",
            databaseCreated: existsSync(path),
            during,
            availableAfter,
            removals,
            savedExists: existsSync(saved),
            tableCount: tables.length,
            billingDisabled: getBilling() === null,
          }),
        )
        expect(during).toMatchObject({ acquired: false, sqliteCode: 5 })
        expect(during?.message).toMatch(/database is locked/u)
        expect(availableAfter).toBe(true)
        expect(removals).toBe(1)
        expect(existsSync(saved)).toBe(false)
        expect(tables).toEqual([])
        expect(getBilling()).toBeNull()
      } finally {
        inspect.close()
      }
    })
  })

  it("TQL-02-DELETE-HISTORICAL-SCHEMA", () => {
    inPrivateConfig((root) => {
      const path = join(root, "tadazz-billing.sqlite")
      const directory = join(root, "tenants", "historical-owner", "quizz")
      mkdirSync(directory, { recursive: true })
      const saved = join(directory, "saved-historical.json")
      writeFileSync(saved, JSON.stringify({ id: "saved-historical" }), {
        flag: "wx",
      })
      const savedBefore = readFileSync(saved)
      const before = createHistoricalDatabase(path)
      const lockObservation: {
        during: ReturnType<typeof competingWriter> | undefined
      } = { during: undefined }
      let removals = 0
      withPendingCheckoutDeletionGuard(
        "historical-owner",
        "saved-historical",
        () => {
          lockObservation.during = competingWriter(path)
          expect(readFileSync(saved)).toEqual(savedBefore)
          unlinkSync(saved)
          removals += 1
        },
      )
      const { during } = lockObservation
      const availableAfter = afterReleaseWriter(path)
      const inspect = new DatabaseSync(path, { readOnly: true })

      try {
        const after = historicalSnapshot(inspect)
        console.info(
          "TQL_PENDING_DELETE_LOCK_OBSERVATION",
          JSON.stringify({
            scenario: "TQL-02-DELETE-HISTORICAL-SCHEMA",
            during,
            availableAfter,
            removals,
            savedExists: existsSync(saved),
            historicalRows: after.rows.length,
            sourceColumnPresent: after.columns.some(
              (column) => column.name === "source_quiz_id",
            ),
            schemaAndRowsUnchanged:
              JSON.stringify(after) === JSON.stringify(before),
            billingDisabled: getBilling() === null,
          }),
        )
        expect(during).toMatchObject({ acquired: false, sqliteCode: 5 })
        expect(during?.message).toMatch(/database is locked/u)
        expect(availableAfter).toBe(true)
        expect(removals).toBe(1)
        expect(existsSync(saved)).toBe(false)
        expect(after).toEqual(before)
        expect(after.rows).toHaveLength(1)
        expect(
          after.columns.some((column) => column.name === "source_quiz_id"),
        ).toBe(false)
        expect(getBilling()).toBeNull()
      } finally {
        inspect.close()
      }
    })
  })
})
