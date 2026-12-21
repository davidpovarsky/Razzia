import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { spawn, execFileSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir, availableParallelism } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import {
  ActivityStore,
  type ActivityIngestReceipt,
} from "../../packages/socket/src/services/activity-store"
import type {
  ActivityEvent,
  ActivityFilters,
} from "../../packages/common/src/types/activity"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const script = fileURLToPath(import.meta.url)
const loader = join(root, "extensions/node_modules/tsx/dist/loader.mjs")
const iso = () => new Date().toISOString()
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex")
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b)

  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]
}
const stats = (values: number[]) => ({
  count: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  p99: percentile(values, 0.99),
  max: Math.max(...values),
  total: values.reduce((a, b) => a + b, 0),
})
function event(index: number): Omit<ActivityEvent, "sequence" | "receivedAt"> {
  const tenant = index % 2 === 0 ? "tql-lab-tenant-a" : "tql-lab-tenant-b"

  return {
    schemaVersion: 1,
    eventId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    name: "auth.login",
    occurredAt: iso(),
    source: "server",
    evidence: "server_confirmed",
    outcome: "success",
    tenantId: tenant,
    accountId: tenant,
    clientId: null,
    quizId: null,
    roomId: null,
    sessionId: null,
    correlationId: null,
    actorClass: "automated_test",
    environment: "test",
    appVersion: "tql-isolated-lab",
    mode: null,
    countryCode: null,
    countrySource: "unknown",
    device: "unknown",
    browser: "unknown",
    metadata: {},
    dedupKey: `isolated-occurrence-${index}`,
  }
}
const filters: ActivityFilters = {
  from: new Date(Date.now() - 3_600_000).toISOString(),
  to: new Date(Date.now() + 3_600_000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 200,
}
const countRows = (store: ActivityStore, table: string) => {
  const row = store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()
  assert(row, "The count query must return its aggregate row")

  return Number(row.n)
}
const logicalDigest = (store: ActivityStore) =>
  digest(
    JSON.stringify(
      store.db
        .prepare(
          "SELECT event_id,payload FROM activity_events ORDER BY event_id",
        )
        .all(),
    ),
  )
function assertIntegrity(store: ActivityStore) {
  assert.deepEqual(
    store.db
      .prepare("PRAGMA integrity_check")
      .all()
      .map((row) => row.integrity_check),
    ["ok"],
  )
}

function writer(path: string, count: number, readyFile: string) {
  assert.equal(process.env.TQL_MUTATION_ISOLATED, "1")
  assert.notEqual(process.env.NODE_ENV, "production")
  assert(dirname(path).startsWith(join(tmpdir(), "tql-activity-lab-")))
  assert(existsSync(join(dirname(path), "isolated-owned-marker")))
  const store = new ActivityStore(path, { maxPending: count + 10 })
  const enqueueMs: number[] = [],
    drainMs: number[] = []
  const before = process.resourceUsage()
  const started = performance.now()
  for (let i = 0; i < count; i += 1) {
    const at = performance.now()
    const receipt = store.enqueue(event(i))
    enqueueMs.push(performance.now() - at)
    assert.equal(receipt.accepted, true)
    assert.equal(receipt.duplicate, false)
  }
  for (let done = 0; done < (count * 3) / 4; done += 100) {
    const at = performance.now()
    assert.equal(store.drain(100), 100)
    drainMs.push(performance.now() - at)
  }
  const after = process.resourceUsage()
  const metrics = {
    accepted: count,
    persistedBeforeCrash: countRows(store, "activity_events"),
    pendingBeforeCrash: countRows(store, "activity_outbox"),
    enqueueMs: stats(enqueueMs),
    enqueueSamplesMs: enqueueMs,
    drainBatch100Ms: stats(drainMs),
    drainSamplesMs: drainMs,
    elapsedMs: performance.now() - started,
    resourceUsageDelta: {
      userCPUTimeMicroseconds: after.userCPUTime - before.userCPUTime,
      systemCPUTimeMicroseconds: after.systemCPUTime - before.systemCPUTime,
      maxRssKiB: after.maxRSS,
    },
    files: ["", "-wal", "-shm"].map((suffix) => ({
      suffix: suffix || "database",
      bytes: existsSync(path + suffix) ? statSync(path + suffix).size : null,
    })),
  }
  assert.equal(metrics.pendingBeforeCrash, count / 4)
  // Simulate abrupt interruption while a destructive write is uncommitted.
  // The owned child is killed after readiness; the real WAL must roll it back.
  store.db.exec("BEGIN IMMEDIATE")
  store.db
    .prepare(
      "DELETE FROM activity_outbox WHERE event_id IN (SELECT event_id FROM activity_outbox LIMIT 1)",
    )
    .run()
  writeFileSync(readyFile, `${JSON.stringify(metrics, null, 2)}\n`)
  process.stdout.write("TQL_READY\n")
  setInterval(() => {
    // Keep this intentionally uncommitted writer alive until the parent SIGKILL.
  }, 1000)
}

async function run(output: string, count: number) {
  assert.equal(
    process.env.TQL_MUTATION_ISOLATED,
    "1",
    "Explicit isolated environment required",
  )
  assert.notEqual(process.env.NODE_ENV, "production")
  assert(
    Number.isInteger(count) &&
      count >= 400 &&
      count <= 5000 &&
      count % 400 === 0,
  )
  const temporary = mkdtempSync(join(tmpdir(), "tql-activity-lab-"))
  writeFileSync(
    join(temporary, "isolated-owned-marker"),
    "Only this disposable lab owns this directory.\n",
  )
  mkdirSync(output, { recursive: true })
  const database = join(temporary, "activity.sqlite")
  const readyFile = join(temporary, "writer-receipt.json")
  const child = spawn(
    process.execPath,
    [
      "--import",
      loader,
      script,
      "--writer",
      database,
      String(count),
      readyFile,
    ],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    },
  )
  let childOutput = ""
  child.stderr.setEncoding("utf8")
  child.stderr.on("data", (data: string) => {
    childOutput += data
  })
  let active: ActivityStore | undefined = undefined
  const startedAt = iso()
  const receipt: Record<string, unknown> = {
    schemaVersion: 1,
    startedAt,
    candidate: {
      commit: execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
      imageDigest: null,
      configDigest: digest(
        JSON.stringify({
          count,
          journalMode: "WAL",
          synchronous: "FULL",
          maxPending: count + 10,
        }),
      ),
    },
    environment:
      "isolated GCP local disk / actual ActivityStore / disposable synthetic test records",
    workingTreeDirty: Boolean(
      execFileSync("git", ["status", "--porcelain"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
    ),
    harnessSha256: digest(readFileSync(script)),
    productionAcceptance: false,
    count,
    nodeVersion: process.version,
    availableParallelism: availableParallelism(),
    sourceSha256: digest(
      readFileSync(
        join(root, "packages/socket/src/services/activity-store.ts"),
      ),
    ),
    expected: {
      committedAcceptedEventsPreservedAfterSIGKILL: count,
      pendingBeforeCrash: count / 4,
      uncommittedDeleteRolledBack: true,
      tenantAEvents: count / 2,
      tenantBEvents: count / 2,
      emptyTenantScopeEvents: 0,
      duplicateReplaysCreateNoNewEvents: true,
      backupCopyHashMatches: true,
      restoredIntegrity: "ok",
      restoredLogicalDigestMatches: true,
    },
  }

  try {
    await new Promise<void>((resolveReady, reject) => {
      let stdout = ""
      const timer = setTimeout(
        () => reject(new Error("Owned writer readiness timed out")),
        60_000,
      )
      child.stdout.setEncoding("utf8")
      child.stdout.on("data", (data: string) => {
        stdout += data

        if (stdout.includes("TQL_READY")) {
          clearTimeout(timer)
          resolveReady()
        }
      })
      child.once("error", (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once("exit", (code, signal) => {
        clearTimeout(timer)

        if (!stdout.includes("TQL_READY")) {
          reject(
            new Error(
              `Owned writer exited early: ${code}/${signal}; ${childOutput}`,
            ),
          )
        }
      })
    })
    const writerReceipt: unknown = JSON.parse(readFileSync(readyFile, "utf8"))
    assert(
      writerReceipt !== null &&
        typeof writerReceipt === "object" &&
        !Array.isArray(writerReceipt),
      "The owned writer must produce an object receipt",
    )
    writeFileSync(
      join(output, "writer-receipt.json"),
      `${JSON.stringify(writerReceipt, null, 2)}\n`,
    )
    const recoveryStarted = performance.now()
    const stopped = new Promise<{ code: number | null; signal: string | null }>(
      (resolveExit) => {
        child.once("exit", (code, signal) => resolveExit({ code, signal }))
      },
    )
    assert.equal(child.kill("SIGKILL"), true)
    const exit = await stopped
    assert.equal(exit.signal, "SIGKILL")
    active = new ActivityStore(database, { maxPending: count + 10 })
    assertIntegrity(active)
    assert.equal(countRows(active, "activity_outbox"), count / 4)
    assert.equal(countRows(active, "activity_events"), (count * 3) / 4)
    for (let i = 0; i < count / 4; i += 100) {
      assert.equal(active.drain(100), 100)
    }
    assert.equal(countRows(active, "activity_outbox"), 0)
    assert.equal(countRows(active, "activity_events"), count)
    const crashRecoveryMs = performance.now() - recoveryStarted
    for (let i = 0; i < 200; i += 1) {
      assert.deepEqual(active.enqueue(event(i)), {
        accepted: true,
        duplicate: true,
        retryable: false,
        eventId: event(i).eventId,
      })
    }
    assert.equal(active.drain(500), 0)
    assert.equal(
      active.overview(filters, { tenants: ["tql-lab-tenant-a"] }).events,
      count / 2,
    )
    assert.equal(
      active.overview(filters, { tenants: ["tql-lab-tenant-b"] }).events,
      count / 2,
    )
    assert.equal(active.overview(filters, { tenants: [] }).events, 0)
    const originalLogicalDigest = logicalDigest(active)
    const snapshot = join(temporary, "backup.sqlite")
    const backupStarted = performance.now()
    active.db.exec(`VACUUM INTO '${snapshot.replaceAll("'", "''")}'`)
    const backupMs = performance.now() - backupStarted
    const backupSha256 = digest(readFileSync(snapshot))
    active.close()
    active = undefined
    const restoreStarted = performance.now()
    const restored = join(temporary, "restored", "activity.sqlite")
    mkdirSync(dirname(restored), { mode: 0o700 })
    copyFileSync(snapshot, restored)
    assert.equal(digest(readFileSync(restored)), backupSha256)
    active = new ActivityStore(restored)
    assertIntegrity(active)
    assert.equal(countRows(active, "activity_events"), count)
    assert.equal(logicalDigest(active), originalLogicalDigest)
    const restoreMs = performance.now() - restoreStarted

    // Actual second SQLite connection locks this isolated database.
    const blocker = new DatabaseSync(restored)
    let lockedReceipt: ActivityIngestReceipt | undefined = undefined
    const lockedAt = performance.now()

    try {
      blocker.exec("BEGIN IMMEDIATE")
      lockedReceipt = active.enqueue(event(count))
      assert.equal(lockedReceipt.accepted, false)
      assert.equal(lockedReceipt.retryable, true)
      assert.equal(lockedReceipt.reason, "storage_unavailable")
    } finally {
      blocker.exec("ROLLBACK")
      blocker.close()
    }

    const lockRejectionMs = performance.now() - lockedAt
    assert.equal(active.enqueue(event(count)).accepted, true)
    assert.equal(active.drain(100), 1)
    assert.equal(countRows(active, "activity_events"), count + 1)
    assertIntegrity(active)
    Object.assign(receipt, {
      status: "PASS",
      completedAt: iso(),
      childExit: exit,
      writer: {
        ...writerReceipt,
        enqueueSamplesMs: undefined,
        drainSamplesMs: undefined,
      },
      crashRecoveryMs,
      acceptedEventsLost: 0,
      unexpectedDuplicateRows: 0,
      tenantIsolation: { a: count / 2, b: count / 2, emptyScope: 0 },
      backup: {
        method: "SQLite VACUUM INTO; file copy into separate directory",
        backupMs,
        sha256: backupSha256,
        bytes: statSync(snapshot).size,
      },
      restore: {
        integrity: "ok",
        logicalDigest: originalLogicalDigest,
        durationMs: restoreMs,
        acceptedEventsLost: 0,
        copiedFileHashMatched: true,
      },
      lockRecovery: {
        rejection: lockedReceipt,
        lockRejectionMs,
        retryPersistedOnce: true,
      },
      limitations: [
        "Bounded local monitoring-store probe; not a game/HTTP/Socket.IO/provider capacity measurement",
        "Separate-directory SQLite snapshot; not an encrypted production backup or separate-host restore",
        "Recovery durations exclude service deployment, traffic reconnection and other production dependencies",
        "No production data, network calls, customer notifications or provider charges",
      ],
    })
  } catch (error) {
    Object.assign(receipt, {
      status: "FAIL",
      completedAt: iso(),
      error: error instanceof Error ? error.message : String(error),
    })
    process.exitCode = 1
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL")
    }

    active?.close()
    writeFileSync(
      join(output, "activity-store-lab.json"),
      `${JSON.stringify(receipt, null, 2)}\n`,
    )
    writeFileSync(
      join(output, "owned-child-stderr.log"),
      childOutput || "No child stderr.\n",
    )
    rmSync(temporary, { recursive: true, force: true })
  }

  console.log(JSON.stringify(receipt, null, 2))
}

if (process.argv[2] === "--writer") {
  writer(process.argv[3], Number(process.argv[4]), process.argv[5])
} else {
  assert.equal(process.argv[2], "--output-dir")
  await run(resolve(process.argv[3]), Number(process.argv[4] ?? 2000))
}
