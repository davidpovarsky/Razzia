import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { DatabaseSync } from "node:sqlite"
import { closeAccountDb, getAccountDb } from "./account-db"
import {
  authenticate,
  registerAccount,
  issueCode,
  consumeCode,
} from "./account-auth"
import {
  beginSocialLogin,
  completeSocialLogin,
  consumeSocialFlow,
  createSocialHandoff,
  socialReturnTo,
} from "./social-login-store"
import {
  opaqueSocialValue,
  type VerifiedSocialIdentity,
} from "./social-identity"

let directory = ""
beforeEach(() => {
  closeAccountDb()
  directory = mkdtempSync(join(tmpdir(), "tadazz-social-store-"))
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("JWT_SECRET", "social-fixture-secret-with-at-least-32-characters")
})
afterEach(() => {
  closeAccountDb()
  rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
})
const identity: VerifiedSocialIdentity = {
  provider: "google",
  subject: "google-subject",
  email: "member@example.invalid",
  emailAuthoritative: true,
}
const handoff = (value = identity) => {
  const browser = opaqueSocialValue()

  return {
    browser,
    token: createSocialHandoff(value, browser, "/studio/oauth-consent"),
  }
}
async function existingAccount(verified = true) {
  const user = await registerAccount(
    identity.email!,
    "existing-secure-password",
  )

  if (verified) {
    consumeCode(user.email, "verify", issueCode(user.id, "verify"))
  }

  return user
}

describe("one-time browser-bound state", () => {
  it.each(["google", "apple"] as const)(
    "carries the selected editable game through the %s flow and login handoff",
    async (provider) => {
      const destination = "/?view=product&game=family-mixup&intent=edit"
      const flow = beginSocialLogin(provider, destination)
      const consumed = consumeSocialFlow(provider, flow.state, flow.browser)
      expect(consumed?.return_path).toBe(destination)

      const token = createSocialHandoff(
        { ...identity, provider },
        flow.browser,
        consumed!.return_path,
      )
      await expect(
        completeSocialLogin(token, flow.browser, { provider }),
      ).resolves.toMatchObject({
        status: "authenticated",
        returnTo: destination,
      })
    },
  )

  it("rejects a wrong browser/provider without consuming the valid flow, then blocks replay", () => {
    const flow = beginSocialLogin("google", "/studio/oauth-consent")
    expect(
      consumeSocialFlow("google", flow.state, opaqueSocialValue()),
    ).toBeNull()
    expect(consumeSocialFlow("apple", flow.state, flow.browser)).toBeNull()
    expect(consumeSocialFlow("google", flow.state, flow.browser)).toMatchObject(
      { nonce: flow.nonce, return_path: "/studio/oauth-consent" },
    )
    expect(consumeSocialFlow("google", flow.state, flow.browser)).toBeNull()
  })
  it("rejects expired flows and stores digests instead of bearer handoff values", () => {
    const flow = beginSocialLogin("apple", "//attacker.test")
    const row = getAccountDb()
      .prepare(
        "SELECT digest,browser_digest,return_path FROM social_login_flows",
      )
      .get()!
    expect(row.digest).not.toBe(flow.state)
    expect(row.browser_digest).not.toBe(flow.browser)
    expect(row.return_path).toBe("/studio")
    getAccountDb().prepare("UPDATE social_login_flows SET expires_at=0").run()
    expect(consumeSocialFlow("apple", flow.state, flow.browser)).toBeNull()
  })
  it.each([
    "//attacker.test",
    "https://attacker.test",
    "/\\attacker.test",
    "/login",
    "/studio?token=secret",
    "/studio#token",
    "/studio%0a",
    "//[",
    "/?view=product&game=family-mixup&intent=preview",
    "/?view=product&game=family-mixup&game=great-guessoff&intent=edit",
    "/?view=product&game=family-mixup&intent=edit&token=secret",
  ])("rejects unsafe return path %s", (path) => {
    expect(socialReturnTo(path)).toBe("/studio")
  })
})

