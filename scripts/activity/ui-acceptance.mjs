/** Real local API + original site + headless browser. Synthetic isolated accounts only. */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import {
  mkdirSync,
  mkdtempSync,
  createWriteStream,
  writeFileSync,
  readFileSync,
} from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const output = resolve(
  process.env.ACTIVITY_UI_OUTPUT ?? `${root}/../activity-acceptance/ui`,
)
mkdirSync(output, { recursive: true })
const data = mkdtempSync(`${output}/activity-acceptance-fixture-`)
const apiPort = Number(process.env.ACTIVITY_UI_API_PORT ?? 49381)
const webPort = Number(process.env.ACTIVITY_UI_WEB_PORT ?? 49382)
const env = {
  ...process.env,
  NODE_ENV: "test",
  CONFIG_PATH: data,
  TADAZZ_SITE_ENABLED: "true",
  SOCKET_PORT: String(apiPort),
  WEB_PORT: String(webPort),
}
const children = []
const start = (name, command, { args, cwd = root } = {}) => {
  const log = createWriteStream(resolve(output, `${name}.log`))
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.pipe(log)
  child.stderr.pipe(log)
  children.push(child)

  return child
}
const ready = async (url) => {
  {
    async function probeReadiness(attempt) {
      if (!(attempt < 120)) {
        return false
      }

      try {
        const response = await fetch(url)

        if (response.ok) {
          return true
        }
      } catch {
        // A readiness probe may fail before the local listener accepts requests.
      }

      await new Promise((done) => {
        setTimeout(done, 500)
      })

      return probeReadiness(attempt + 1)
    }

    if (await probeReadiness(0)) {
      return
    }
  }
  throw new Error(`Service not ready: ${url}`)
}
const require = createRequire(
  new URL("../../extensions/package.json", import.meta.url),
)
const { chromium, expect } = require("@playwright/test")
let browser = undefined,
  page = undefined
const checks = [],
  errors = []

