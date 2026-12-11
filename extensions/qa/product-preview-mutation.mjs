import { chromium, expect } from "@playwright/test"
import { writeFileSync } from "node:fs"
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({
  locale: "en-US",
  viewport: { width: 1440, height: 1000 },
})
const out = "../docs/quality-lab/product-evidence-20261207"
const result = {
  at: new Date().toISOString(),
  browser: browser.version(),
  evidenceType:
    "isolated browser failure injection then real resource recovery",
  fault: {
    kind: "known missing native CSS",
    path: "required native CSS on API and public fallback",
    hits: [],
    status: 404,
  },
  checks: [],
}

try {
  await page.route("**/renderer.css", (route) => {
    result.fault.hits.push(route.request().url())

    return route.fulfill({
      status: 404,
      body: "Intentional isolated Quality Lab mutation",
    })
  })
  await page.goto("http://127.0.0.1:39521/?view=preview&game=the-big-12")
  await expect(page.locator(".game-preview-message")).toContainText(
    "Preview unavailable",
    { timeout: 30000 },
  )
  expect(result.fault.hits.length).toBe(2)
  let detected = false

  try {
    await expect(
      page.locator(
        '[data-native-application-preview][data-preview-ready="true"]',
      ),
    ).toBeVisible({ timeout: 1200 })
  } catch (error) {
    detected = true
    result.originalAcceptanceFailure = String(error)
  }

  expect(detected).toBe(true)
  result.checks.push({
    name: "normal native-ready acceptance fails for missing required CSS",
    status: "PASS",
  })
  await page.screenshot({ path: `${out}/preview-mutation-detected.png` })
  await page.unroute("**/renderer.css")
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(
    page.locator(
      '[data-native-application-preview][data-preview-ready="true"]',
    ),
  ).toBeVisible({ timeout: 15000 })
  result.checks.push({
    name: "retry recovers using original CSS and renderer from server",
    status: "PASS",
  })
  await page.screenshot({ path: `${out}/preview-mutation-recovered.png` })
  result.status = "PASS"
} catch (e) {
  result.status = "FAIL"
  result.error = String(e)
  result.buttons = await page.getByRole("button").allTextContents()
  await page
    .screenshot({ path: `${out}/preview-mutation-failure.png` })
    .catch(() => {
      /* Preserve the primary failure if its screenshot cannot be saved. */
    })
  process.exitCode = 1
} finally {
  writeFileSync(
    `${out}/preview-mutation-results.json`,
    JSON.stringify(result, null, 2),
  )
  console.log(JSON.stringify(result))
  await browser.close()
}
