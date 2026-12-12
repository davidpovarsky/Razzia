// Real site development bootstrap and native account API. Third-party responses
// are explicitly simulated; these checks do not claim live Google/Apple access.
import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  CONSENT_HANDOFF_KEY,
  CONSENT_PATH,
} from "../../../components/oauth-consent/login-handoff"

const email = `social-browser-${Date.now()}@example.invalid`
const password = "local-social-browser-password-2026"
const ticket = "social-sealed-consent-request-".repeat(5)
const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)

test.beforeAll(async ({ request }) => {
  expect(
    (
      await request.post("/api/accounts/register", {
        data: { email, password },
      })
    ).ok(),
  ).toBe(true)
  const { code } = (
    JSON.parse(readFileSync(mail, "utf8")) as Record<string, { code: string }>
  )[email]
  expect(
    (
      await request.post("/api/accounts/verify", {
        data: { email, password, code },
      })
    ).ok(),
  ).toBe(true)
})

test("unconfigured providers preserve email login without dead buttons", async ({
  page,
}) => {
  await page.goto("/login")
  await expect(
    page.getByRole("button", { name: "Log in", exact: true }),
  ).toBeEnabled()
  await expect(page.locator(".account-social-button")).toHaveCount(0)
})

test("Windows prefers Google, retains Apple, and starts only the chosen method", async ({
  page,
}) => {
  await page.route("**/api/auth/mode", (route) =>
    route.fulfill({
      json: { accountsEnabled: true, socialProviders: ["google", "apple"] },
    }),
  )
  let returnTo = ""
  await page.route("**/api/auth/google/start", (route) => {
    const { returnTo: observedReturnTo } = route.request().postDataJSON() as {
      returnTo: string
    }
    returnTo = observedReturnTo

    return route.fulfill({
      json: {
        url: "https://accounts.google.com/o/oauth2/v2/auth?state=browser-fixture",
      },
    })
  })
  await page.route("https://accounts.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<p>Simulated provider navigation</p>",
    }),
  )
  await page.goto(`/login?returnTo=${encodeURIComponent(CONSENT_PATH)}`)
  await expect(page.locator(".account-social-button").first()).toHaveText(
    "Continue with Google",
  )
  await expect(
    page.getByRole("button", { name: "Continue with Apple", exact: true }),
  ).toBeEnabled()
  await page
    .getByRole("button", { name: "Continue with Google", exact: true })
    .click()
  await expect(page).toHaveURL(/accounts\.google\.com/u)
  expect(returnTo).toBe(CONSENT_PATH)
})

test("StrictMode completes once and preserves first-party MCP consent without approving it", async ({
  page,
  request,
}) => {
  const session = (await (
    await request.post("/api/accounts/login", { data: { email, password } })
  ).json()) as Record<string, unknown>
  let completions = 0
  const approvals: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/approve")) {
      approvals.push(req.url())
    }
  })
  await page.route("**/api/auth/social/complete", async (route) => {
    completions += 1
    await route.fulfill({
      json: { ...session, status: "authenticated", returnTo: CONSENT_PATH },
    })
  })
  await page.goto(`${CONSENT_PATH}?oauth_request=${ticket}`)
  await expect(page).toHaveURL(/\/login\?/u)
  expect(
    await page.evaluate(
      (key) => sessionStorage.getItem(key),
      CONSENT_HANDOFF_KEY,
    ),
  ).not.toBeNull()
  await page.goto(
    `/login?social=complete&returnTo=${encodeURIComponent(CONSENT_PATH)}`,
  )
  await expect(
    page.getByRole("heading", { name: "Connect an application", exact: true }),
  ).toBeVisible()
  await expect(page.getByTestId("oauth-native-account")).toContainText(email)
  expect(completions).toBe(1)
  expect(new URL(page.url()).searchParams.get("oauth_request")).toBe(ticket)
  await expect(
    page.getByRole("button", { name: "Allow access", exact: true }),
  ).toBeDisabled()
  expect(approvals).toEqual([])
})

test("existing-account linking requires a password and keeps the provider email read-only", async ({
  page,
  request,
}) => {
  const session = (await (
    await request.post("/api/accounts/login", { data: { email, password } })
  ).json()) as Record<string, unknown>
  const attempts: Array<string | undefined> = []
  await page.route("**/api/auth/social/complete", async (route) => {
    const submitted = (route.request().postDataJSON() as { password?: string })
      .password
    attempts.push(submitted)

    if (!submitted) {
      return route.fulfill({
        json: {
          status: "link_required",
          email,
          provider: "google",
          returnTo: "/studio",
        },
      })
    }

    if (submitted !== password) {
      return route.fulfill({
        status: 401,
        json: { error: "invalid-credentials" },
      })
    }

    return route.fulfill({
      json: { ...session, status: "authenticated", returnTo: "/studio" },
    })
  })
  await page.goto("/login?social=complete")
  const address = page.getByLabel("Email address", { exact: true })
  await expect(address).toHaveValue(email)
  await expect(address).toHaveAttribute("readonly", "")
  await page
    .getByLabel("Password", { exact: true })
    .fill("incorrect-password-2026")
  await page
    .getByRole("button", { name: "Connect account", exact: true })
    .click()
  await expect(page.getByRole("alert")).toContainText("does not match")
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Connect account", exact: true })
    .click()
  await expect(page).toHaveURL(/\/studio$/u)
  expect(attempts).toEqual([undefined, "incorrect-password-2026", password])
})

