import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { generateKeyPairSync } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { closeAccountDb, getAccountDb } from "../../services/account-db"
import { verifyToken } from "../../services/auth"
import { createSocialAuthRoutes } from "./social-auth"
import { auth } from "./auth"

const origin = "https://tadazz.test"
const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
let directory = ""
beforeEach(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-social-route-"))
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("JWT_SECRET", "route-fixture-secret-with-at-least-32-characters")
  vi.stubEnv("RESEND_API_KEY", "fixture-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "test@example.invalid")
  vi.stubEnv("TADAZZ_SOCIAL_AUTH_ORIGIN", origin)
  vi.stubEnv("TADAZZ_GOOGLE_CLIENT_ID", "google-fixture-client")
  vi.stubEnv("TADAZZ_GOOGLE_CLIENT_SECRET", "google-fixture-secret")
  vi.stubEnv("TADAZZ_APPLE_CLIENT_ID", "apple.fixture.services")
  vi.stubEnv("TADAZZ_APPLE_TEAM_ID", "fixture-team")
  vi.stubEnv("TADAZZ_APPLE_KEY_ID", "fixture-key")
  vi.stubEnv("TADAZZ_APPLE_PRIVATE_KEY_FILE", "")
  vi.stubEnv(
    "TADAZZ_APPLE_PRIVATE_KEY",
    pair.privateKey.export({ format: "pem", type: "pkcs8" }),
  )
})
afterEach(() => {
  closeAccountDb()
  rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

const jsonHeaders = {
  Origin: origin,
  "Content-Type": "application/json",
  "Sec-Fetch-Site": "same-origin",
}
const cookies = (response: Response) =>
  response.headers.getSetCookie().map((value) => value.split(";")[0])

function fixture() {
  const exchange = vi.fn((config: { provider: "google" | "apple" }) =>
    Promise.resolve({
      provider: config.provider,
      subject: "verified-fixture-subject",
      email: "route@example.invalid",
      emailAuthoritative: true,
    }),
  )

  return { app: createSocialAuthRoutes({ exchange }), exchange }
}
async function begin(
  app: ReturnType<typeof createSocialAuthRoutes>,
  provider = "google",
) {
  const response = await app.request(`${origin}/${provider}/start`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ returnTo: "/studio/oauth-consent" }),
  })
  expect(response.status).toBe(200)
  const { url } = (await response.json()) as { url: string }

  return { response, url: new URL(url), cookie: cookies(response).join("; ") }
}

