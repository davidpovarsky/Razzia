import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { accounts } from "./routes/accounts"
import { auth } from "./routes/auth"
import { closeAccountDb, getAccountDb } from "../services/account-db"
import {
  consumeCode,
  issueCode,
  registerAccount,
  resetPassword,
} from "../services/account-auth"
import { passwordWorkAdmission } from "../services/password-work"

const mail = vi.hoisted(() => ({
  send: vi.fn(() => Promise.resolve({ id: "fixture" })),
}))
vi.mock("../services/mail-provider", () => ({
  sendTransactionalMail: mail.send,
}))

let directory = ""
beforeEach(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-password-admission-"))
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("JWT_SECRET", "password-admission-fixture-with-32-characters")
  vi.stubEnv("RESEND_API_KEY", "test-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "auth@example.invalid")
  mail.send.mockClear()
})
afterEach(() => {
  closeAccountDb()
  rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

const request = (path: string, body: unknown) =>
  accounts.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

async function saturated<T>(action: () => Promise<T>): Promise<T> {
  const held = Promise.withResolvers<undefined>()
  // Default production allowance: four active and 32 queued password operations.
  const jobs = Array.from({ length: 36 }, () =>
    passwordWorkAdmission.run(() => held.promise),
  )

  try {
    return await action()
  } finally {
    held.resolve(undefined)
    await Promise.all(jobs)
  }
}

describe("owner password overload responses", () => {
  it("returns the same retryable overload for existing/unknown logins and every password route", async () => {
    const user = await registerAccount(
      "known@example.invalid",
      "known-password-long",
    )
    consumeCode(user.email, "verify", issueCode(user.id, "verify"))
    await saturated(async () => {
      const responses = await Promise.all([
        request("/login", {
          email: user.email,
          password: "wrong-password-long",
        }),
        request("/login", {
          email: "unknown@example.invalid",
          password: "wrong-password-long",
        }),
        request("/register", {
          email: "new@example.invalid",
          password: "new-password-long",
        }),
        request("/verify", {
          email: user.email,
          password: "known-password-long",
          code: "000000",
        }),
        request("/reset", {
          email: user.email,
          password: "replacement-password",
          code: "000000",
        }),
      ])
      for (const response of responses) {
        expect(response.status).toBe(429)
        expect(response.headers.get("Retry-After")).toBe("1")
        expect(response.headers.get("Cache-Control")).toBe("no-store")
        expect(await response.json()).toEqual({ error: "too-many-requests" })
      }
      expect(mail.send).not.toHaveBeenCalled()
      expect(
        getAccountDb()
          .prepare("SELECT attempts FROM limits WHERE key=?")
          .get("login:global"),
      ).toMatchObject({ attempts: 2 })
      expect(
        getAccountDb()
          .prepare("SELECT attempts FROM limits WHERE key=?")
          .get("registration:global"),
      ).toMatchObject({ attempts: 1 })
    })
    const known = await request("/login", {
      email: user.email,
      password: "wrong-password-long",
    })
    const unknown = await request("/login", {
      email: "unknown@example.invalid",
      password: "wrong-password-long",
    })
    expect(known.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(await known.json()).toEqual(await unknown.json())
  })

  it("does not consume a valid reset code or attempt when admission is full", async () => {
    const user = await registerAccount(
      "reset@example.invalid",
      "initial-password-long",
    )
    const code = issueCode(user.id, "reset")
    await saturated(async () => {
      const response = await request("/reset", {
        email: user.email,
        code,
        password: "replacement-password-long",
      })
      expect(response.status).toBe(429)
      expect(
        getAccountDb()
          .prepare("SELECT attempts FROM codes WHERE user_id=? AND purpose=?")
          .get(user.id, "reset"),
      ).toMatchObject({ attempts: 0 })
    })
    expect(
      await resetPassword(user.email, code, "replacement-password-long"),
    ).toBe(true)
  })

  it("admits 1000 player sessions while password work and aggregate owner budgets are full", async () => {
    const now = Date.now()
    const seed = getAccountDb().prepare(
      "INSERT INTO limits(key,period_at,attempts) VALUES(?,?,?)",
    )
    seed.run("registration:global", now, 1000)
    seed.run("login:global", now, 10000)
    await saturated(async () => {
      const responses = await Promise.all(
        Array.from({ length: 1000 }, () =>
          Promise.resolve(
            auth.request("/session", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            }),
          ),
        ),
      )
      expect(responses.every((response) => response.status === 200)).toBe(true)
      const sessions = await Promise.all(
        responses.map(
          async (response) =>
            (await response.json()) as { clientId: string; role: string },
        ),
      )
      expect(new Set(sessions.map((session) => session.clientId)).size).toBe(
        1000,
      )
      expect(sessions.every((session) => session.role === "player")).toBe(true)
    })
  })
})
