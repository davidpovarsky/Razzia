import {
  expect,
  test,
  type Frame,
  type Page,
  type Route,
} from "@playwright/test"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { sign } from "hono/jwt"

const origin = "http://127.0.0.1:4310"
const fixtureSecret = "isolated-site-test-secret-at-least-32-characters"
const password = "Local-only-test-passphrase-2026"
const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const sessionUrl = `${origin}/api/auth/session`
const profileUrl = `${origin}/api/accounts/me`

interface FixtureAccess {
  token: string
  clientId: string
  expiresAt: number
}

function verificationCode(address: string): string {
  const messages: unknown = JSON.parse(readFileSync(mail, "utf8"))

  if (
    typeof messages !== "object" ||
    messages === null ||
    !(address in messages)
  ) {
    throw new Error("Missing isolated account verification mail")
  }

  const message: unknown = Reflect.get(messages, address)

  if (
    typeof message !== "object" ||
    message === null ||
    !("code" in message) ||
    typeof message.code !== "string" ||
    !/^\d{6}$/u.test(message.code)
  ) {
    throw new Error("Invalid isolated account verification mail")
  }

  return message.code
}

async function register(
  page: Page,
  shortAccess: boolean,
): Promise<FixtureAccess> {
  const address = `studio-renewal-${randomUUID()}@example.invalid`
  const issued: FixtureAccess[] = []
  // Keep the real local account, DB anchor and HttpOnly browser cookie.
  // Only the access token's deadline is shortened, using this original
  // fixture's public test secret. No product issuer or security gate changes.
  await page.route(
    `${origin}/api/accounts/login`,
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      const body: unknown = await response.json()

      if (
        typeof body !== "object" ||
        body === null ||
        !("token" in body) ||
        typeof body.token !== "string" ||
        !("clientId" in body) ||
        typeof body.clientId !== "string" ||
        !("expiresAt" in body) ||
        typeof body.expiresAt !== "number" ||
        !("role" in body) ||
        body.role !== "manager"
      ) {
        throw new Error("Invalid isolated login response")
      }

      const payload: unknown = JSON.parse(
        Buffer.from(body.token.split(".")[1] ?? "", "base64url").toString(
          "utf8",
        ),
      )

      if (
        typeof payload !== "object" ||
        payload === null ||
        !("sub" in payload) ||
        payload.sub !== body.clientId ||
        !("sid" in payload) ||
        typeof payload.sid !== "string" ||
        !("iat" in payload) ||
        typeof payload.iat !== "number" ||
        !("exp" in payload) ||
        payload.exp !== body.expiresAt ||
        !("role" in payload) ||
        payload.role !== "manager" ||
        "managedClientId" in payload
      ) {
        throw new Error("Invalid isolated manager claims")
      }

      const expiresAt = shortAccess
        ? Math.floor(Date.now() / 1000) + 60
        : body.expiresAt
      expect(
        shortAccess ? expiresAt < body.expiresAt : expiresAt === body.expiresAt,
      ).toBe(true)
      const token = shortAccess
        ? await sign(
            {
              sub: body.clientId,
              sid: payload.sid,
              role: "manager",
              iat: payload.iat,
              exp: expiresAt,
            },
            fixtureSecret,
            "HS256",
          )
        : body.token
      issued.push({ token, clientId: body.clientId, expiresAt })
      await route.fulfill({ response, json: { ...body, token, expiresAt } })
    },
    { times: 1 },
  )
  await page.goto("/signup?lng=en")
  await page.getByLabel("Email address", { exact: true }).fill(address)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Check your inbox." }),
  ).toBeVisible()
  await page.getByLabel("Six-digit code").fill(verificationCode(address))
  await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await expect(
    page.getByText("Email verified. You can now log in.", { exact: true }),
  ).toBeVisible()
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await expect(page).toHaveURL(`${origin}/studio`)
  await expect(page.locator(".workspace")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible()
  const access = issued.at(0)

  if (!access || issued.length !== 1) {
    throw new Error("Expected one isolated login")
  }

  expect(
    (await page.evaluate(() => localStorage.getItem("token"))) === access.token,
  ).toBe(true)
  const cookies = await page.context().cookies(`${origin}/api`)
  expect(
    cookies.some(
      (cookie) =>
        cookie.name === "tdz_account_refresh" &&
        cookie.httpOnly &&
        cookie.sameSite === "Strict" &&
        cookie.path === "/api",
    ),
  ).toBe(true)

  return access
}

async function refocus(page: Page) {
  // Exercise the existing Query focus observer and Studio focus handler.
  // This is a synthetic resume event, not a physical overnight observation.
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    window.dispatchEvent(new Event("focus"))
  })
}