describe("social identity ownership", () => {
  it("blocks stale external Google email provisioning until Tadazz verifies ownership and the password proves the link", async () => {
    const external = { ...identity, emailAuthoritative: false }
    const pending = handoff(external)
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
      }),
    ).rejects.toThrow("social-email-verification-required")
    for (const table of ["accounts", "social_identities", "sessions"]) {
      expect(
        getAccountDb().prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()!
          .count,
      ).toBe(0)
    }
    const registered = await existingAccount(false)
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "existing-secure-password",
      }),
    ).rejects.toThrow("social-account-unavailable")
    consumeCode(registered.email, "verify", issueCode(registered.id, "verify"))
    expect(
      await completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
      }),
    ).toMatchObject({
      status: "link_required",
      returnTo: "/studio/oauth-consent",
    })
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "incorrect-password-value",
      }),
    ).rejects.toThrow("invalid-credentials")
    expect(
      await completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "existing-secure-password",
      }),
    ).toMatchObject({
      status: "authenticated",
      account: { id: registered.id },
    })
    const returning = handoff({ ...external, email: null })
    expect(
      await completeSocialLogin(returning.token, returning.browser, {
        provider: "google",
      }),
    ).toMatchObject({
      status: "authenticated",
      account: { id: registered.id },
    })
  })
  it("adds a fail-closed authority flag to existing handoffs without discarding rows", () => {
    const previous = new DatabaseSync(join(directory, "tadazz-accounts.sqlite"))
    previous.exec(`CREATE TABLE social_login_handoffs (
      digest TEXT PRIMARY KEY, browser_digest TEXT NOT NULL,
      provider TEXT NOT NULL, subject TEXT NOT NULL, email TEXT,
      return_path TEXT NOT NULL, expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0);
      INSERT INTO social_login_handoffs VALUES('legacy-digest','legacy-browser','google','legacy-subject','old@external.example','/studio',9999999999999,0);`)
    previous.close()
    expect(
      getAccountDb()
        .prepare(
          "SELECT subject,email_authoritative FROM social_login_handoffs",
        )
        .get(),
    ).toEqual({
      subject: "legacy-subject",
      email_authoritative: 0,
    })
    closeAccountDb()
    expect(
      getAccountDb()
        .prepare("SELECT COUNT(*) AS count FROM social_login_handoffs")
        .get()!.count,
    ).toBe(1)
  })
  it("creates a new verified account once and reuses its stable identity without another email", async () => {
    const first = handoff()
    const result = await completeSocialLogin(first.token, first.browser, {
      provider: "google",
    })
    expect(result.status).toBe("authenticated")

    if (result.status !== "authenticated") {
      throw new Error("Expected account")
    }

    expect(
      await authenticate(identity.email!, "invented-password-value"),
    ).toBeNull()
    await expect(
      completeSocialLogin(first.token, first.browser, { provider: "google" }),
    ).rejects.toThrow("social-session-expired")
    const next = handoff({ ...identity, email: null })
    expect(
      await completeSocialLogin(next.token, next.browser, {
        provider: "google",
      }),
    ).toMatchObject({
      account: { id: result.account.id, email: identity.email },
    })
    expect(
      getAccountDb().prepare("SELECT COUNT(*) AS count FROM accounts").get()!
        .count,
    ).toBe(1)
  })
  it("never merges existing accounts by email; wrong passwords cannot attach identity", async () => {
    const existing = await existingAccount()
    const pending = handoff()
    expect(
      await completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
      }),
    ).toMatchObject({ status: "link_required", email: existing.email })
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "incorrect-password-value",
      }),
    ).rejects.toThrow("invalid-credentials")
    expect(
      getAccountDb()
        .prepare("SELECT COUNT(*) AS count FROM social_identities")
        .get()!.count,
    ).toBe(0)
    expect(
      await completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "existing-secure-password",
      }),
    ).toMatchObject({ status: "authenticated", account: { id: existing.id } })
  })
  it("rejects unverified or disabled existing accounts", async () => {
    const existing = await existingAccount(false)
    const first = handoff()
    await expect(
      completeSocialLogin(first.token, first.browser, {
        provider: "google",
        password: "existing-secure-password",
      }),
    ).rejects.toThrow("social-account-unavailable")
    getAccountDb()
      .prepare("UPDATE accounts SET verified_at=?,disabled=1 WHERE id=?")
      .run(Date.now(), existing.id)
    const second = handoff()
    await expect(
      completeSocialLogin(second.token, second.browser, { provider: "google" }),
    ).rejects.toThrow("social-account-unavailable")
  })
  it("does not cross identities when different issuers share the same subject", async () => {
    const first = handoff()
    await completeSocialLogin(first.token, first.browser, {
      provider: "google",
    })
    const apple = handoff({
      ...identity,
      provider: "apple",
      email: "relay@privaterelay.appleid.com",
    })
    const result = await completeSocialLogin(apple.token, apple.browser, {
      provider: "apple",
    })
    expect(result).toMatchObject({
      account: { email: "relay@privaterelay.appleid.com" },
    })
    expect(
      getAccountDb().prepare("SELECT COUNT(*) AS count FROM accounts").get()!
        .count,
    ).toBe(2)
  })
  it("cannot consume a handoff in another browser, with another provider, or after expiry", async () => {
    const pending = handoff()
    await expect(
      completeSocialLogin(pending.token, opaqueSocialValue(), {
        provider: "google",
      }),
    ).rejects.toThrow()
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "apple",
      }),
    ).rejects.toThrow()
    getAccountDb()
      .prepare("UPDATE social_login_handoffs SET expires_at=0")
      .run()
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
      }),
    ).rejects.toThrow("social-session-expired")
  })
  it("requires a verified email for a new identity and stops after five link password attempts", async () => {
    const missing = handoff({ ...identity, email: null })
    await expect(
      completeSocialLogin(missing.token, missing.browser, {
        provider: "google",
      }),
    ).rejects.toThrow("social-email-required")
    await existingAccount()
    const pending = handoff()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        completeSocialLogin(pending.token, pending.browser, {
          provider: "google",
          password: "incorrect-password-value",
        }),
      ).rejects.toThrow("invalid-credentials")
    }
    await expect(
      completeSocialLogin(pending.token, pending.browser, {
        provider: "google",
        password: "existing-secure-password",
      }),
    ).rejects.toThrow("social-session-expired")
  })
})
