import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { accounts } from "./accounts"
import { auth } from "./auth"
import { closeAccountDb, getAccountDb } from "../../services/account-db"

let directory = ""
const router = new Hono().route("/accounts", accounts).route("/auth", auth)

function request(
  path: string,
  body: BodyInit,
  headers: Record<string, string> = {},
) {
  return router.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  })
}

beforeAll(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-auth-admission-"))
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv(
    "JWT_SECRET",
    "admission-fixture-secret-with-at-least-32-characters",
  )
  vi.stubEnv("RESEND_API_KEY", "fixture-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "test@example.invalid")
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("No provider call expected"))),
  )
})

beforeEach(() => {
  getAccountDb().prepare("DELETE FROM limits").run()
})

afterAll(() => {
  closeAccountDb()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(directory, { recursive: true, force: true })
})

describe("authentication request envelopes", () => {
  it.each([
    "/accounts/register",
    "/accounts/login",
    "/accounts/verify",
    "/accounts/resend",
    "/accounts/forgot",
    "/accounts/reset",
    "/auth/session",
    "/auth/manager",
    "/auth/logout",
  ])("rejects oversized %s bodies before account/token work", async (path) => {
    const response = await request(
      path,
      JSON.stringify({
        email: "bounded-auth@example.invalid",
        password: "Synthetic-long-password-2026",
        code: "123456",
        padding: "x".repeat(16_384),
      }),
    )

    expect(response.status).toBe(413)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(
      getAccountDb().prepare("SELECT count(*) AS count FROM limits").get(),
    ).toMatchObject({ count: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("bounds streamed JSON without Content-Length", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"padding":"'))
        controller.enqueue(new Uint8Array(16_384).fill(120))
        controller.enqueue(new TextEncoder().encode('"}'))
        controller.close()
      },
    })
    const response = await request("/accounts/reset", body)

    expect(response.status).toBe(413)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("rejects oversized declared lengths before consuming credentials", async () => {
    const response = await request("/accounts/login", "{}", {
      "Content-Length": "16385",
    })

    expect(response.status).toBe(413)
  })

  it("lets an exact-boundary envelope reach normal schema validation", async () => {
    const body = JSON.stringify({ padding: "x".repeat(16_384 - 14) })
    expect(Buffer.byteLength(body)).toBe(16_384)

    expect((await request("/accounts/login", body)).status).toBe(400)
  })

  it("preserves 1000 player sessions when aggregate owner budgets are exhausted", async () => {
    const budget = getAccountDb().prepare(
      "INSERT INTO limits(key,period_at,attempts) VALUES(?,?,?)",
    )
    budget.run("registration:global", Date.now(), 1_000)
    budget.run("login:global", Date.now(), 10_000)
    budget.run("social-start:global", Date.now(), 5_000)
    const sessions = await Promise.all(
      Array.from({ length: 1_000 }, () =>
        Promise.resolve(request("/auth/session", "{}")),
      ),
    )
    expect(sessions.every((response) => response.status === 200)).toBe(true)
    const payloads = await Promise.all(
      sessions.map(
        (response) =>
          response.json() as Promise<{
            role: string
            clientId: string
            token: string
          }>,
      ),
    )

    expect(payloads.every((payload) => payload.role === "player")).toBe(true)
    expect(new Set(payloads.map((payload) => payload.clientId)).size).toBe(
      1_000,
    )
    const [first] = payloads
    const refreshed = await request(
      "/auth/session",
      JSON.stringify({ token: first.token }),
    )

    expect(refreshed.status).toBe(200)
    expect(await refreshed.json()).toMatchObject({
      token: first.token,
      clientId: first.clientId,
      role: "player",
    })
  }, 20_000)
})