async function reachRenewalBoundary(page: Page, access: FixtureAccess) {
  // Move only browser Date into the original 30-second renewal window.
  // Real timers, server time and every project timeout remain unchanged.
  await page.clock.setFixedTime(new Date((access.expiresAt - 20) * 1000))
  await refocus(page)
}

async function revoke(page: Page, access: FixtureAccess) {
  const response = await page.request.post(`${origin}/api/auth/logout`, {
    headers: {
      Origin: origin,
      Authorization: `Bearer ${access.token}`,
    },
    data: {},
  })
  expect(response.status()).toBe(200)
}

test.beforeEach(({ baseURL }) => {
  if (baseURL !== origin) {
    throw new Error(
      "Studio renewal controls require the original isolated site fixture",
    )
  }
})

const failures: Array<"503" | "network"> = ["503", "network"]

for (const failure of failures) {
  test(`Studio hides expired account content after transient ${failure} renewal failure and recovers through Retry`, async ({
    page,
  }) => {
    const access = await register(page, true)
    let blocked = true
    let loginNavigations = 0
    const onNavigation = (frame: Frame) => {
      if (
        frame === page.mainFrame() &&
        new URL(frame.url()).pathname === "/login"
      ) {
        loginNavigations += 1
      }
    }
    const renewalRoute = async (route: Route) => {
      if (!blocked) {
        await route.continue()

        return
      }

      if (failure === "503") {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"error":"fixture-temporary-unavailable"}',
        })
      } else {
        await route.abort("failed")
      }
    }
    page.on("framenavigated", onNavigation)

    try {
      await page.route(sessionUrl, renewalRoute)
      const attempted = page.waitForRequest(
        (request) =>
          request.url() === sessionUrl && request.method() === "POST",
      )
      await reachRenewalBoundary(page, access)
      await attempted
      await expect(
        page.getByText("Account service is unavailable.", { exact: true }),
      ).toBeVisible()
      await expect(page.locator(".workspace")).toHaveCount(0)
      await expect(page.locator(".account-fields")).toHaveCount(0)
      await expect(page).toHaveURL(`${origin}/studio`)
      expect(loginNavigations).toBe(0)
      expect(
        await page.evaluate(
          () => localStorage.getItem("tadazz.explicit-sign-out") === "1",
        ),
      ).toBe(false)

      blocked = false
      const renewedResponse = page.waitForResponse(
        (response) =>
          response.url() === sessionUrl &&
          response.request().method() === "POST" &&
          response.status() === 200,
      )
      await page.getByRole("button", { name: "Retry", exact: true }).click()
      const renewed: unknown = await (await renewedResponse).json()
      expect(
        typeof renewed === "object" &&
          renewed !== null &&
          "role" in renewed &&
          renewed.role === "manager" &&
          "clientId" in renewed &&
          renewed.clientId === access.clientId,
      ).toBe(true)
      await expect(page.locator(".workspace")).toBeVisible()
      await expect(
        page.getByRole("button", { name: "Sign out", exact: true }),
      ).toBeVisible()
      await expect(page).toHaveURL(`${origin}/studio`)
      expect(loginNavigations).toBe(0)
    } finally {
      page.off("framenavigated", onNavigation)
      await page.unroute(sessionUrl, renewalRoute)
    }
  })
}

test("Studio redirects after real fixture revocation makes renewal return a non-manager", async ({
  page,
}) => {
  const access = await register(page, true)
  await revoke(page, access)
  // The redirect destroys the previous document before Chromium can read its
  // response body. Inspect the real loopback response before delivering it
  // unchanged. Keep the browser's own URL, method and status checks below.
  let returnedRole: unknown = undefined
  await page.route(
    sessionUrl,
    async (route) => {
      const original = await route.fetch({ maxRedirects: 0 })
      const body: unknown = await original.json()
      returnedRole =
        typeof body === "object" && body !== null && "role" in body
          ? body.role
          : undefined
      await route.fulfill({ response: original })
    },
    { times: 1 },
  )
  const response = page.waitForResponse(
    (value) =>
      value.url() === sessionUrl &&
      value.request().method() === "POST" &&
      value.status() === 200,
  )
  await reachRenewalBoundary(page, access)
  await response
  expect(returnedRole).toBe("player")
  await expect.poll(() => new URL(page.url()).pathname).toBe("/login")
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/studio")
  await expect(page.locator(".workspace")).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "Welcome back.", exact: true }),
  ).toBeVisible()
})

test("Studio still redirects on a confirmed profile 401 while the access token is unexpired", async ({
  page,
}) => {
  const access = await register(page, false)
  await revoke(page, access)
  const rejected = page.waitForResponse(
    (response) => response.url() === profileUrl && response.status() === 401,
  )
  await refocus(page)
  await rejected
  await expect.poll(() => new URL(page.url()).pathname).toBe("/login")
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/studio")
  await expect(page.locator(".workspace")).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "Welcome back.", exact: true }),
  ).toBeVisible()
})
