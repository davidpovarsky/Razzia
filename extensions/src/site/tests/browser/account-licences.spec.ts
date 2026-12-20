import { expect, test } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { BillingSnapshot } from "../../../core/billing"

const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)

test("opening Account & licences directly loads games for event licences", async ({
  page,
}) => {
  const email = `account-licences-${randomUUID()}@example.invalid`
  const password = "site-fixture-password-2026"
  const account = { email, password }
  const registration = await page.request.post("/api/accounts/register", {
    data: account,
  })
  expect(registration.ok()).toBe(true)
  const { code } = (
    JSON.parse(readFileSync(mail, "utf8")) as Record<string, { code: string }>
  )[email]
  const verification = await page.request.post("/api/accounts/verify", {
    data: { ...account, code },
  })
  expect(verification.ok()).toBe(true)
  const response = await page.request.post("/api/accounts/login", {
    data: account,
  })
  expect(response.ok()).toBe(true)
  const { token } = (await response.json()) as { token: string }
  await page.addInitScript(
    (value) => localStorage.setItem("token", value),
    token,
  )

  const game = { id: "saved-game", subject: "An assigned saved game" }
  const eligibleGame = { id: "eligible-game", subject: "Another saved game" }
  const expiresAt = Date.now() + 86_400_000
  const snapshot: BillingSnapshot = {
    enabled: true,
    configured: true,
    environment: "sandbox",
    currencies: ["GBP"],
    plans: [],
    games: [],
    grants: [],
    hasCustomer: false,
    subscriptions: [],
    eventLicences: [
      {
        id: "existing-licence",
        sourceQuizId: game.id,
        status: "active",
        participants: 50,
        expiresAt,
      },
      {
        id: "unassigned-licence",
        sourceQuizId: null,
        status: "unassigned",
        participants: 50,
        expiresAt,
      },
    ],
  }
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({ json: { enabled: true } }),
  )
  await page.route("**/api/billing", (route) =>
    route.fulfill({ json: snapshot }),
  )
  await page.route("**/api/quizz", (route) =>
    route.fulfill({ json: { quizz: [game, eligibleGame] } }),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/studio/account?lng=en")
  const licences = page.getByRole("region", { name: "Your licences" })
  await expect(
    licences.getByRole("heading", { name: game.subject, exact: true }),
  ).toBeVisible()
  await expect(
    licences.getByRole("link", { name: "Prepare show", exact: true }),
  ).toHaveAttribute("href", "/studio/prepare?quiz=saved-game")
  const options = licences.getByRole("combobox", { name: "Choose a game" })
  await expect(options.getByRole("option")).toHaveText([
    "Choose a game",
    eligibleGame.subject,
  ])
  await options.selectOption(eligibleGame.id)
  await expect(
    licences.getByRole("button", { name: "Assign licence" }),
  ).toBeEnabled()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true)
})