test("cancelled and expired callbacks retain a usable email fallback", async ({
  page,
}) => {
  await page.goto("/login?social=cancelled")
  await expect(page.getByRole("alert")).toContainText("cancelled")
  await expect(
    page.getByRole("button", { name: "Log in", exact: true }),
  ).toBeEnabled()
  await page.route("**/api/auth/social/complete", (route) =>
    route.fulfill({ status: 401, json: { error: "social-session-expired" } }),
  )
  await page.goto("/login?social=complete")
  await expect(page.getByRole("alert")).toContainText("expired")
  await expect(
    page.getByRole("button", { name: "Log in", exact: true }),
  ).toBeEnabled()
})

test("external Google mailbox guidance is localized and preserves MCP consent through email registration", async ({
  page,
}) => {
  await page.route("**/api/auth/social/complete", (route) =>
    route.fulfill({
      status: 401,
      json: { error: "social-email-verification-required" },
    }),
  )
  await page.goto(`${CONSENT_PATH}?oauth_request=${ticket}`)
  await expect(page).toHaveURL(/\/login\?/u)
  const pending = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    CONSENT_HANDOFF_KEY,
  )
  expect(pending).not.toBeNull()
  await page.goto(
    `/login?social=complete&returnTo=${encodeURIComponent(CONSENT_PATH)}&lng=he`,
  )
  await expect(page.getByRole("alert")).toContainText(
    "תחילה חשבון Tadazz באמצעות אימייל",
  )
  await expect(page.getByRole("alert")).toContainText("לאמת את הכתובת")
  await page.getByRole("button", { name: "יצירת חשבון", exact: true }).click()
  await expect(page).toHaveURL(/\/signup\?/u)
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(CONSENT_PATH)
  expect(
    await page.evaluate(
      (key) => sessionStorage.getItem(key),
      CONSENT_HANDOFF_KEY,
    ),
  ).toBe(pending)
  const address = `external-google-${Date.now()}@example.invalid`
  await page.locator('input[type="email"]').fill(address)
  await page.locator('input[type="password"]').fill(password)
  await page.locator(".account-submit").click()
  await expect(page).toHaveURL(/\/verify\?/u)
  const { code } = (
    JSON.parse(readFileSync(mail, "utf8")) as Record<string, { code: string }>
  )[address]
  await page.locator('input[type="email"]').fill(address)
  await page.locator('input[type="password"]').fill(password)
  await page.locator('input[autocomplete="one-time-code"]').fill(code)
  await page.locator(".account-submit").click()
  await expect(page).toHaveURL(/\/login\?/u)
  expect(
    await page.evaluate(
      (key) => sessionStorage.getItem(key),
      CONSENT_HANDOFF_KEY,
    ),
  ).toBe(pending)
  await page.locator('input[type="email"]').fill(address)
  await page.locator('input[type="password"]').fill(password)
  await page.locator(".account-submit").click()
  await expect(page.getByTestId("oauth-native-account")).toContainText(address)
  expect(new URL(page.url()).pathname).toBe(CONSENT_PATH)
  expect(new URL(page.url()).searchParams.get("oauth_request")).toBe(ticket)
})

test.describe("Apple device and Hebrew layout", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
  })
  test("Apple comes first, both buttons are reachable and branded assets load without overflow", async ({
    page,
  }, testInfo) => {
    await page.route("**/api/auth/mode", (route) =>
      route.fulfill({
        json: { accountsEnabled: true, socialProviders: ["google", "apple"] },
      }),
    )
    await page.goto("/login?lng=he")
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
    const buttons = page.locator(".account-social-button")
    await expect(buttons.first()).toHaveText("המשך עם Apple")
    await expect(buttons.nth(1)).toHaveText("המשך עם Google")
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 1 })
      expect(
        await button.evaluate(
          (element) => element.getBoundingClientRect().height,
        ),
      ).toBeGreaterThanOrEqual(44)
      expect(
        await button
          .locator("img")
          .evaluate((image) => (image as HTMLImageElement).naturalWidth),
      ).toBeGreaterThan(0)
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath("social-login-iphone-hebrew.png"),
      fullPage: true,
    })
    await page.locator(".account-submit").scrollIntoViewIfNeeded()
    await expect(page.locator(".account-submit")).toBeInViewport({ ratio: 1 })
  })
})
