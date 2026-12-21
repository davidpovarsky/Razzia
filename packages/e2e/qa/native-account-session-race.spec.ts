import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test"
import { CONFIG_PATH } from "../utils/constants"
import { createRealGuestGate, storedRole } from "./real-guest-response-gate"
import { observeOriginalGuestProcessing } from "./session-response-observer"

const password = "Synthetic-only-login-race-password"

async function verifiedAccount(request: APIRequestContext) {
  const email = `tql-login-race-${randomUUID()}@example.invalid`
  const registered = await request.post("/api/accounts/register", {
    data: { email, password },
  })
  expect(registered.status()).toBe(202)
  const mail: unknown = JSON.parse(
    await readFile(join(CONFIG_PATH, "test-mail.json"), "utf8"),
  )
  assert(mail && typeof mail === "object" && email in mail)
  const message: unknown = (mail as Record<string, unknown>)[email]
  assert(message && typeof message === "object" && "code" in message)
  assert(typeof message.code === "string" && /^\d{6}$/u.test(message.code))
  const verified = await request.post("/api/accounts/verify", {
    data: { email, password, code: message.code },
  })
  expect(verified.status()).toBe(200)

  return email
}

async function enterNativeAccount(page: Page, email: string) {
  const form = page.getByTestId("tadazz-account-auth")
  await expect(form).toBeVisible()
  await form.getByLabel("Email", { exact: true }).fill(email)
  await form.getByLabel("Password", { exact: true }).fill(password)
  const authenticated = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/accounts/login" &&
      response.request().method() === "POST",
  )
  await form.getByRole("button", { name: "Log in", exact: true }).click()
  const response = await authenticated
  expect(response.status()).toBe(200)
  const body: unknown = await response.json()
  assert(body && typeof body === "object")
  assert("token" in body && typeof body.token === "string")
  await expect(page).toHaveURL(/\/manager\/config$/u)
  await expect.poll(() => storedRole(page)).toBe("manager")
}

test("original native account login retains its role after a late real guest response", async ({
  page,
  request,
}, info) => {
  const mode = await request.get("/api/auth/mode")
  const body: unknown = await mode.json()
  assert(body && typeof body === "object")
  assert("accountsEnabled" in body && body.accountsEnabled === true)
  const email = await verifiedAccount(request)
  const processing = await observeOriginalGuestProcessing(page)
  const gate = await createRealGuestGate(page, info)
  const observation = {
    surface: "original native AccountLogin, not branded AccountGateway",
    realLoginSucceeded: false,
    roleBeforeGuestDelivery: null as string | null,
    acceptanceKind: "positive retention after original response processing",
    lateBodyProcessingObserved: false,
    originalGuestOverwriteObserved: false,
    roleAfterGuestDelivery: null as string | null,
    pathAfterReload: "",
  }

  try {
    await page.goto("/manager")
    await gate.waitForGuest()
    await enterNativeAccount(page, email)
    observation.realLoginSucceeded = true
    observation.roleBeforeGuestDelivery = await storedRole(page)
    await gate.deliver()
    await processing.waitForOriginalGuestProcessing()
    observation.lateBodyProcessingObserved = true
    observation.originalGuestOverwriteObserved =
      await gate.isOriginalGuestStored()
    observation.roleAfterGuestDelivery = await storedRole(page)
    expect(observation.originalGuestOverwriteObserved).toBe(false)
    expect(observation.roleAfterGuestDelivery).toBe("manager")
    await page.reload()
    observation.pathAfterReload = new URL(page.url()).pathname
    await expect(page).toHaveURL(/\/manager\/config$/u)
    expect(await storedRole(page)).toBe("manager")
  } finally {
    await gate.dispose()
    await processing.dispose()
    await writeFile(
      info.outputPath("sanitized-observations.json"),
      JSON.stringify({ observation, gate: gate.observation }, null, 2),
      { mode: 0o600, flag: "wx" },
    )
  }
})

test("original native account login persists normally without delayed guest delivery", async ({
  page,
  request,
}) => {
  const email = await verifiedAccount(request)
  await page.goto("/manager")
  await expect.poll(() => storedRole(page)).toBe("player")
  await enterNativeAccount(page, email)
  await page.reload()
  await expect(page).toHaveURL(/\/manager\/config$/u)
  expect(await storedRole(page)).toBe("manager")
})