try {
  start("api", process.execPath, {
    args: [
      "--import",
      resolve(root, "extensions/node_modules/tsx/dist/loader.mjs"),
      "scripts/activity/serve-test-fixture.ts",
    ],
  })
  await ready(`http://127.0.0.1:${apiPort}/api/activity/collect`)
  start("vite", process.execPath, {
    args: [
      "--experimental-strip-types",
      "node_modules/vite/bin/vite.js",
      "--config",
      "../../extensions/site.vite.config.ts",
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
    ],
    cwd: resolve(root, "packages/web"),
  })
  await ready(`http://127.0.0.1:${webPort}`)
  let launch = { headless: true }

  if (process.env.ACTIVITY_BROWSER_MODULE) {
    const { default: runtime } = await import(
      pathToFileURL(resolve(process.env.ACTIVITY_BROWSER_MODULE)).href
    )
    launch = {
      ...launch,
      executablePath: await runtime.executablePath(),
      args: runtime.args.filter((arg) => arg !== "--disable-web-security"),
    }
  } else if (process.env.ACTIVITY_BROWSER_EXECUTABLE) {
    launch.executablePath = process.env.ACTIVITY_BROWSER_EXECUTABLE
  }

  browser = await chromium.launch(launch)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1080 },
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
  })
  page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.setDefaultNavigationTimeout(45000)
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().includes("/api/")) {
      console.log("API", response.status(), new URL(response.url()).pathname)
    }
  })
  const requests = []
  page.on("request", (request) => {
    if (
      request.url().includes("/api/activity/collect") &&
      request.method() === "POST"
    ) {
      requests.push(request.postDataJSON())
    }
  })
  const base = `http://127.0.0.1:${webPort}`
  await page.goto(`${base}/login?returnTo=/studio/activity&lng=en`)
  await page
    .getByLabel("Email address", { exact: true })
    .fill("activity-admin@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("Activity-Acceptance-2026!")
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page
    .getByRole("heading", { name: "Activity intelligence", exact: true })
    .waitFor({ timeout: 20000 })
  expect(requests.length).toBe(0)
  checks.push(
    "Real login; allowed admin navigation; no optional telemetry before consent",
  )
  await page
    .getByRole("button", { name: "Allow optional measurement", exact: true })
    .click()
  await expect.poll(() => requests.length).toBeGreaterThan(0)
  await page
    .getByLabel("Activity type", { exact: true })
    .selectOption("automated_test")
  await expect(
    page.getByText("No confirmed payments in this period", { exact: true }),
  ).toBeVisible()
  await page.evaluate(() => {
    const label = document.createElement("div")
    label.textContent = "SYNTHETIC ACCEPTANCE · isolated local API"
    label.style.cssText =
      "position:fixed;top:0;right:0;z-index:99999;background:#5b21b6;color:white;font:11px sans-serif;padding:5px 10px;pointer-events:none"
    document.body.append(label)
  })
  await page.screenshot({
    path: resolve(output, "synthetic-overview-desktop.png"),
    fullPage: true,
  })
  checks.push(
    "Default customer boundary; automated-test filter; overview with truthful empty revenue",
  )
  const receipt = await page.evaluate(async () => {
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${localStorage.getItem("token")}`,
    }
    const events = Array.from({ length: 25 }, (_, index) => ({
      eventId: crypto.randomUUID(),
      name: index === 0 ? "error.client" : "page.viewed",
      occurredAt: new Date().toISOString(),
      metadata:
        index === 0
          ? { reasonCode: "unknown", component: "unknown", pageKey: "studio" }
          : { pageKey: "studio" },
    }))
    async function sendActivityBatch(batch) {
      if (!(batch < 3)) {
        return 202
      }

      const response = await fetch("/api/activity/collect", {
        method: "POST",
        headers,
        body: JSON.stringify({
          schemaVersion: 1,
          consent: "granted",
          events: events.map((event) => ({
            ...event,
            eventId: crypto.randomUUID(),
          })),
        }),
      })

      if (response.status !== 202) {
        return response.status
      }

      return sendActivityBatch(batch + 1)
    }

    return await sendActivityBatch(0)
  })
  expect(receipt).toBe(202)
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const query = new URLSearchParams({
            from: new Date(Date.now() - 86_400_000).toISOString(),
            to: new Date(Date.now() + 60_000).toISOString(),
            timezone: "UTC",
            actorClass: "automated_test",
            mode: "all",
            source: "all",
            limit: "200",
          })
          const response = await fetch(`/api/activity/events?${query}`, {
            headers: {
              Authorization: `Bearer ${localStorage.getItem("token")}`,
            },
          })

          return (await response.json()).items?.length ?? 0
        }),
      { timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(75)
  await page.getByRole("tab", { name: "Live activity", exact: true }).click()
  await page.getByRole("button", { name: "Pause", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Resume live updates", exact: true }),
  ).toBeVisible()
  await page
    .getByRole("row")
    .filter({ hasText: "Browser observed" })
    .getByRole("button", { name: /^Details:/ })
    .first()
    .click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(
    page.getByRole("dialog").getByText("Browser observed", { exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: resolve(output, "synthetic-event-detail.png"),
    fullPage: true,
  })
  await page.getByRole("button", { name: "Close details", exact: true }).click()
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.getByText("Page 2", { exact: false })).toBeVisible()
  await page
    .getByRole("button", { name: "Resume live updates", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible()
  checks.push(
    "Real stored activity; detail evidence; live pause/resume; durable pagination",
  )
  await page.getByRole("tab", { name: "Customers", exact: true }).click()
  await page
    .getByRole("button", { name: "View timeline", exact: true })
    .first()
    .click()
  await expect(
    page.getByRole("button", { name: "Back to customers", exact: true }),
  ).toBeVisible()
  await page
    .getByRole("tab", { name: "Conversion funnel", exact: true })
    .click()
  await page.getByLabel("Count by", { exact: true }).selectOption("session")
  await page.getByLabel("Conversion window", { exact: true }).selectOption("72")
  await page.screenshot({
    path: resolve(output, "synthetic-funnel.png"),
    fullPage: true,
  })
  await page.getByRole("tab", { name: "Errors & health", exact: true }).click()
  await page.getByLabel("Event", { exact: true }).selectOption("error.client")
  await expect(
    page.getByRole("heading", { name: "Request latency", exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: resolve(output, "synthetic-health.png"),
    fullPage: true,
  })
  checks.push("Customer timeline, conversion window and health/error views")
  await page.getByRole("tab", { name: "Overview", exact: true }).click()
  await page.locator(".activity-export summary").click()
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download CSV", exact: true }).click()
  const download = await downloaded
  await download.saveAs(resolve(output, "synthetic-export.csv"))
  expect(
    readFileSync(resolve(output, "synthetic-export.csv"), "utf8"),
  ).toContain("eventId")
  await page.locator(".activity-export summary").click()
  checks.push("Authorized CSV download")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page
        .locator("#studio-navigation")
        .evaluate((element) => element.getBoundingClientRect().right),
    )
    .toBeLessThanOrEqual(0)
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click()
  await expect(
    page.getByRole("dialog", { name: "Studio navigation", exact: true }),
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Close navigation", exact: true })
    .click()
  await expect
    .poll(() =>
      page
        .locator("#studio-navigation")
        .evaluate((element) => element.getBoundingClientRect().right),
    )
    .toBeLessThanOrEqual(0)
  await page.screenshot({
    path: resolve(output, "synthetic-overview-mobile.png"),
    fullPage: true,
  })
  const overflowing = await page
    .locator(".activity-intelligence")
    .evaluate((element) => element.scrollWidth > element.clientWidth + 2)
  expect(overflowing).toBe(false)
  await page.setViewportSize({ width: 834, height: 1112 })
  await page.goto(`${base}/studio/activity?lng=he`)
  await page
    .getByRole("heading", { name: "תמונת פעילות", exact: true })
    .waitFor()
  await expect(page.locator(".activity-intelligence")).toHaveAttribute(
    "dir",
    "rtl",
  )
  await page
    .getByLabel("סוג פעילות", { exact: true })
    .selectOption("automated_test")
  await page.screenshot({
    path: resolve(output, "synthetic-overview-hebrew-ipad.png"),
    fullPage: true,
  })
  checks.push("390px mobile fit; Hebrew RTL at iPad width")
  await page.getByRole("button", { name: /^העדפות פרטיות/ }).click()
  await page
    .getByRole("button", { name: "כיבוי מדידה אופציונלית", exact: true })
    .click()
  const before = requests.length
  await page.goto(`${base}/studio/activity?lng=en`)
  await page
    .getByRole("heading", { name: "Activity intelligence", exact: true })
    .waitFor()
  expect(requests.length).toBe(before)
  expect(
    (await context.cookies()).some(
      (cookie) => cookie.name.includes("activity") && cookie.httpOnly,
    ),
  ).toBe(false)
  checks.push(
    "Consent revocation clears HttpOnly analytics cookie and prevents subsequent observations",
  )
  const deniedContext = await browser.newContext({ locale: "en-US" }),
    denied = await deniedContext.newPage()
  await denied.goto(`${base}/login?returnTo=/studio/activity&lng=en`)
  await denied
    .getByLabel("Email address", { exact: true })
    .fill("activity-customer@example.test")
  await denied
    .getByLabel("Password", { exact: true })
    .fill("Activity-Acceptance-2026!")
  await denied.getByRole("button", { name: "Log in", exact: true }).click()
  await expect(
    denied.getByRole("heading", {
      name: "Administrator access required",
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 })
  await expect(
    denied.getByRole("link", { name: "Activity intelligence", exact: true }),
  ).toHaveCount(0)
  await denied.screenshot({
    path: resolve(output, "synthetic-denied-manager.png"),
    fullPage: true,
  })
  checks.push(
    "Ordinary authenticated manager denied with no analytics navigation or data",
  )
  expect(errors).toEqual([])
  const report = {
    mode: "synthetic_acceptance",
    completedAt: new Date().toISOString(),
    checks,
    pageErrors: errors,
    fixture: JSON.parse(readFileSync(resolve(data, "fixture.json"), "utf8")),
  }
  writeFileSync(resolve(output, "result.json"), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ passed: checks.length, output }))
} catch (error) {
  if (page) {
    await page
      .screenshot({
        path: resolve(output, "synthetic-failure.png"),
        fullPage: true,
      })
      .catch(() => undefined)
    writeFileSync(
      resolve(output, "failure-page.txt"),
      await page
        .locator("body")
        .innerText()
        .catch(() => "unavailable"),
    )
  }

  writeFileSync(
    resolve(output, "failure.json"),
    JSON.stringify(
      { error: String(error), stack: error.stack, checks, pageErrors: errors },
      null,
      2,
    ),
  )
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  for (const child of children) {
    child.kill("SIGTERM")
  }
}
