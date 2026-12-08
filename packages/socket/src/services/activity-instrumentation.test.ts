import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type {
  ActivityEventName,
  ActivityFilters,
} from "@razzia/common/types/activity"
import type {
  ManagedClientCodeResponse,
  ManagedClientLaunchResponse,
} from "@razzia/common/types/managed-clients"
import { app } from "../app"
import { closeAccountDb, getAccountDb } from "./account-db"
import { withAccount } from "./account-scope"
import { mintToken, verifyToken } from "./auth"
import { getPath, getQuizzById, saveQuizz } from "./config"
import { launchNativeGame } from "./game-launch"
import { setIo } from "./io"
import Registry from "./registry"
import { createFakeIo } from "../test/fake-io"
import { createQuestion, createQuizz } from "../test/fixtures"
import { activityContextForClaims } from "./activity-instrumentation"
import { createActivityBrowserSession } from "./activity-browser-session"
import {
  flushActivity,
  getActivityStore,
  stopActivity,
} from "./activity-runtime"
vi.mock("@razzia/socket/services/account-mail", () => ({
  sendAccountMail: vi.fn(() => Promise.try(() => undefined)),
  requestAccountReset: vi.fn(() => Promise.try(() => undefined)),
}))
const owner = "b1cffc45-c0e2-4866-9e22-7e927c2059a3"
let directory = ""
let token = ""
let quizId = ""
let fake = createFakeIo()
const filters = (name?: ActivityEventName): ActivityFilters => ({
  from: new Date(Date.now() - 3600000).toISOString(),
  to: new Date(Date.now() + 10000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 200,
  ...(name ? { name } : {}),
})
const events = (name?: ActivityEventName) => {
  flushActivity(1000)

  return getActivityStore()!.events(filters(name)).items
}
function request(
  path: string,
  options: {
    method?: string
    body?: unknown
    token?: string
    cookie?: string
    managed?: boolean
  } = {},
) {
  return app.request(`http://localhost/api${path}`, {
    method: options.method ?? "GET",
    headers: {
      Host: "localhost",
      Origin: "http://localhost",
      "User-Agent": "SyntheticActivityFixture/1.0",
      ...(options.body === undefined
        ? {}
        : { "Content-Type": "application/json" }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.managed ? { "X-Tadazz-Session": "managed-client" } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  })
}
async function managedFixture() {
  const response = await request("/managed-clients", {
    method: "POST",
    token,
    body: {
      name: "PRIVATE_CLIENT_NAME",
      gameIds: [quizId],
      requestId: randomUUID(),
    },
  })
  expect(response.status).toBe(201)
  const created = (await response.json()) as ManagedClientCodeResponse
  const login = await request("/client-access/session", {
    method: "POST",
    managed: true,
    body: { code: created.code },
  })
  expect(login.status).toBe(200)
  const [cookie] = login.headers
    .getSetCookie()
    .find(
      (value) =>
        value.startsWith("tdz_client_auth=") &&
        !value.startsWith("tdz_client_auth=;"),
    )!
    .split(";")

  return { created, cookie }
}
beforeEach(async () => {
  stopActivity()
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-activity-producers-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv(
    "TADAZZ_ACTIVITY_HMAC_KEY",
    "synthetic-activity-only-key-with-32-characters",
  )
  vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", owner)
  vi.stubEnv(
    "JWT_SECRET",
    "synthetic-account-fixture-key-at-least-32-characters",
  )
  vi.stubEnv("RESEND_API_KEY", "fixture-never-sends")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "fixture@example.invalid")
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "false")
  vi.stubEnv("TADAZZ_SITE_ENABLED", "false")
  fake = createFakeIo()
  setIo(fake.io)
  getAccountDb()
    .prepare(
      "INSERT INTO accounts(id,email,salt,hash,verified_at,created_at) VALUES(?,?,?,?,?,?)",
    )
    .run(
      owner,
      "owner@example.invalid",
      "synthetic",
      "synthetic",
      Date.now(),
      Date.now(),
    )
  ;({ token } = await mintToken(owner, "manager"))
  await withAccount(owner, () => {
    mkdirSync(getPath("quizz"), { recursive: true })
    mkdirSync(getPath("results"), { recursive: true })
    quizId = saveQuizz(
      createQuizz([createQuestion({ question: "PRIVATE_QUESTION_TEXT" })]),
    ).id
  })
})
afterEach(() => {
  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }
  Registry.getInstance().stopCleanupTask()
  stopActivity()
  closeAccountDb()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})