describe("social login HTTP boundary", () => {
  it("discovers only available providers and preserves account mode", async () => {
    expect(await (await auth.request(`${origin}/mode`)).json()).toEqual({
      accountsEnabled: true,
      socialProviders: ["google", "apple"],
    })
    vi.stubEnv("TADAZZ_GOOGLE_CLIENT_SECRET", "")
    vi.stubEnv("TADAZZ_APPLE_PRIVATE_KEY", "invalid")
    expect(await (await auth.request(`${origin}/mode`)).json()).toEqual({
      accountsEnabled: true,
      socialProviders: [],
    })
    vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "false")
    expect(await (await auth.request(`${origin}/mode`)).json()).toEqual({
      accountsEnabled: false,
      socialProviders: [],
    })
  })
  it("rejects cross-origin and missing-origin login initiation and completion", async () => {
    const { app } = fixture()
    for (const headers of [
      { "Content-Type": "application/json" },
      { ...jsonHeaders, Origin: "https://attacker.test" },
      { ...jsonHeaders, "Sec-Fetch-Site": "cross-site" },
    ]) {
      expect(
        (
          await app.request(`${origin}/google/start`, {
            method: "POST",
            headers,
            body: "{}",
          })
        ).status,
      ).toBe(403)
      expect(
        (
          await app.request(`${origin}/social/complete`, {
            method: "POST",
            headers,
            body: "{}",
          })
        ).status,
      ).toBe(403)
    }
  })
  it("Google callback issues a one-time secure handoff, then a revocable native session", async () => {
    const { app, exchange } = fixture()
    const start = await begin(app)
    expect(start.response.headers.get("set-cookie")).toContain("HttpOnly")
    expect(start.response.headers.get("set-cookie")).toContain("Secure")
    expect(start.response.headers.get("set-cookie")).toContain("SameSite=Lax")
    const callback = await app.request(
      `${origin}/google/callback?state=${start.url.searchParams.get("state")}&code=one-time-code`,
      { headers: { Cookie: start.cookie } },
    )
    expect(callback.status).toBe(303)
    expect(callback.headers.get("location")).toBe(
      "/login?social=complete&returnTo=%2Fstudio%2Foauth-consent",
    )
    expect(callback.headers.get("cache-control")).toBe("no-store")
    expect(callback.headers.get("referrer-policy")).toBe("no-referrer")
    expect(exchange).toHaveBeenCalledOnce()
    const cookie = [start.cookie, ...cookies(callback)].join("; ")
    const completed = await app.request(`${origin}/social/complete`, {
      method: "POST",
      headers: { ...jsonHeaders, Cookie: cookie },
      body: "{}",
    })
    expect(completed.status).toBe(200)
    const result = (await completed.json()) as {
      token: string
      returnTo: string
      status: string
    }
    expect(result.returnTo).toBe("/studio/oauth-consent")
    expect(result.status).toBe("authenticated")
    const claims = await verifyToken(result.token)
    expect(claims.sid).toBeTruthy()
    expect(claims.role).toBe("manager")
    expect(completed.headers.get("set-cookie")).toContain("tdz_media_auth=")
    expect(
      (
        await app.request(`${origin}/social/complete`, {
          method: "POST",
          headers: { ...jsonHeaders, Cookie: cookie },
          body: "{}",
        })
      ).status,
    ).toBe(401)
    getAccountDb().prepare("DELETE FROM sessions WHERE id=?").run(claims.sid!)
    await expect(verifyToken(result.token)).rejects.toThrow()
  })
  it("returns an actionable external-email verification error without minting a session or losing the consent destination", async () => {
    const { app, exchange } = fixture()
    exchange.mockResolvedValueOnce({
      provider: "google",
      subject: "former-external-mailbox-owner",
      email: "route@example.invalid",
      emailAuthoritative: false,
    })
    const start = await begin(app)
    const callback = await app.request(
      `${origin}/google/callback?state=${start.url.searchParams.get("state")}&code=one-time-code`,
      { headers: { Cookie: start.cookie } },
    )
    expect(callback.headers.get("location")).toBe(
      "/login?social=complete&returnTo=%2Fstudio%2Foauth-consent",
    )
    const completed = await app.request(`${origin}/social/complete`, {
      method: "POST",
      headers: {
        ...jsonHeaders,
        Cookie: [start.cookie, ...cookies(callback)].join("; "),
      },
      body: "{}",
    })
    expect(completed.status).toBe(401)
    expect(await completed.json()).toEqual({
      error: "social-email-verification-required",
    })
    expect(completed.headers.get("set-cookie") ?? "").not.toContain(
      "tdz_media_auth=",
    )
    for (const table of ["accounts", "social_identities", "sessions"]) {
      expect(
        getAccountDb().prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()!
          .count,
      ).toBe(0)
    }
  })
  it("Apple form_post retains browser binding; a missing binding cannot exchange a code", async () => {
    const { app, exchange } = fixture()
    const start = await begin(app, "apple")
    expect(start.response.headers.get("set-cookie")).toContain("SameSite=None")
    const body = new URLSearchParams({
      state: start.url.searchParams.get("state")!,
      code: "apple-code",
      user: JSON.stringify({ email: "untrusted@example.invalid" }),
    }).toString()
    const header = {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: "https://appleid.apple.com",
    }
    const wrong = await app.request(`${origin}/apple/callback`, {
      method: "POST",
      headers: header,
      body,
    })
    expect(wrong.headers.get("location")).toContain("social=failed")
    expect(exchange).not.toHaveBeenCalled()
    const valid = await app.request(`${origin}/apple/callback`, {
      method: "POST",
      headers: { ...header, Cookie: start.cookie },
      body,
    })
    expect(valid.headers.get("location")).toContain("social=complete")
    expect(exchange).toHaveBeenCalledOnce()
    const replay = await app.request(`${origin}/apple/callback`, {
      method: "POST",
      headers: { ...header, Cookie: start.cookie },
      body,
    })
    expect(replay.headers.get("location")).toContain("social=failed")
    expect(exchange).toHaveBeenCalledOnce()
  })
  it("handles cancellation without a session and never reflects provider errors", async () => {
    const { app, exchange } = fixture()
    const start = await begin(app)
    const result = await app.request(
      `${origin}/google/callback?state=${start.url.searchParams.get("state")}&error=private-provider-detail`,
      { headers: { Cookie: start.cookie } },
    )
    expect(result.headers.get("location")).toBe(
      "/login?social=cancelled&returnTo=%2Fstudio%2Foauth-consent",
    )
    expect(exchange).not.toHaveBeenCalled()
    expect(
      getAccountDb().prepare("SELECT COUNT(*) AS count FROM sessions").get()!
        .count,
    ).toBe(0)
  })
  it("requires callback method and content type and rejects duplicated state", async () => {
    const { app, exchange } = fixture()
    expect((await app.request(`${origin}/apple/callback`)).status).toBe(400)
    expect(
      (await app.request(`${origin}/google/callback`, { method: "POST" }))
        .status,
    ).toBe(400)
    const start = await begin(app)
    const state = start.url.searchParams.get("state")!
    const duplicate = await app.request(
      `${origin}/google/callback?state=${state}&state=${state}&code=code`,
      { headers: { Cookie: start.cookie } },
    )
    expect(duplicate.headers.get("location")).toContain("social=failed")
    expect(exchange).not.toHaveBeenCalled()
  })
  it.each([
    [2048, 200],
    [2049, 400],
  ] as const)(
    "keeps the initiation body limit at %i bytes",
    async (bytes, status) => {
      const { app } = fixture()
      const response = await app.request(`${origin}/google/start`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ returnTo: "/studio" }).padEnd(bytes, " "),
      })

      expect(response.status).toBe(status)
      expect(
        getAccountDb()
          .prepare("SELECT COUNT(*) AS count FROM social_login_flows")
          .get()!.count,
      ).toBe(status === 200 ? 1 : 0)
    },
  )
})
