import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { accounts } from "../api/routes/accounts"
import { auth } from "../api/routes/auth"
import { closeAccountDb, getAccountDb } from "./account-db"
import {
  activeAccount,
  authenticate,
  consumeCode,
  createAccountSession,
  isAccountConnectionValid,
  isAccountSessionValid,
  issueCode,
  limitAction,
  registerAccount,
  resetPassword,
  verifyRegistrationPassword,
} from "./account-auth"
import {
  ManagedClientStore,
  onManagedClientAccessChanged,
} from "./managed-clients"
import { matchesLegacyManagerPassword } from "./legacy-manager-auth"

let directory = ""
const mail = vi.hoisted(() => ({
  sent: [] as Array<{ to: string[]; text: string }>,
}))
vi.mock("./mail-provider", () => ({
  sendTransactionalMail: vi.fn((message: { to: string[]; text: string }) => {
    mail.sent.push(message)

    return Promise.resolve({ id: "local-fixture-mail" })
  }),
}))

beforeEach(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-account-security-"))
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("JWT_SECRET", "account-security-fixture-with-32-characters")
  vi.stubEnv("RESEND_API_KEY", "test-no-network")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "auth@example.invalid")
  mail.sent.length = 0
})
afterEach(() => {
  closeAccountDb()
  rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function verifiedAccount(email: string) {
  const user = await registerAccount(email, "original-secure-password")
  consumeCode(email, "verify", issueCode(user.id, "verify"))

  return user
}

const request = (route: string, body: unknown) =>
  accounts.request(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
const latestCode = () => {
  const match = /\b[0-9]{6}\b/u.exec(mail.sent.at(-1)?.text ?? "")

  if (!match) {
    throw new Error("Missing local mail fixture code")
  }

  return match[0]
}

describe("mailbox recovery and one-time authorization", () => {
  it("recovers an email squatted by an unverified registration without exposing or retaining its password", async () => {
    const email = "recovered@example.invalid"
    const attackerPassword = "attacker-selected-password"
    const ownerPassword = "owner-selected-new-password"
    expect(
      (await request("/register", { email, password: attackerPassword }))
        .status,
    ).toBe(202)
    const pendingCode = latestCode()
    const account = getAccountDb()
      .prepare("SELECT id FROM accounts WHERE email=?")
      .get(email) as { id: string }

    // Registering again cannot silently overwrite anybody's password.
    await request("/register", { email, password: ownerPassword })
    expect(await verifyRegistrationPassword(email, attackerPassword)).toBe(true)
    expect(await verifyRegistrationPassword(email, ownerPassword)).toBe(false)
    expect(
      (
        await request("/verify", {
          email,
          password: ownerPassword,
          code: pendingCode,
        })
      ).status,
    ).toBe(400)

    const forgot = await request("/forgot", { email })
    expect(forgot.status).toBe(202)
    expect(forgot.headers.get("Cache-Control")).toBe("no-store")
    const resetCode = latestCode()
    expect(
      (
        await request("/reset", {
          email,
          password: ownerPassword,
          code: resetCode,
        })
      ).status,
    ).toBe(200)
    expect(activeAccount(account.id)).toMatchObject({ email, verified: true })
    expect(existsSync(join(directory, "tenants", account.id, "quizz"))).toBe(
      true,
    )
    expect(
      (await request("/login", { email, password: attackerPassword })).status,
    ).toBe(401)
    expect(
      (await request("/login", { email, password: ownerPassword })).status,
    ).toBe(200)
    expect(consumeCode(email, "verify", pendingCode)).toBeNull()
    expect(await resetPassword(email, resetCode, attackerPassword)).toBe(false)
  })

  it("returns the same forgot response for absent and disabled accounts without sending mail or enabling them", async () => {
    const user = await verifiedAccount("disabled@example.invalid")
    const code = issueCode(user.id, "reset")
    getAccountDb()
      .prepare("UPDATE accounts SET disabled=1 WHERE id=?")
      .run(user.id)
    for (const email of [user.email, "absent@example.invalid"]) {
      const response = await request("/forgot", { email })
      expect(response.status).toBe(202)
      expect(await response.json()).toEqual({ status: "check_email" })
    }
    expect(mail.sent).toHaveLength(0)
    expect(
      await resetPassword(user.email, code, "another-secure-password"),
    ).toBe(false)
    expect(activeAccount(user.id)).toBeNull()
  })

  it("invalidates browser, retained connection and managed sessions without deleting client credentials or game assignments", async () => {
    const owner = await verifiedAccount("owner@example.invalid")
    const other = await verifiedAccount("other@example.invalid")
    const store = new ManagedClientStore()
    const access = store.create(owner.id, {
      name: "Projector operator",
      gameIds: ["existing-original-game"],
      requestId: randomUUID(),
    })
    const otherAccess = store.create(other.id, {
      name: "Other account",
      gameIds: ["unrelated-game"],
      requestId: randomUUID(),
    })
    const client = store.exchange(access.code)
    const otherClient = store.exchange(otherAccess.code)
    const now = Math.floor(Date.now() / 1000)
    const sid = createAccountSession(owner.id, now + 3600)
    const retained = createAccountSession(owner.id, now - 10)
    const otherSid = createAccountSession(other.id, now + 3600)
    const changed = vi.fn()
    const unsubscribe = onManagedClientAccessChanged(changed)

    try {
      expect(
        await resetPassword(
          owner.email,
          issueCode(owner.id, "reset"),
          "owner-recovered-password",
        ),
      ).toBe(true)
      expect(isAccountSessionValid(owner.id, sid)).toBe(false)
      expect(isAccountConnectionValid(owner.id, retained)).toBe(false)
      expect(store.session(client.id, client.sessionId)).toBeNull()
      expect(changed).toHaveBeenCalledOnce()
      expect(isAccountSessionValid(other.id, otherSid)).toBe(true)
      expect(
        store.session(otherClient.id, otherClient.sessionId),
      ).not.toBeNull()
      expect(store.get(owner.id, access.client.id).gameIds).toEqual([
        "existing-original-game",
      ])
      expect(store.exchange(access.code)).toMatchObject({
        id: access.client.id,
        ownerId: owner.id,
      })
    } finally {
      unsubscribe()
    }
  })

  it("lets only one concurrent reset consume an issuance", async () => {
    const user = await verifiedAccount("parallel-reset@example.invalid")
    const code = issueCode(user.id, "reset")
    const passwords = [
      "first-replacement-password",
      "second-replacement-password",
    ]
    const results = await Promise.all(
      passwords.map((password) => resetPassword(user.email, code, password)),
    )
    expect(results.filter(Boolean)).toHaveLength(1)
    const accepted = await Promise.all(
      passwords.map((password) => authenticate(user.email, password)),
    )
    expect(accepted.map(Boolean)).toEqual(results)
  })

  it("does not replace the password or destroy a newer code when an old reset finishes hashing", async () => {
    const user = await verifiedAccount("reissued@example.invalid")
    const original = issueCode(user.id, "reset")
    const resetting = resetPassword(
      user.email,
      original,
      "stale-request-password",
    )
    let replacement = issueCode(user.id, "reset")

    while (replacement === original) {
      replacement = issueCode(user.id, "reset")
    }

    expect(await resetting).toBe(false)
    expect(
      await authenticate(user.email, "original-secure-password"),
    ).not.toBeNull()
    expect(
      await resetPassword(user.email, replacement, "fresh-request-password"),
    ).toBe(true)
  })

  it("keeps failed-attempt exhaustion, expiry, purpose binding and replay rejection", async () => {
    const user = await verifiedAccount("codes@example.invalid")
    const code = issueCode(user.id, "reset")
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0")
    expect(consumeCode(user.email, "verify", code)).toBeNull()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await resetPassword(user.email, wrong, "long-new-password")).toBe(
        false,
      )
    }
    expect(await resetPassword(user.email, code, "long-new-password")).toBe(
      false,
    )
    const expired = issueCode(user.id, "reset")
    getAccountDb()
      .prepare("UPDATE codes SET expires_at=0 WHERE user_id=?")
      .run(user.id)
    expect(await resetPassword(user.email, expired, "long-new-password")).toBe(
      false,
    )
  })

  it("rolls back code consumption and password changes if session revocation cannot commit", async () => {
    const user = await verifiedAccount("rollback@example.invalid")
    createAccountSession(user.id, Math.floor(Date.now() / 1000) + 3600)
    const code = issueCode(user.id, "reset")
    getAccountDb().exec(
      "CREATE TRIGGER reject_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'fixture revocation failure'); END",
    )
    await expect(
      resetPassword(user.email, code, "replacement-secure-password"),
    ).rejects.toThrow("fixture revocation failure")
    expect(
      await authenticate(user.email, "original-secure-password"),
    ).not.toBeNull()
    getAccountDb().exec("DROP TRIGGER reject_session_delete")
    expect(
      await resetPassword(user.email, code, "replacement-secure-password"),
    ).toBe(true)
  })
})

describe("concurrent account credentials", () => {
  it("retains one account and its original winning credential under simultaneous registration", async () => {
    const email = "racing-registration@example.invalid"
    const passwords = [
      "registration-first-password",
      "registration-second-password",
    ]
    const result = await Promise.all(
      passwords.map((password) => registerAccount(email, password)),
    )
    expect(result[0].id).toBe(result[1].id)
    expect(
      getAccountDb().prepare("SELECT COUNT(*) AS count FROM accounts").get()!
        .count,
    ).toBe(1)
    consumeCode(email, "verify", issueCode(result[0].id, "verify"))
    const accepted = await Promise.all(
      passwords.map((password) => authenticate(email, password)),
    )
    expect(accepted.filter(Boolean)).toHaveLength(1)
  })

  it("rejects a password login when its credential changes while scrypt is pending", async () => {
    const user = await verifiedAccount("changed-during-login@example.invalid")
    const login = authenticate(user.email, "original-secure-password")
    getAccountDb()
      .prepare("UPDATE accounts SET salt=?,hash=? WHERE id=?")
      .run("11".repeat(16), "22".repeat(64), user.id)
    expect(await login).toBeNull()
  })

  it("rejects verification when the account is disabled while scrypt is pending", async () => {
    const user = await registerAccount(
      "disabled-during-verify@example.invalid",
      "original-secure-password",
    )
    const verifying = verifyRegistrationPassword(
      user.email,
      "original-secure-password",
    )
    getAccountDb()
      .prepare("UPDATE accounts SET disabled=1 WHERE id=?")
      .run(user.id)
    expect(await verifying).toBe(false)
  })

  it("atomically admits only the configured action budget and resets it at the next window", () => {
    vi.spyOn(Date, "now").mockReturnValue(10_000)
    expect([
      limitAction("fixture", 2, 1000),
      limitAction("fixture", 2, 1000),
      limitAction("fixture", 2, 1000),
    ]).toEqual([true, true, false])
    vi.spyOn(Date, "now").mockReturnValue(11_000)
    expect(limitAction("fixture", 2, 1000)).toBe(true)
  })
})

describe("legacy administrator authentication", () => {
  it("keeps exact password matching, including UTF-8, with fixed-size comparisons", () => {
    expect(matchesLegacyManagerPassword("שלום-סיסמה", "שלום-סיסמה")).toBe(true)
    expect(matchesLegacyManagerPassword("wrong", "test-password")).toBe(false)
    expect(
      matchesLegacyManagerPassword("test-password ", "test-password"),
    ).toBe(false)
    expect(matchesLegacyManagerPassword("test-password", "test-password")).toBe(
      true,
    )
  })

  it("limits administrator guesses without trusting spoofed proxy headers or blocking player sessions", async () => {
    vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "false")
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const result = await auth.request("/manager", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Tadazz-Client-IP": `198.51.100.${attempt + 1}`,
        },
        body: JSON.stringify({ password: "incorrect-password" }),
      })
      expect(result.status).toBe(403)
    }
    const rejected = await auth.request("/manager", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "test-password" }),
    })
    expect(rejected.status).toBe(429)
    expect(rejected.headers.get("Retry-After")).toBe("900")
    const player = await auth.request("/session", {
      method: "POST",
      body: "{}",
    })
    expect(player.status).toBe(200)
    expect(await player.json()).toMatchObject({ role: "player" })
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 15 * 60 * 1000)
    const admitted = await auth.request("/manager", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "test-password" }),
    })
    expect(admitted.status).toBe(200)
    expect(await admitted.json()).toMatchObject({ role: "manager" })
  })
})
