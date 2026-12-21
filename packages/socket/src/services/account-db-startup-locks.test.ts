import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { sign } from "hono/jwt"
import { SESSION_ROLES } from "@razzia/common/constants"
import { recoverStartupOwnerJournals } from "@razzia/extensions/server/storage/startup-recovery"
import { accounts } from "../api/routes/accounts"
import { createActivityRouter } from "../api/activity"
import { jwtSecret } from "../env"
import { activeAccount, isAccountSessionValid } from "./account-auth"
import {
  closeAccountDb,
  getAccountDb,
  readStartupOwnerSnapshot,
} from "./account-db"

let directory = ""
let owner = ""

beforeEach(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-account-startup-locks-"))
  owner = randomUUID()
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("RESEND_API_KEY", "test-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "auth@example.invalid")
  getAccountDb()
    .prepare(
      "INSERT INTO accounts(id,email,salt,hash,created_at,verified_at) VALUES(?,?,?,?,?,?)",
    )
    .run(owner, "existing@example.invalid", "synthetic", "synthetic", 1, 1)
  closeAccountDb()
})

afterEach(() => {
  closeAccountDb()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

// A distinct process is essential: a same-process connection cannot establish
// that SQLite's cross-process locks survived a raw file open/read/close.
function externalFixture(
  operation: "create" | "revoke",
  id: string,
  sid: string,
) {
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { DatabaseSync } from 'node:sqlite';
const [path, operation, id, sid] = process.argv.slice(1);
const db = new DatabaseSync(path, { timeout: 3000 });
try {
  db.exec('BEGIN IMMEDIATE');
  if (operation === 'create') {
    db.prepare('INSERT INTO accounts(id,email,salt,hash,created_at,verified_at) VALUES(?,?,?,?,?,?)')
      .run(id, id+'@example.invalid', 'synthetic', 'synthetic', Date.now(), Date.now());
    db.prepare('INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)')
      .run(sid, id, Date.now()+600000);
  } else {
    db.prepare('DELETE FROM sessions WHERE id=? AND user_id=?').run(sid, id);
    db.prepare('UPDATE accounts SET disabled=1 WHERE id=?').run(id);
  }
  db.exec('COMMIT');
} catch (error) { db.exec('ROLLBACK'); throw error; }
finally { db.close(); }`,
      join(directory, "tadazz-accounts.sqlite"),
      operation,
      id,
      sid,
    ],
    { encoding: "utf8", timeout: 10000, maxBuffer: 8192 },
  )
  expect(child.error).toBeUndefined()
  expect(child.status).toBe(0)
}

function sidecarIdentities() {
  return ["-wal", "-shm"].map((suffix) => {
    const stat = statSync(join(directory, `tadazz-accounts.sqlite${suffix}`))

    return [stat.dev, stat.ino]
  })
}

describe("startup owner snapshots preserve live account database locks", () => {
  it("retains both fresh owner snapshots and guarded recovery before opening the live database", () => {
    const first = readStartupOwnerSnapshot()
    expect(first.ownerIds).toEqual([owner])
    first.assertUnchanged()
    const second = readStartupOwnerSnapshot()
    expect(second.ownerIds).toEqual(first.ownerIds)
    recoverStartupOwnerJournals(second)
    expect(activeAccount(owner)?.id).toBe(owner)
  })

  it("rejects a live raw snapshot and observes external revocation immediately in both authenticated APIs", async () => {
    recoverStartupOwnerJournals(readStartupOwnerSnapshot())
    const db = getAccountDb()
    const existing = db.prepare("SELECT * FROM accounts WHERE id=?").get(owner)
    const sidecars = sidecarIdentities()
    expect(() => readStartupOwnerSnapshot()).toThrow(
      "Startup owner snapshot requires an unopened account database",
    )

    const id = randomUUID(),
      sid = randomUUID()
    externalFixture("create", id, sid)
    expect(sidecarIdentities()).toEqual(sidecars)
    expect(isAccountSessionValid(id, sid)).toBe(true)
    const now = Math.floor(Date.now() / 1000)
    const token = await sign(
      { sub: id, sid, role: SESSION_ROLES.MANAGER, iat: now, exp: now + 600 },
      jwtSecret,
      "HS256",
    )
    const app = new Hono().route("/accounts", accounts).route(
      "/activity",
      createActivityRouter({
        enabled: () => true,
        adminEnvironment: () => ({ TADAZZ_ACTIVITY_ADMINS: id }),
      }),
    )
    const headers = { Authorization: `Bearer ${token}` }
    for (const path of ["/accounts/me", "/activity/capabilities"]) {
      expect((await app.request(path, { headers })).status).toBe(200)
    }

    externalFixture("revoke", id, sid)
    expect(sidecarIdentities()).toEqual(sidecars)
    expect(isAccountSessionValid(id, sid)).toBe(false)
    expect(activeAccount(id)).toBeNull()
    for (const path of ["/accounts/me", "/activity/capabilities"]) {
      expect((await app.request(path, { headers })).status).toBe(401)
    }
    expect(db.prepare("SELECT * FROM accounts WHERE id=?").get(owner)).toEqual(
      existing,
    )
  })
})
