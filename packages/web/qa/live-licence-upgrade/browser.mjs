// Real browser, isolated UI fixture with a synthetic billing provider. No payment is sent.
import { createServer } from "../../node_modules/vite/dist/node/index.js"
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js"
import { createRequire } from "node:module"
import { realpathSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
const root = fileURLToPath(new URL("../../../../", import.meta.url))
const fixture = fileURLToPath(new URL("./", import.meta.url))
const e2eRequire = createRequire(resolve(root, "packages/e2e/package.json"))
const { chromium } = e2eRequire("@playwright/test")
const out = resolve(root, "live-upgrade-browser-evidence")
await mkdir(out, { recursive: true })
const server = await createServer({
  configFile: false,
  root: fixture,
  plugins: [react()],
  resolve: {
    alias: {
      "@razzia/web": resolve(root, "packages/web/src"),
      "@razzia/common": resolve(root, "packages/common/src"),
      "@razzia/extensions": resolve(root, "extensions/src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react-i18next",
      "i18next",
      "@tanstack/react-query",
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: { allow: [root, realpathSync(resolve(root, "node_modules"))] },
  },
  cacheDir: resolve(out, "vite-cache"),
})
await server.listen()
const address = server.httpServer.address()
const origin = "http://127.0.0.1:" + address.port
const browser = await chromium.launch({ headless: true })

try {
  for (const [surface, language, width] of [
    ["host", "en", 1280],
    ["account", "he", 768],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 820 },
    })
    const page = await context.newPage()
    let paid = false
    let pending = false
    let checkoutCalls = 0
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    const checkoutId = "cs_test_FixtureUpgrade0001"
    const checkoutUrl = "https://checkout.stripe.com/c/pay/" + checkoutId
    let interceptedProvider = 0
    await context.route(
      (url) => url.origin === "https://checkout.stripe.com",
      (route) => {
        interceptedProvider += 1
        console.log("Fixture provider intercepted", route.request().url())

        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><meta charset=utf-8><button data-testid=fixture-provider>Fixture provider — no payment</button>",
        })
      },
    )
    await context.route("**/api/billing**", async (route) => {
      const path = new URL(route.request().url()).pathname

      if (path === "/api/billing/config") {
        return route.fulfill({ json: { enabled: true } })
      }

      if (path === "/api/billing/checkout") {
        const body = route.request().postDataJSON()
        assert.equal(body.grantId, "fixture-grant")
        assert.equal(body.planId, "upgrade-20-50")
        assert.equal(body.currency, "GBP")
        assert.equal(body.gameId, undefined)
        checkoutCalls += 1
        pending = true

        return route.fulfill({
          json: {
            provider: "stripe",
            completed: false,
            transactionId: checkoutId,
            checkoutUrl,
            environment: "sandbox",
            clientToken: "",
          },
        })
      }

      if (path === "/api/billing/checkout/" + checkoutId) {
        return route.fulfill({
          json: { completed: paid, status: paid ? "completed" : "pending" },
        })
      }

      return route.fulfill({
        json: {
          enabled: true,
          configured: true,
          environment: "sandbox",
          currencies: ["GBP"],
          plans: [],
          grants: [],
          hasCustomer: false,
          subscriptions: [],
          eventLicences: [
            {
              id: "fixture-grant",
              sourceQuizId: "fixture-quiz",
              status: "active",
              expiresAt: Date.now() + 86400000,
              participants: paid ? 50 : 20,
            },
          ],
          games: [
            {
              gameId: "fixture-room",
              licenceId: "fixture-grant",
              roomMode: "live",
              started: true,
              participants: 20,
              participantLimit: paid ? 50 : 20,
              phoneSeconds: 0,
              phoneMinutes: 0,
            },
          ],
          licenceUpgradeOffers: paid
            ? []
            : [
                {
                  grantId: "fixture-grant",
                  planId: "upgrade-20-50",
                  currency: "GBP",
                  participants: 50,
                  amountMinor: 2000,
                  ...(pending
                    ? {
                        pendingRequestId:
                          "11111111-1111-4111-8111-111111111111",
                      }
                    : {}),
                },
              ],
        },
      })
    })
    await page.goto(origin + "/?surface=" + surface + "&language=" + language)
    await page
      .getByTestId(surface + "-upgrade-licence")
      .click({ timeout: 15000 })
    await page.getByRole("dialog").waitFor()
    await page.screenshot({
      path: resolve(out, surface + "-" + language + "-offer.png"),
    })
    await page
      .getByRole("dialog")
      .getByRole("button")
      .filter({ hasText: "20.00" })
      .click()
    const link = page.getByTestId("licence-upgrade-checkout-link")
    await link.waitFor()
    assert.equal(await link.getAttribute("target"), "_blank")
    assert.equal(await link.getAttribute("href"), checkoutUrl)
    const originalUrl = page.url()
    const popupPromise = context.waitForEvent("page")
    await link.click()
    const popup = await popupPromise
    await popup.waitForLoadState()
    console.log("Popup URL", popup.url(), "intercepted", interceptedProvider)
    await popup.getByTestId("fixture-provider").waitFor({ timeout: 6000 })
    assert.equal(interceptedProvider, 1)
    paid = true
    await popup.close()
    await page
      .getByRole("dialog")
      .getByRole("button")
      .filter({ hasText: language === "he" ? "רענון" : "Refresh" })
      .click()
    await page
      .getByText(
        language === "he"
          ? "התשלום אושר. מכסת המשתתפים הוגדלה."
          : "Payment confirmed. Your participant limit has been increased.",
      )
      .waitFor({ timeout: 10000 })
    assert.equal(page.url(), originalUrl)
    assert.equal(
      await page.getByTestId("fixture-live-room").textContent(),
      "Room 123456 · Question 4 · Score 850",
    )
    assert.equal(checkoutCalls, 1)
    assert.deepEqual(errors, [])
    await page.screenshot({
      path: resolve(out, surface + "-" + language + "-confirmed.png"),
    })
    console.log(
      "PASS",
      surface,
      language,
      "checkout calls",
      checkoutCalls,
      "room unchanged",
    )
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}
