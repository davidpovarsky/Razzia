// Fresh single-page visual acceptance of an existing completed synthetic journey.
// Does not replay gameplay, seed events, start servers or access production.
//
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const require = createRequire(
  new URL("../../extensions/package.json", import.meta.url),
)
const { chromium, expect } = require("@playwright/test")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const checks = []
let browser = undefined,
  output = undefined,
  geometry = undefined,
  priorJourney = undefined,
  fixture = undefined,
  prior = undefined,
  stage = "configuration",
  pageErrors = 0
const check = (condition, code) => {
  if (!condition) {
    const error = new Error(code)
    error.safeCode = code
    throw error
  }
}
const mark = (message) => {
  checks.push(message)
  console.log(message)
}
const receipt = (name, value) =>
  writeFileSync(resolve(output, name), JSON.stringify(value, null, 2), {
    mode: 0o600,
  })

try {
  check(
    process.env.ACTIVITY_TIMELINE_BASE &&
      process.env.ACTIVITY_TIMELINE_FIXTURE &&
      process.env.ACTIVITY_TIMELINE_PRIOR,
    "base-fixture-prior-required",
  )
  const url = new URL(process.env.ACTIVITY_TIMELINE_BASE)
  check(
    url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash,
    "isolated-loopback-origin-required",
  )
  const base = url.origin
  fixture = JSON.parse(
    readFileSync(resolve(process.env.ACTIVITY_TIMELINE_FIXTURE), "utf8"),
  )
  check(
    fixture.mode === "synthetic_acceptance" &&
      fixture.adminEmail === "activity-admin@example.test" &&
      fixture.customerEmail === "activity-customer@example.test" &&
      typeof fixture.adminId === "string",
    "existing-synthetic-fixture-required",
  )
  const previousBytes = readFileSync(
    resolve(process.env.ACTIVITY_TIMELINE_PRIOR),
  )
  prior = JSON.parse(previousBytes.toString("utf8"))
  check(
    prior.captureFailed === true &&
      Array.isArray(prior.checks) &&
      prior.checks.length === 7 &&
      Array.isArray(prior.pageErrors) &&
      prior.pageErrors.length === 0,
    "exact-failed-capture-receipt-required",
  )
  check(
    [prior.clientId, prior.roomId, prior.quizId].every(
      (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(id),
    ),
    "journey-identifiers-required",
  )
  priorJourney = {
    status: "failed_capture",
    receiptSha256: hash(previousBytes),
    completedChecks: prior.checks,
    pageErrors: 0,
    clientId: prior.clientId,
    roomId: prior.roomId,
    quizId: prior.quizId,
  }
  output = resolve(
    process.env.ACTIVITY_TIMELINE_OUTPUT ??
      "./activity-acceptance/timeline-capture",
  )
  mkdirSync(output, { recursive: true, mode: 0o700 })

  stage = "fresh-browser"
  let launch = { headless: true }

  if (process.env.ACTIVITY_BROWSER_EXECUTABLE) {
    launch.executablePath = resolve(process.env.ACTIVITY_BROWSER_EXECUTABLE)
  } else if (process.env.ACTIVITY_BROWSER_MODULE) {
    const { default: runtime } = await import(
      pathToFileURL(resolve(process.env.ACTIVITY_BROWSER_MODULE)).href
    )
    launch = {
      ...launch,
      executablePath: await runtime.executablePath(),
      args: runtime.args.filter(
        (arg) =>
          !/^--(?:disable-web-security|ignore-certificate-errors(?:-spki-list)?|allow-running-insecure-content|unsafely-treat-insecure-origin-as-secure)(?:=|$)/u.test(
            arg,
          ),
      ),
    }
  }

  browser = await chromium.launch(launch)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.setDefaultNavigationTimeout(45000)
  page.on("pageerror", () => {
    pageErrors += 1
  })

  stage = "fixture-login"
  await page.goto(`${base}/login?returnTo=/studio/activity&lng=en`, {
    waitUntil: "domcontentloaded",
  })
  await page
    .getByLabel("Email address", { exact: true })
    .fill(fixture.adminEmail)
  await page
    .getByLabel("Password", { exact: true })
    .fill("Activity-Acceptance-2026!")
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page
    .getByRole("heading", { name: "Activity intelligence", exact: true })
    .waitFor()
  const identity = await page.evaluate(async () => {
    const headers = {
      Authorization: `Bearer ${localStorage.getItem("token")}`,
    }
    const [me, caps] = await Promise.all([
      fetch("/api/accounts/me", { headers }),
      fetch("/api/activity/capabilities", { headers }),
    ])
    const account = await me.json(),
      capabilities = await caps.json()

    return {
      ok: me.ok && caps.ok,
      accountId: account.id,
      verified: account.verified,
      environment: capabilities.environment,
      enabled: capabilities.enabled,
      role: capabilities.role,
    }
  })
  check(
    identity.ok &&
      identity.accountId === fixture.adminId &&
      identity.verified === true &&
      identity.environment === "test" &&
      identity.enabled === true &&
      identity.role === "activity_admin",
    "retained-fixture-identity-mismatch",
  )
  await page
    .getByRole("button", { name: "Essential only", exact: true })
    .click()
  mark(
    "Fresh single-page browser authenticated against the retained verified synthetic test fixture",
  )

  stage = "exact-client-timeline"
  await page
    .getByLabel("Activity type", { exact: true })
    .selectOption("automated_test")
  await page.getByRole("tab", { name: "Customers", exact: true }).click()
  await page
    .getByLabel("Search customer name, email or ID", { exact: true })
    .fill(prior.clientId)
  await expect(
    page.getByRole("button", { name: "View timeline", exact: true }),
  ).toHaveCount(1)
  const timelineResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
      `/api/activity/customers/${prior.clientId}/timeline`,
  )
  await page.getByRole("button", { name: "View timeline", exact: true }).click()
  const response = await timelineResponse
  check(response.status() === 200, "timeline-response-not-successful")
  const timeline = await response.json()
  check(
    Array.isArray(timeline.items) &&
      timeline.items.every(
        (event) =>
          event.tenantId === fixture.adminId &&
          event.clientId === prior.clientId &&
          event.actorClass === "automated_test",
      ),
    "timeline-identity-or-classification-mismatch",
  )
  const ended = timeline.items.find(
    (event) => event.name === "room.ended" && event.roomId === prior.roomId,
  )
  check(
    ended?.source === "server" &&
      ended.evidence === "server_confirmed" &&
      ended.outcome === "success" &&
      ended.metadata.peakParticipants >= 1 &&
      ended.metadata.durationMs > 0,
    "completed-room-evidence-missing",
  )
  const roomEnded = page.getByRole("button", {
    name: "Details: Room ended",
    exact: true,
  })
  await expect(roomEnded).toBeVisible()
  await expect(
    page.locator('.activity-intelligence [role="alert"]:visible'),
  ).toHaveCount(0)
  await expect(
    page.getByRole("tabpanel").getByText("Loading activity…", { exact: true }),
  ).toHaveCount(0)
  check(pageErrors === 0, "browser-page-error")
  mark(
    "Exact prior client timeline contains the persisted server-confirmed completed room and renders without alerts",
  )

  stage = "viewport-capture"
  await roomEnded.scrollIntoViewIfNeeded()
  await page.bringToFront()
  await page.addStyleTag({
    content:
      'body::after{content:"SYNTHETIC QA · retained journey · fresh timeline capture";position:fixed;top:0;right:0;z-index:2147483647;background:#5b21b6;color:white;font:11px sans-serif;padding:5px 10px;pointer-events:none}',
  })
  geometry = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    document: {
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    },
    devicePixelRatio,
    visibility: document.visibilityState,
  }))
  const common = {
    mode: "synthetic_acceptance_timeline_capture",
    priorJourney,
    accountId: fixture.adminId,
    browserVersion: browser.version(),
    geometry,
  }
  receipt("progress.json", {
    ...common,
    status: "awaiting_screenshot",
    checks,
    pageErrors,
  })
  const imagePath = resolve(output, "synthetic-retained-client-timeline.png")
  await page.screenshot({
    path: imagePath,
    fullPage: false,
    animations: "disabled",
    timeout: 15000,
  })
  const png = readFileSync(imagePath)
  check(
    png.length > 100 &&
      png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "viewport-image-invalid",
  )
  check(
    pageErrors === 0 &&
      context.pages().length === 1 &&
      browser.contexts().length === 1,
    "single-page-capture-boundary-failed",
  )
  mark("Fresh browser captured the tested timeline viewport successfully")
  receipt("result.json", {
    ...common,
    status: "passed",
    completedAt: new Date().toISOString(),
    checks,
    pageErrors,
    screenshot: {
      file: "synthetic-retained-client-timeline.png",
      bytes: png.length,
      sha256: hash(png),
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
    },
    qualification:
      "This is a separate timeline-capture acceptance. The original journey remains a failed-capture attempt with seven completed checks; gameplay was not repeated here.",
  })
  console.log(
    JSON.stringify({
      passed: checks.length,
      mode: "timeline_capture_only",
      output,
    }),
  )
} catch (error) {
  process.exitCode = 1
  const code = error.safeCode ?? `timeline-capture-failed-at-${stage}`

  if (output) {
    receipt("failure.json", {
      mode: "synthetic_acceptance_timeline_capture",
      status: "failed",
      completedAt: new Date().toISOString(),
      stage,
      code,
      checks,
      pageErrors,
      geometry,
      priorJourney,
    })
  }

  console.error(`Timeline capture acceptance failed: ${code}`)
} finally {
  await browser?.close()
}