describe("trusted activity producers", () => {
  it("separates accepted code redemption from page/session reads and real room creation", async () => {
    const { created, cookie } = await managedFixture()
    const redemption = events("client.code.redeemed")
    expect(redemption).toHaveLength(1)
    expect(redemption[0]).toMatchObject({
      tenantId: owner,
      accountId: null,
      clientId: created.client.id,
      actorClass: "automated_test",
      outcome: "success",
      evidence: "server_confirmed",
    })
    expect(redemption[0].sessionId).toMatch(/^[a-f0-9]{64}$/u)
    expect(events("room.created")).toHaveLength(0)
    expect(
      (await request("/client-access/session", { managed: true, cookie }))
        .status,
    ).toBe(200)
    expect(
      (await request("/client-access/games", { managed: true, cookie })).status,
    ).toBe(200)
    expect(events("client.code.redeemed")).toHaveLength(1)
    expect(events("room.created")).toHaveLength(0)
    const requestId = randomUUID()
    const first = await request(`/client-access/games/${quizId}/launch`, {
      method: "POST",
      cookie,
      managed: true,
      body: { requestId },
    })
    expect(first.status).toBe(201)
    const room = (await first.json()) as ManagedClientLaunchResponse
    expect(
      (
        await request(`/client-access/games/${quizId}/launch`, {
          method: "POST",
          cookie,
          managed: true,
          body: { requestId },
        })
      ).status,
    ).toBe(201)
    expect(events("room.created")).toHaveLength(1)
    expect(events("game.launched")).toHaveLength(1)
    expect(events("client.game.opened")).toHaveLength(1)
    expect(events("game.launched")[0]).toMatchObject({
      roomId: room.gameId,
      quizId,
      mode: "live",
      sessionId: redemption[0].sessionId,
    })
    const serialized = JSON.stringify(events())
    expect(serialized).not.toContain(created.code)
    expect(serialized).not.toContain("PRIVATE_CLIENT_NAME")
    expect(serialized).not.toContain("PRIVATE_QUESTION_TEXT")
    expect(serialized).not.toContain(cookie)
  })
  it("records invalid credentials without attributing the attempt to a customer", async () => {
    const result = await request("/client-access/session", {
      method: "POST",
      managed: true,
      body: { code: "000000000000" },
    })
    expect(result.status).toBe(401)
    expect(events("client.code.failed")).toHaveLength(1)
    expect(events("client.code.failed")[0]).toMatchObject({
      tenantId: null,
      clientId: null,
      actorClass: "unknown",
      outcome: "failure",
    })
    expect(events("client.code.redeemed")).toHaveLength(0)
  })
  it("counts distinct accepted code redemptions while preserving their consented browser session", async () => {
    const response = await request("/managed-clients", {
      method: "POST",
      token,
      body: {
        name: "Synthetic repeat login",
        gameIds: [quizId],
        requestId: randomUUID(),
      },
    })
    expect(response.status).toBe(201)
    const created = (await response.json()) as ManagedClientCodeResponse
    const browserApp = new Hono().get("/", (c) =>
      c.json(createActivityBrowserSession(c)),
    )
    const browserResponse = await browserApp.request("http://localhost/")
    const browser = (await browserResponse.json()) as {
      id: string
    }
    const [cookie] = browserResponse.headers.getSetCookie()[0].split(";")
    for (let i = 0; i < 2; i += 1) {
      expect(
        (
          await request("/client-access/session", {
            method: "POST",
            managed: true,
            cookie,
            body: { code: created.code },
          })
        ).status,
      ).toBe(200)
    }
    expect(events("client.code.redeemed")).toHaveLength(2)
    expect(
      events("client.code.redeemed").every(
        (event) => event.sessionId === browser.id,
      ),
    ).toBe(true)
  })
  it("records native editor commits but never rejected writes or question content", async () => {
    const body = createQuizz([
      createQuestion({ question: "DO_NOT_RETAIN_THIS" }),
    ])
    const created = await request("/quizz", { method: "POST", token, body })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as {
      id: string
    }
    expect(events("editor.created")[0]).toMatchObject({
      quizId: id,
      accountId: owner,
      actorClass: "automated_test",
      metadata: { itemCount: 1 },
    })
    const updated = await request(`/quizz/${id}`, {
      method: "PATCH",
      token,
      body,
    })
    expect(updated.status).toBe(200)
    expect(events("editor.saved")).toHaveLength(1)
    expect(
      (
        await request(`/quizz/${id}`, {
          method: "PATCH",
          token,
          body: { broken: true },
        })
      ).status,
    ).toBe(400)
    expect(events("editor.saved")).toHaveLength(1)
    expect(JSON.stringify(events())).not.toContain("DO_NOT_RETAIN_THIS")
  })
  it("keeps a consented browser session across the trusted account context and ignores forged cookies", async () => {
    const cookieApp = new Hono().get("/", (c) =>
      c.json(createActivityBrowserSession(c)),
    )
    const response = await cookieApp.request("http://localhost/")
    const browser = (await response.json()) as {
      id: string
    }
    const [cookie] = response.headers.getSetCookie()[0].split(";")
    const claims = await verifyToken(token)
    const contextApp = new Hono().get("/", (c) =>
      c.json(activityContextForClaims(claims, c)),
    )
    const accepted = await contextApp.request("http://localhost/", {
      headers: { Cookie: cookie },
    })
    expect(await accepted.json()).toMatchObject({
      sessionId: browser.id,
      tenantId: owner,
      actorClass: "automated_test",
    })
    const forged = await contextApp.request("http://localhost/", {
      headers: { Cookie: `${cookie}invalid` },
    })
    const fallback = (await forged.json()) as {
      sessionId: string
    }
    expect(fallback.sessionId).not.toBe(browser.id)
    expect(fallback.sessionId).toMatch(/^[a-f0-9]{64}$/u)
    expect(fallback.sessionId).not.toBe(claims.sid)
  })
  it("shares a server-generated correlation only within its request", async () => {
    const contextApp = new Hono().get("/", (c) =>
      c.json([
        activityContextForClaims(undefined, c),
        activityContextForClaims(undefined, c),
      ]),
    )
    const one = (await (
      await contextApp.request("http://localhost/", {
        headers: { "X-Request-ID": "untrusted-client-id" },
      })
    ).json()) as Array<{
      correlationId: string
    }>
    const two = (await (
      await contextApp.request("http://localhost/")
    ).json()) as Array<{
      correlationId: string
    }>
    expect(one[0].correlationId).toMatch(/^[a-f0-9-]{36}$/u)
    expect(one[0].correlationId).toBe(one[1].correlationId)
    expect(one[0].correlationId).not.toBe(two[0].correlationId)
  })
  it("captures real room start/end, peak players and reconnection without duplicate disconnects", async () => {
    vi.useFakeTimers()
    const game = await withAccount(owner, () =>
      launchNativeGame({ managerId: owner, quiz: getQuizzById(quizId) }),
    )
    const host = fake.createSocket("host", owner)
    game.reconnect(host)
    const first = fake.createSocket("first", "player-one")
    const second = fake.createSocket("second", "player-two")
    expect(game.join(first, "DO_NOT_RETAIN_PLAYER")).toBeNull()
    expect(game.join(second, "Second fixture")).toBeNull()
    expect(game.activitySnapshot.peakParticipants).toBe(2)
    game.setPlayerDisconnected(first.id)
    game.setPlayerDisconnected(first.id)
    game.reconnect(fake.createSocket("first-reconnected", "player-one"))
    // Product opening is not an accepted gameplay start.
    await game.start(host)
    expect(events("room.started")).toHaveLength(0)
    // The host skips the opening into the lobby.
    await game.start(host)
    const starting = game.start(host)
    expect(game.started).toBe(true)
    await vi.advanceTimersByTimeAsync(6500)
    await starting
    expect(events("room.started")).toHaveLength(1)
    game.roundManager.finish()
    expect(events("room.ended")).toHaveLength(1)
    expect(events("room.ended")[0].metadata).toMatchObject({
      peakParticipants: 2,
      status: "ended",
      reasonCode: "none",
    })
    expect(events("room.ended")[0].metadata.durationMs).toBeGreaterThanOrEqual(
      6500,
    )
    expect(events("player.disconnected")).toHaveLength(1)
    expect(events("player.reconnected")).toHaveLength(1)
    expect(JSON.stringify(events())).not.toContain("DO_NOT_RETAIN_PLAYER")
    expect(game.roundManager.reopenQuestion(0)).toBe(true)
    expect(game.activitySnapshot.endedAt).toBeNull()
    expect(events("room.started")).toHaveLength(2)
    game.roundManager.finish()
    game.dispose()
    expect(events("room.ended")).toHaveLength(2)
  })
  it("preserves room creation retry identity while admission is drained and denies new rooms", async () => {
    const quiz = await withAccount(owner, () => getQuizzById(quizId))
    const requestId = randomUUID()
    const game = await withAccount(owner, () =>
      launchNativeGame({ managerId: owner, quiz, requestId }),
    )
    writeFileSync(join(directory, "tadazz-release-drain.json"), "{}")
    expect(
      await withAccount(owner, () =>
        launchNativeGame({ managerId: owner, quiz, requestId }),
      ),
    ).toBe(game)
    await expect(
      withAccount(owner, () =>
        launchNativeGame({ managerId: owner, quiz, requestId: randomUUID() }),
      ),
    ).rejects.toThrow("release_draining")
    expect(events("room.created")).toHaveLength(1)
  })
  it("uses the native phone callback for participant peaks and excludes caller identifiers", async () => {
    const game = await withAccount(owner, () =>
      launchNativeGame({ managerId: owner, quiz: getQuizzById(quizId) }),
    )
    const call = {
      phoneRaw: "+447700900123",
      callId: "PRIVATE_SYNTHETIC_CALL",
      fallbackName: "PRIVATE_CALLER_NAME",
    }
    const joined = game.joinOrRebindPhoneCaller(call)
    expect(joined.ok).toBe(true)
    expect(game.joinOrRebindPhoneCaller(call).ok).toBe(true)
    expect(events("phone.joined")).toHaveLength(1)
    expect(events("player.joined")).toHaveLength(1)
    expect(game.activitySnapshot.peakParticipants).toBe(1)
    expect(events("player.joined")[0].metadata.transport).toBe("phone")
    expect(
      game.disconnectPhoneCallerByRosterId(
        joined.rosterPlayerId!,
        false,
        call.callId,
      ),
    ).toBe(true)
    game.disconnectPhoneCallerByRosterId(
      joined.rosterPlayerId!,
      false,
      call.callId,
    )
    expect(events("phone.disconnected")).toHaveLength(1)
    expect(events("player.disconnected")).toHaveLength(1)
    expect(events("phone.joined")[0]).toMatchObject({
      countryCode: null,
      device: "unknown",
      tenantId: owner,
      roomId: game.gameId,
    })
    const serialized = JSON.stringify(events())
    expect(serialized).not.toContain(call.callId)
    expect(serialized).not.toContain(call.phoneRaw)
    expect(serialized).not.toContain(call.fallbackName)
  })
  it("signup counts only a new native account, while repeated registration does not fabricate another", async () => {
    const body = {
      email: "new-fixture@example.invalid",
      password: "Synthetic Password 42!",
    }
    expect(
      (await request("/accounts/register", { method: "POST", body })).status,
    ).toBe(202)
    expect(
      (await request("/accounts/register", { method: "POST", body })).status,
    ).toBe(202)
    expect(events("auth.signup")).toHaveLength(1)
    expect(JSON.stringify(events())).not.toContain(body.email)
    expect(JSON.stringify(events())).not.toContain(body.password)
  })
})
