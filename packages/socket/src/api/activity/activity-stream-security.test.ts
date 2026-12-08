import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SESSION_ROLES } from "@razzia/common/constants"
import { ActivityStore } from "../../services/activity-store"
import { closeAccountDb, getAccountDb } from "../../services/account-db"
import { revokeAccountSession } from "../../services/account-auth"
import { mintToken, verifyToken } from "../../services/auth"
import { createActivityRouter } from "./index"
let directory = "",
  store: ActivityStore | undefined = undefined,
  accountId = "",
  token = "",
  sid = ""
const readers: Array<ReadableStreamDefaultReader<Uint8Array>> = []
const decode = (value?: Uint8Array) => new TextDecoder().decode(value)
beforeEach(async () => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "activity-stream-security-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  accountId = randomUUID()
  vi.stubEnv("TADAZZ_ACTIVITY_ADMINS", accountId)
  vi.stubEnv("TADAZZ_ACTIVITY_GLOBAL_ADMINS", "")
  vi.stubEnv("TADAZZ_ACTIVITY_ADMIN_TENANTS", "{}")
  getAccountDb()
    .prepare(
      "INSERT INTO accounts(id,email,salt,hash,created_at,verified_at) VALUES(?,?,?,?,?,?)",
    )
    .run(
      accountId,
      `${accountId}@example.invalid`,
      "synthetic-salt",
      "synthetic-hash",
      Date.now(),
      Date.now(),
    )
  const session = await mintToken(accountId, SESSION_ROLES.MANAGER)
  ;({ token } = session)
  sid = (await verifyToken(token)).sid!
  store = new ActivityStore(join(directory, "activity.sqlite"))
})
afterEach(async () => {
  for (const reader of readers.splice(0)) {
    await reader.cancel().catch(() => undefined)
  }
  fixtureStore().close()
  closeAccountDb()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})
