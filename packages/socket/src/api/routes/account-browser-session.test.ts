import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { accounts } from "./accounts"
import { auth } from "./auth"
import { closeAccountDb, getAccountDb } from "../../services/account-db"
import { registerAccount } from "../../services/account-auth"
import { ACCOUNT_BROWSER_COOKIE } from "../../services/account-browser-cookie"
import { verifyToken } from "../../services/auth"
import type { SessionResponse } from "@razzia/common/types/auth"

const origin = "https://tadazz.test"
const router = new Hono()
  .route("/api/accounts", accounts)
  .route("/api/auth", auth)
const credentials = {
  email: "returning-owner@example.invalid",
  password: "Synthetic-Owner-Passphrase-2026",
}
let directory = ""
let ownerId = ""

function post(
  path: string,
  body: object,
  {
    cookie,
    source = origin,
    extraHeaders = {},
  }: {
    cookie?: string
    source?: string
    extraHeaders?: Record<string, string>
  } = {},
) {
  return router.request(origin + path, {
    method: "POST",
    headers: {
      Origin: source,
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  })
}

async function login() {
  const response = await post("/api/accounts/login", credentials)
  expect(response.status).toBe(200)
  const session = (await response.json()) as SessionResponse
  const raw = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${ACCOUNT_BROWSER_COOKIE}=`))
  expect(raw).toBeDefined()
  expect(raw).toContain("HttpOnly")
  expect(raw).toContain("Secure")
  expect(raw).toContain("SameSite=Strict")
  expect(raw).toContain("Max-Age=2592000")

  return { session, cookie: raw!.split(";")[0] }
}

function advance(hours: number) {
  vi.setSystemTime(Date.now() + hours * 60 * 60 * 1000)
}

beforeEach(async () => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-account-browser-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("JWT_SECRET", "synthetic-browser-session-test-secret-2026")
  vi.stubEnv("RESEND_API_KEY", "fixture-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "fixture@example.invalid")
  vi.useFakeTimers({ toFake: ["Date"] })
  const owner = await registerAccount(credentials.email, credentials.password)
  ownerId = owner.id
  getAccountDb()
    .prepare("UPDATE accounts SET verified_at=? WHERE id=?")
    .run(Date.now(), ownerId)
})
afterEach(() => {
  closeAccountDb()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

describe("persistent returning owner sessions", () => {
  it("restores a real password login after 13 hours and a browser reload", async () => {
    const { session, cookie } = await login()
    const initial = await verifyToken(session.token)
    const credential = cookie.slice(cookie.indexOf("=") + 1)
    const row = getAccountDb()
      .prepare("SELECT digest,session_id FROM account_browser_sessions")
      .get()
    expect(row).toMatchObject({ session_id: initial.sid })
    expect(JSON.stringify(row)).not.toContain(credential)
    advance(13)
    await expect(verifyToken(session.token)).rejects.toThrow()
    const response = await post(
      "/api/auth/session",
      { token: session.token },
      { cookie },
    )
    expect(response.status).toBe(200)
    const renewed = (await response.json()) as SessionResponse
    expect(renewed.role).toBe("manager")
    expect(renewed.clientId).toBe(ownerId)
    await expect(verifyToken(renewed.token)).resolves.toMatchObject({
      sub: ownerId,
      sid: initial.sid,
      role: "manager",
    })
    expect(
      renewed.expiresAt - Math.floor(Date.now() / 1000),
    ).toBeLessThanOrEqual(12 * 60 * 60)
    expect(response.headers.get("set-cookie")).toContain("tdz_media_auth=")
    const reload = await post("/api/auth/session", {}, { cookie })
    expect((await reload.json()) as SessionResponse).toMatchObject({
      clientId: ownerId,
      role: "manager",
    })
  })

  it("does not treat an expired access token alone as a renewal credential", async () => {
    const { session } = await login()
    advance(13)
    const response = await post("/api/auth/session", { token: session.token })
    expect((await response.json()) as SessionResponse).toMatchObject({
      role: "player",
    })
  })

  it("accepts browser renewal only from the same origin", async () => {
    const { session, cookie } = await login()
    advance(13)
    const response = await post(
      "/api/auth/session",
      { token: session.token },
      { cookie, source: "https://other.example.invalid" },
    )
    expect((await response.json()) as SessionResponse).toMatchObject({
      role: "player",
    })
  })

  it("revokes the durable credential and owner anchor on explicit logout", async () => {
    const { session, cookie } = await login()
    advance(13)
    const logout = await post(
      "/api/auth/logout",
      {},
      {
        cookie,
        source: origin,
        extraHeaders: {
          Authorization: `Bearer ${session.token}`,
        },
      },
    )
    expect(logout.status).toBe(200)
    expect(
      logout.headers
        .getSetCookie()
        .some(
          (value) =>
            value.startsWith(`${ACCOUNT_BROWSER_COOKIE}=`) &&
            value.includes("Max-Age=0"),
        ),
    ).toBe(true)
    expect(
      getAccountDb()
        .prepare("SELECT count(*) AS count FROM account_browser_sessions")
        .get(),
    ).toMatchObject({ count: 0 })
    const response = await post("/api/auth/session", {}, { cookie })
    expect((await response.json()) as SessionResponse).toMatchObject({
      role: "player",
    })
  })

  it("honors session revocation and the fixed 30-day browser deadline", async () => {
    const first = await login()
    const claims = await verifyToken(first.session.token)
    getAccountDb().prepare("DELETE FROM sessions WHERE id=?").run(claims.sid!)
    expect(
      (await (
        await post("/api/auth/session", {}, { cookie: first.cookie })
      ).json()) as SessionResponse,
    ).toMatchObject({ role: "player" })
    const second = await login()
    advance(31 * 24)
    expect(
      (await (
        await post("/api/auth/session", {}, { cookie: second.cookie })
      ).json()) as SessionResponse,
    ).toMatchObject({ role: "player" })
  })

  it("does not resume disabled accounts", async () => {
    const { cookie } = await login()
    getAccountDb()
      .prepare("UPDATE accounts SET disabled=1 WHERE id=?")
      .run(ownerId)
    const response = await post("/api/auth/session", {}, { cookie })
    expect((await response.json()) as SessionResponse).toMatchObject({
      role: "player",
    })
  })

  it("keeps concurrent returning browser tabs on one owner session", async () => {
    const { session, cookie } = await login()
    const first = await verifyToken(session.token)
    advance(13)
    const results = await Promise.all([
      post("/api/auth/session", { token: session.token }, { cookie }),
      post("/api/auth/session", { token: session.token }, { cookie }),
    ])
    for (const response of results) {
      const renewed = (await response.json()) as SessionResponse
      await expect(verifyToken(renewed.token)).resolves.toMatchObject({
        sub: ownerId,
        sid: first.sid,
      })
    }
    expect(
      getAccountDb()
        .prepare("SELECT count(*) AS count FROM sessions WHERE user_id=?")
        .get(ownerId),
    ).toMatchObject({ count: 1 })
  })
})
