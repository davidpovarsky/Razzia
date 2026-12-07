import assert from "node:assert/strict"
import { lstatSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { request, type FullConfig } from "@playwright/test"
import { MANAGER_PASSWORD } from "./constants"

const allowedOrigins = new Set([
  "http://127.0.0.1:3170",
  "http://127.0.0.1:3190",
])

function fixtureRoot() {
  assert.equal(process.env.TADAZZ_REMOTE_QA, "1")
  const root = resolve(process.env.TADAZZ_CLEANUP_TEST_CONFIG ?? "")
  assert.equal(dirname(root), resolve(tmpdir()))
  assert.match(basename(root), /^tadazz-(cleanup-theme|ui-fidelity)-/u)
  const stat = lstatSync(root)
  assert(stat.isDirectory() && !stat.isSymbolicLink())

  return root
}

function managerSession(value: unknown) {
  assert(value !== null && typeof value === "object" && !Array.isArray(value))
  const record = value as Record<string, unknown>
  assert.equal(record.role, "manager")
  assert(typeof record.token === "string" && record.token.length > 32)
  assert(typeof record.expiresAt === "number")
  assert(record.expiresAt * 1000 > Date.now() + 60_000)

  return { token: record.token, expiresAt: record.expiresAt, role: "manager" }
}

/** Reuse a real login for game scenarios; the application's attempt limit stays intact. */
export default async function seedLegacyManager(config: FullConfig) {
  const origins = new Set(config.projects.map((project) => project.use.baseURL))
  assert.equal(origins.size, 1)
  const origin = config.projects[0]?.use.baseURL
  assert(typeof origin === "string" && allowedOrigins.has(origin))
  const root = fixtureRoot()
  const api = await request.newContext({ baseURL: origin, timeout: 20_000 })

  try {
    const mode = await api.get("/api/auth/mode")
    assert.equal(mode.status(), 200)
    const actualMode: unknown = await mode.json()
    assert.deepEqual(actualMode, {
      accountsEnabled: false,
      socialProviders: [],
    })
    const login = await api.post("/api/auth/manager", {
      data: { password: MANAGER_PASSWORD },
    })
    assert.equal(login.status(), 200)
    const body: unknown = await login.json()
    const session = managerSession(body)
    writeFileSync(
      join(root, "legacy-manager-fixture.json"),
      JSON.stringify({ ...session, origin }),
      { mode: 0o600 },
    )
    writeFileSync(
      join(root, "legacy-manager-fixture.receipt.json"),
      JSON.stringify({
        origin,
        observedAt: new Date().toISOString(),
        authentication: "POST /api/auth/manager",
        status: login.status(),
        role: session.role,
        loginRequests: 1,
        production: false,
        rateLimitUnchanged: true,
      }),
      { mode: 0o600 },
    )
  } finally {
    await api.dispose()
  }
}

export function readSeededLegacyManagerToken() {
  const file = join(fixtureRoot(), "legacy-manager-fixture.json")
  const stat = lstatSync(file)
  assert(stat.isFile() && !stat.isSymbolicLink())
  assert.equal(stat.mode & 0o777, 0o600)
  const value: unknown = JSON.parse(readFileSync(file, "utf8"))

  return managerSession(value).token
}