function seed(
  tenantId = accountId,
  count = 1,
  occurredAt = new Date(Date.now() - 1000).toISOString(),
) {
  const ids: string[] = []
  for (let i = 0; i < count; i += 1) {
    const eventId = randomUUID()
    ids.push(eventId)
    const receipt = fixtureStore().enqueue({
      schemaVersion: 1,
      eventId,
      name: "auth.login",
      occurredAt,
      source: "server",
      evidence: "server_confirmed",
      outcome: "success",
      tenantId,
      accountId: tenantId,
      clientId: null,
      quizId: null,
      roomId: null,
      sessionId: null,
      correlationId: null,
      actorClass: "customer",
      environment: "test",
      appVersion: "integration-fixture",
      mode: null,
      countryCode: null,
      countrySource: "unknown",
      device: "unknown",
      browser: "unknown",
      metadata: {},
    })
    expect(receipt.accepted).toBe(true)
  }
  fixtureStore().drain(500)

  return ids
}
function app() {
  return createActivityRouter({ store: () => fixtureStore() })
}
const headers = () => ({ Authorization: `Bearer ${token}` })
async function open(router = app(), after = 0, query = "") {
  const response = await router.request(`/stream?after=${after}${query}`, {
    headers: headers(),
  })
  expect(response.status).toBe(200)
  const reader = response.body!.getReader()
  readers.push(reader)

  return reader
}
describe("live activity authorization and replay across real account sessions", () => {
  it("tails newly persisted events beyond the opening timestamp when no upper bound is supplied", async () => {
    const reader = await open()
    expect(decode((await reader.read()).value)).toContain("event: heartbeat")
    await new Promise((resolve) => {
      setTimeout(resolve, 10)
    })
    const [id] = seed(accountId, 1, new Date().toISOString())
    expect(decode((await reader.read()).value)).toContain(id)
  }, 5000)
  it("preserves an explicit historical upper bound instead of streaming later activity", async () => {
    const [included] = seed(
      accountId,
      1,
      new Date(Date.now() - 2000).toISOString(),
    )
    const [excluded] = seed(accountId, 1, new Date().toISOString())
    const reader = await open(
      app(),
      0,
      `&to=${encodeURIComponent(new Date(Date.now() - 1000).toISOString())}`,
    )
    const event = decode((await reader.read()).value)
    expect(event).toContain(included)
    expect(event).not.toContain(excluded)
    expect(decode((await reader.read()).value)).toContain("event: heartbeat")
  })
  it.each([
    "logout",
    "account-disabled",
    "admin-removed",
    "scope-changed",
    "feature-disabled",
  ] as const)(
    "closes an established stream before another event after %s",
    async (reason) => {
      seed()
      const router = app(),
        reader = await open(router)
      expect(decode((await reader.read()).value)).toContain("event: activity")
      expect(decode((await reader.read()).value)).toContain("event: heartbeat")

      if (reason === "logout") {
        revokeAccountSession(sid)
      }

      if (reason === "account-disabled") {
        getAccountDb()
          .prepare("UPDATE accounts SET disabled=1 WHERE id=?")
          .run(accountId)
      }

      if (reason === "admin-removed") {
        vi.stubEnv("TADAZZ_ACTIVITY_ADMINS", "")
      }

      if (reason === "scope-changed") {
        vi.stubEnv(
          "TADAZZ_ACTIVITY_ADMIN_TENANTS",
          JSON.stringify({ [accountId]: ["different-tenant"] }),
        )
      }

      if (reason === "feature-disabled") {
        vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "false")
      }

      seed()
      expect(await reader.read()).toEqual({ value: undefined, done: true })
      const reconnect = await router.request("/stream?after=1", {
        headers: headers(),
      })

      if (reason === "scope-changed") {
        // A fresh, separately audited request may use only the newly granted scope.
        const next = reconnect.body!.getReader()
        readers.push(next)
        expect(decode((await next.read()).value)).toContain("event: heartbeat")
      } else {
        expect(reconnect.status).toBe(
          (() => {
            if (reason === "logout" || reason === "account-disabled") {
              return 401
            }

            if (reason === "feature-disabled") {
              return 503
            }

            return 403
          })(),
        )
      }
    },
    5000,
  )
  it("revalidates a buffered batch when an administrator is revoked between emitted records", async () => {
    seed(accountId, 4)
    let checks = 0
    const router = createActivityRouter({
      store: () => fixtureStore(),
      isAccountActive: () => {
        checks += 1

        return checks <= 4
      },
    })
    const reader = await open(router)
    let text = ""
    for (;;) {
      const chunk = await reader.read()

      if (chunk.done) {
        break
      }

      text += decode(chunk.value)
    }
    // Middleware, poll and each emission all validate the account. This closes
    // during the batch instead of waiting for the two-second polling interval.
    expect(text.match(/event: activity/gu) ?? []).toHaveLength(2)
    expect(text).not.toContain("event: heartbeat")
  })
  it("reconnects at a durable cursor across store restart without replaying another tenant or prior records", async () => {
    seed("other-tenant", 3)
    seed(accountId, 203)
    const router = app(),
      first = await open(router)
    const ids: number[] = []
    for (let i = 0; i < 200; i += 1) {
      const text = decode((await first.read()).value)
      expect(text).not.toContain("other-tenant")
      const match = /^id: (\d+)/mu.exec(text)
      expect(match).not.toBeNull()
      ids.push(Number(match![1]))
    }
    expect(decode((await first.read()).value)).toContain("event: heartbeat")
    await first.cancel()
    fixtureStore().close()
    store = new ActivityStore(join(directory, "activity.sqlite"))
    const second = await open(router, ids.at(-1))
    for (let i = 0; i < 3; i += 1) {
      const text = decode((await second.read()).value)
      expect(text).not.toContain("other-tenant")
      ids.push(Number(/^id: (\d+)/mu.exec(text)![1]))
    }
    expect(new Set(ids).size).toBe(203)
    expect(ids[0]).toBe(4)
    expect(ids.at(-1)).toBe(206)
    expect(decode((await second.read()).value)).toContain("event: heartbeat")
  })
})

function fixtureStore(): ActivityStore {
  if (store === undefined) {
    throw new Error("Test fixture has not been initialized")
  }

  return store
}
