// Phase 1 only: explicitly marked production QA browser acceptance.
// Prepare freely; execute only after the release owner's row-preservation gate.
// No account/session creation, business writes, payment, room, email or revocation.
//
import { createRequire } from "node:module"
import { readFileSync, lstatSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const BASE = "https://tadazz.com"
const QA = "f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42"
const require = createRequire(
  new URL("../../extensions/package.json", import.meta.url),
)
const { chromium, expect } = require("@playwright/test")
const checks = [],
  pending = new Set(),
  statuses = new Set(),
  latestRequests = new WeakMap(),
  requestFailures = new WeakMap(),
  inspectedRequests = new WeakSet(),
  acceptedPageIds = new Set()
let browser = undefined,
  context = undefined,
  page = undefined,
  token = "",
  output = undefined,
  stage = "configuration",
  fatal = "",
  substep = "configuration",
  responseProblem = null,
  cancelledResponses = 0
let consent = false,
  collectorPosts = 0,
  acceptedPosts = 0,
  pageErrors = 0,
  healthReads = 0
let lastOverview = undefined,
  eventCount = 0
const fail = (code) => {
  const error = new Error(code)
  error.safeCode = code
  throw error
}
const assert = (condition, code) => {
  if (!condition) {
    fail(code)
  }
}
const mark = (message) => {
  checks.push(message)
  console.log(message)
}
const privateText = (path) => {
  const stat = lstatSync(path)
  assert(stat.isFile() && (stat.mode & 0o077) === 0, "private-file-permissions")

  return readFileSync(path, "utf8")
}
const bounded = async (promise, code, milliseconds = 10000) => {
  let deadline = undefined

  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        deadline = setTimeout(() => {
          const error = new Error(code)
          error.safeCode = code
          reject(error)
        }, milliseconds)
      }),
    ])
  } finally {
    clearTimeout(deadline)
  }
}
const progress = (name) => {
  substep = name
  console.log(`STEP ${stage}: ${name}`)
  writeReport("progress.json", {
    mode: "production_synthetic_tenant_phase1",
    stage,
    substep,
    observedAt: new Date().toISOString(),
    completedChecks: checks.length,
    pendingResponses: pending.size,
    acceptedPosts,
    pageErrors,
    cancelledResponses,
  })
}
const awaitResponses = async () => {
  progress("response-inspections")
  await bounded(
    Promise.all([...pending]),
    "activity-response-drain-timeout",
    16000,
  )
  assert(!fatal, fatal || "response-boundary")
}
const writeReport = (name, report) => {
  if (output) {
    writeFileSync(resolve(output, name), JSON.stringify(report, null, 2), {
      mode: 0o600,
    })
  }
}
const timer = setTimeout(() => {
  fatal = "acceptance-deadline"

  if (browser) {
    void bounded(browser.close(), "deadline-browser-close-timeout").catch(
      () => undefined,
    )
  }
}, 8 * 60_000)
timer.unref()

try {
  assert(
    process.env.ACTIVITY_PRODUCTION_UI_RUN === "1",
    "execution-gate-required",
  )
  assert(process.env.ACTIVITY_PRODUCTION_FIXTURE, "private-fixture-required")
  const fixture = JSON.parse(
    privateText(resolve(process.env.ACTIVITY_PRODUCTION_FIXTURE)),
  )
  assert(
    fixture.schemaVersion === 1 && fixture.accountId === QA,
    "fixture-account-mismatch",
  )
  assert(
    fixture.expectedEnvironment === "production",
    "fixture-environment-mismatch",
  )
  assert(
    typeof fixture.foreignTenantId === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/u.test(fixture.foreignTenantId) &&
      fixture.foreignTenantId !== QA,
    "foreign-tenant-required",
  )
  assert(typeof fixture.tokenFile === "string", "private-token-file-required")
  token = privateText(resolve(fixture.tokenFile)).trim()
  assert(token.length >= 20 && token.length <= 8192, "invalid-session-token")
  let claims = undefined

  try {
    claims = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    )
  } catch {
    fail("invalid-session-claims")
  }

  assert(
    claims.sub === QA && claims.role === "manager",
    "session-account-mismatch",
  )
  const now = Math.floor(Date.now() / 1000)
  assert(
    claims.exp > now + 600 && claims.exp <= now + 7200,
    "session-must-have-10-to-120-minutes-remaining",
  )
  output = resolve(
    process.env.ACTIVITY_PRODUCTION_UI_OUTPUT ??
      "./activity-acceptance/production-ui",
  )
  mkdirSync(output, { recursive: true, mode: 0o700 })

  stage = "browser-start"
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
  context = await browser.newContext({
    viewport: { width: 1440, height: 1080 },
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
    serviceWorkers: "block",
  })
  context.setDefaultTimeout(20000)
  context.setDefaultNavigationTimeout(45000)

  stage = "identity-and-scope"
  const auth = { Authorization: `Bearer ${token}` }
  const meResponse = await context.request.get(`${BASE}/api/accounts/me`, {
    headers: auth,
    maxRedirects: 0,
  })
  assert(meResponse.status() === 200, "account-read-denied")
  const me = await meResponse.json()
  assert(me.id === QA && me.verified === true, "verified-qa-account-required")

  if (fixture.expectedEmail) {
    assert(me.email === fixture.expectedEmail, "qa-email-mismatch")
  }

  const capResponse = await context.request.get(
    `${BASE}/api/activity/capabilities`,
    { headers: auth, maxRedirects: 0 },
  )
  assert(capResponse.status() === 200, "capabilities-denied")
  const cap = await capResponse.json()
  assert(
    cap.enabled === true &&
      cap.role === "activity_admin" &&
      cap.scope === "tenant" &&
      cap.environment === "production" &&
      cap.tenantIds?.length === 1 &&
      cap.tenantIds[0] === QA,
    "exact-qa-tenant-scope-required",
  )
  assert(
    cap.browserTracking === "consent_required",
    "consent-collector-required",
  )
  mark("Verified synthetic account and exact single-tenant administrator scope")

  // A fresh, non-persistent context never reads or alters a user's browser session.
  await context.addInitScript(
    ({ origin, sessionToken }) => {
      if (location.origin === origin) {
        localStorage.setItem("token", sessionToken)
      }
    },
    { origin: BASE, sessionToken: token },
  )
  await context.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      method = request.method()

    if (url.origin !== BASE && request.headers().authorization) {
      fatal = "cross-origin-authorization-blocked"

      return route.abort("blockedbyclient")
    }

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      let valid =
        url.origin === BASE &&
        url.pathname === "/api/activity/collect" &&
        method === "POST" &&
        consent

      try {
        const body = request.postDataJSON()
        valid &&=
          body.schemaVersion === 1 &&
          body.consent === "granted" &&
          Object.keys(body).every((key) =>
            ["schemaVersion", "consent", "events"].includes(key),
          ) &&
          Array.isArray(body.events) &&
          body.events.length <= 25 &&
          body.events.every(
            (event) =>
              ["page.viewed", "error.client"].includes(event.name) &&
              Object.keys(event).every((key) =>
                ["eventId", "name", "occurredAt", "metadata"].includes(key),
              ),
          )
      } catch {
        valid = false
      }

      if (!valid) {
        fatal = "unapproved-write-blocked"

        return route.abort("blockedbyclient")
      }

      collectorPosts += 1
    }

    await route.continue()
  })
  context.on("page", (tab) =>
    tab.on("pageerror", () => {
      pageErrors += 1
    }),
  )
  context.on("request", (request) => {
    const url = new URL(request.url())

    if (
      url.origin !== BASE ||
      !url.pathname.startsWith("/api/activity/") ||
      request.method() !== "GET"
    ) {
      return
    }

    try {
      const tab = request.frame().page()
      const latest = latestRequests.get(tab) ?? new Map()
      latest.set(url.pathname, request)
      latestRequests.set(tab, latest)
    } catch {
      /* Service-worker requests are disabled for this QA context. */
    }
  })
  context.on("requestfailed", (request) => {
    requestFailures.set(request, request.failure()?.errorText ?? "")
  })
  context.on("response", (response) => {
    const url = new URL(response.url())

    if (url.origin !== BASE || !url.pathname.startsWith("/api/activity/")) {
      return
    }

    if (url.pathname.endsWith("/health")) {
      healthReads += 1
    }

    if (
      url.pathname.endsWith("/collect") &&
      response.request().method() === "POST" &&
      response.status() === 202
    ) {
      acceptedPosts += 1
      for (const event of response.request().postDataJSON().events) {
        if (event.name === "page.viewed") {
          acceptedPageIds.add(event.eventId)
        }
      }
    }

    statuses.add(
      `${url.pathname.replace(/\/customer\/[^/]+\/timeline$/u, "/customer/:id/timeline")}:${response.status()}`,
    )

    if (
      !response.ok() ||
      (url.pathname === "/api/activity/collect" &&
        response.request().method() === "POST") ||
      url.pathname.endsWith("/stream") ||
      url.pathname.endsWith("/export")
    ) {
      return
    }

    const request = response.request()
    const cancelledAndSuperseded = () => {
      const failed =
        requestFailures.get(request) ?? request.failure()?.errorText
      let newer = undefined

      try {
        newer = latestRequests.get(request.frame().page())?.get(url.pathname)
      } catch {
        return false
      }

      return (
        failed === "net::ERR_ABORTED" &&
        newer &&
        newer !== request &&
        new URL(newer.url()).search !== url.search
      )
    }
    const inspection = (async () => {
      const completionError = await bounded(
        response.finished(),
        "activity-response-finish-timeout",
        7500,
      )

      if (completionError) {
        fail("activity-response-completion-error")
      }

      const body = await bounded(
        response.json(),
        "activity-response-body-timeout",
        7500,
      )

      if (
        url.pathname.endsWith("/overview") &&
        request.frame().page() === page &&
        latestRequests.get(page)?.get(url.pathname) === request
      ) {
        lastOverview = body
      }

      if (Array.isArray(body.items)) {
        if (body.items.some((item) => item.tenantId !== QA)) {
          fatal = "foreign-tenant-data-returned"
        }

        if (
          url.searchParams.get("actorClass") === "automated_test" &&
          body.items.some((item) => item.actorClass !== "automated_test")
        ) {
          fatal = "qa-classification-mismatch"
        }

        if (url.pathname.endsWith("/events")) {
          eventCount = body.items.length
        }
      }

      inspectedRequests.add(request)
    })()
    const job = bounded(
      inspection,
      "activity-response-inspection-timeout",
      15000,
    ).catch((error) => {
      if (cancelledAndSuperseded()) {
        cancelledResponses += 1

        return
      }

      fatal ||= error.safeCode || "activity-response-unreadable"
      responseProblem = { endpoint: url.pathname.split("/")[3], code: fatal }
    })
    pending.add(job)
    void job.finally(() => pending.delete(job))
  })
  page = await context.newPage()
  const go = async (locale = "en") => {
    progress(`navigate-${locale}`)
    await page.goto(`${BASE}/studio/activity?lng=${locale}`, {
      waitUntil: "domcontentloaded",
    })
    assert(new URL(page.url()).origin === BASE, "unexpected-origin")
    progress(`heading-${locale}`)
    await page
      .getByRole("heading", {
        name: locale === "he" ? "תמונת פעילות" : "Activity intelligence",
        exact: true,
      })
      .waitFor()
    await awaitResponses()
  }
  const advanced = async () => {
    progress("advanced-filters")

    if (!(await page.getByLabel("Environment", { exact: true }).count())) {
      await page
        .getByRole("button", { name: "More filters", exact: true })
        .click()
    }
  }
  const syntheticFilters = async (source = "all") => {
    progress(`synthetic-filters-${source}`)
    await page
      .getByLabel("Activity type", { exact: true })
      .selectOption("automated_test")
    await advanced()
    await page.getByLabel("Owner account", { exact: true }).fill(QA)
    await page
      .getByLabel("Evidence source", { exact: true })
      .selectOption(source)
    await page
      .getByLabel("Event", { exact: true })
      .selectOption(source === "browser" ? "page.viewed" : "all")
    await expect(page.getByLabel("Environment", { exact: true })).toHaveValue(
      "production",
    )
    await page
      .getByRole("button", { name: "Fewer filters", exact: true })
      .click()
    progress("verify-current-filter-response")
    const selectedTab = await page
      .getByRole("tab", { selected: true })
      .innerText()
    assert(
      ["Overview", "Live activity"].includes(selectedTab),
      "unexpected-filter-view",
    )
    const path =
      selectedTab === "Live activity"
        ? "/api/activity/events"
        : "/api/activity/overview"
    await expect
      .poll(
        () => {
          const request = latestRequests.get(page)?.get(path)

          if (!request || !inspectedRequests.has(request)) {
            return false
          }

          const query = new URL(request.url()).searchParams

          return (
            query.get("actorClass") === "automated_test" &&
            query.get("tenantId") === QA &&
            query.get("environment") === "production" &&
            query.get("source") === source &&
            query.get("name") === (source === "browser" ? "page.viewed" : null)
          )
        },
        { timeout: 20000 },
      )
      .toBe(true)
    await awaitResponses()
  }
  const capture = async (name) => {
    progress(`capture-${name}-loading`)
    await expect(
      page
        .getByRole("tabpanel")
        .getByText(/^(?:Loading activity…|טוען פעילות…)$/u),
    ).toHaveCount(0)
    await awaitResponses()
    await expect(
      page.locator('.activity-intelligence [role="alert"]:visible'),
    ).toHaveCount(0)
    assert(pageErrors === 0, "browser-page-error")
    progress(`capture-${name}-label`)
    await bounded(
      page.addStyleTag({
        content:
          'body::after{content:"SYNTHETIC QA · tenant scoped · production";position:fixed;top:0;right:0;z-index:2147483647;background:#5b21b6;color:white;font:11px sans-serif;padding:5px 10px;pointer-events:none}',
      }),
      "capture-label-timeout",
    )
    progress(`capture-${name}-foreground`)
    await bounded(page.bringToFront(), "capture-foreground-timeout")
    progress(`capture-${name}-screenshot`)
    await page.screenshot({
      path: resolve(output, name),
      fullPage: false,
      animations: "disabled",
      timeout: 15000,
    })
  }

  stage = "default-and-consent"
  await go()
  await expect(page.getByLabel("Activity type", { exact: true })).toHaveValue(
    "customer",
  )
  await expect.poll(() => lastOverview?.filters?.environment).toBe("production")
  assert(
    lastOverview.filters.actorClass === "customer" && lastOverview.events === 0,
    "default-customer-must-exclude-qa",
  )
  assert(collectorPosts === 0, "pre-consent-collection")
  assert(
    !(await context.cookies(BASE)).some((cookie) =>
      cookie.name.includes("activity"),
    ),
    "pre-consent-activity-cookie",
  )
  consent = true
  await page
    .getByRole("button", { name: "Allow optional measurement", exact: true })
    .click()
  await expect.poll(() => acceptedPosts, { timeout: 20000 }).toBeGreaterThan(0)
  await syntheticFilters("browser")
  // Keepalive POST completion is not a durable receipt. Verify this fresh
  // context's exact page event through the authorised stored-event API instead.
  progress("verify-new-consented-event-stored")
  assert(acceptedPageIds.size > 0, "no-accepted-page-observation")
  const storedUrl = new URL(
    latestRequests.get(page).get("/api/activity/overview").url(),
  )
  storedUrl.pathname = "/api/activity/events"
  storedUrl.searchParams.set("limit", "200")
  const storedResponse = await context.request.get(storedUrl.href, {
    headers: auth,
    maxRedirects: 0,
    timeout: 10000,
  })
  assert(storedResponse.status() === 200, "consented-event-readback-denied")
  const storedBody = await bounded(
    storedResponse.json(),
    "consented-event-readback-timeout",
  )
  assert(
    Array.isArray(storedBody.items) &&
      storedBody.items.every(
        (item) =>
          item.tenantId === QA &&
          item.actorClass === "automated_test" &&
          item.environment === "production" &&
          item.source === "browser",
      ),
    "consented-event-readback-scope",
  )
  assert(
    storedBody.items.some(
      (item) =>
        acceptedPageIds.has(item.eventId) && item.name === "page.viewed",
    ),
    "new-consented-event-not-stored",
  )
  await expect(
    page.getByText("No confirmed payments in this period", { exact: true }),
  ).toBeVisible()
  await capture("synthetic-overview-desktop.png")
  mark(
    "Production environment/customer defaults exclude QA; optional page observation begins only after consent",
  )

  stage = "live-stream"
  const stream = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/activity/stream" &&
      response.status() === 200,
  )
  await page.getByRole("tab", { name: "Live activity", exact: true }).click()
  await stream
  const browserRows = page
    .getByRole("row")
    .filter({ hasText: "Browser observed" })
  await expect
    .poll(() => browserRows.count(), { timeout: 20000 })
    .toBeGreaterThan(0)
  const beforeRows = await browserRows.count(),
    beforePosts = acceptedPosts
  const observation = await context.newPage()
  await observation.goto(`${BASE}/studio/activity?lng=en`, {
    waitUntil: "domcontentloaded",
  })
  await observation
    .getByRole("heading", { name: "Activity intelligence", exact: true })
    .waitFor()
  await expect
    .poll(() => acceptedPosts, { timeout: 20000 })
    .toBeGreaterThan(beforePosts)
  await expect
    .poll(() => browserRows.count(), { timeout: 20000 })
    .toBeGreaterThan(beforeRows)
  await observation.close()
  await page.getByRole("button", { name: "Pause", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Resume live updates", exact: true }),
  ).toBeVisible()
  await browserRows
    .first()
    .getByRole("button", { name: /^Details:/u })
    .click()
  await expect(
    page.getByRole("dialog").getByText("Browser observed", { exact: true }),
  ).toBeVisible()
  await capture("synthetic-live-detail.png")
  await page.getByRole("button", { name: "Close details", exact: true }).click()
  await page
    .getByRole("button", { name: "Resume live updates", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible()
  await awaitResponses()
  assert(eventCount > 0, "no-stored-qa-events")
  mark(
    "Actual consented page navigation arrives through live SSE; stored evidence and pause/resume verified",
  )

  stage = "scoped-views"
  await syntheticFilters()
  await page.getByRole("tab", { name: "Customers", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "View timeline", exact: true }),
  ).toHaveCount(1)
  await page.getByRole("button", { name: "View timeline", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Back to customers", exact: true }),
  ).toBeVisible()
  await capture("synthetic-customer-timeline.png")
  await page
    .getByRole("tab", { name: "Conversion funnel", exact: true })
    .click()
  await page.getByLabel("Count by", { exact: true }).selectOption("session")
  await page.getByLabel("Conversion window", { exact: true }).selectOption("72")
  await capture("synthetic-funnel.png")
  await page.getByRole("tab", { name: "Errors & health", exact: true }).click()
  await expect(
    page.getByText(
      "Infrastructure health is available to platform administrators. You can review errors within your authorised accounts below.",
      { exact: true },
    ),
  ).toBeVisible()
  await page.getByLabel("Event", { exact: true }).selectOption("error.client")
  await expect(
    page.getByRole("heading", { name: "Request latency", exact: true }),
  ).toHaveCount(0)
  assert(healthReads === 0, "scoped-ui-requested-platform-health")
  await capture("synthetic-scoped-errors.png")
  mark(
    "All five scoped views and client timeline reachable; global infrastructure stays restricted",
  )

  stage = "tenant-boundary"
  await page.getByRole("tab", { name: "Overview", exact: true }).click()
  await advanced()
  const denied = page.waitForResponse((response) => {
    const url = new URL(response.url())

    return (
      url.origin === BASE &&
      url.pathname === "/api/activity/overview" &&
      url.searchParams.get("tenantId") === fixture.foreignTenantId
    )
  })
  await page
    .getByLabel("Owner account", { exact: true })
    .fill(fixture.foreignTenantId)
  assert((await denied).status() === 403, "foreign-tenant-filter-not-denied")
  await expect(
    page.getByText("Administrator access required", { exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Reset filters", exact: true }).click()
  await expect(page.getByLabel("Activity type", { exact: true })).toHaveValue(
    "customer",
  )
  await expect.poll(() => lastOverview?.filters?.actorClass).toBe("customer")
  assert(
    lastOverview.events === 0 &&
      lastOverview.filters.environment === "production",
    "reset-default-must-exclude-qa",
  )
  await syntheticFilters()
  mark(
    "Cross-tenant filter denied in the native UI; reset restores production/customer defaults",
  )

  stage = "responsive-and-hebrew"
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
  assert(
    !(await page
      .locator(".activity-intelligence")
      .evaluate((element) => element.scrollWidth > element.clientWidth + 2)),
    "mobile-content-overflow",
  )
  await capture("synthetic-overview-mobile.png")
  await page.setViewportSize({ width: 834, height: 1112 })
  await go("he")
  await expect(page.locator(".activity-intelligence")).toHaveAttribute(
    "dir",
    "rtl",
  )
  await page
    .getByLabel("סוג פעילות", { exact: true })
    .selectOption("automated_test")
  await capture("synthetic-overview-hebrew-ipad.png")
  mark(
    "390px mobile navigation/fit and 834px Hebrew RTL verified with labelled synthetic screenshots",
  )

  await awaitResponses()
  assert(!fatal && pageErrors === 0, fatal || "browser-page-error")
  writeReport("result.json", {
    mode: "production_synthetic_tenant_phase1",
    completedAt: new Date().toISOString(),
    accountId: QA,
    environment: "production",
    checks,
    collectorPosts,
    acceptedPosts,
    pageErrors,
    cancelledResponses,
    statuses: [...statuses],
    phase2:
      "Session/cookie revocation and broader API checks are release-owner controlled; not executed by this runner.",
  })
  console.log(JSON.stringify({ passed: checks.length, output }))
} catch (error) {
  // Never serialize Playwright errors, HTML, response bodies, headers or tokens.
  const code = fatal || error.safeCode || `acceptance-failed-at-${stage}`
  writeReport("failure.json", {
    mode: "production_synthetic_tenant_phase1",
    completedAt: new Date().toISOString(),
    stage,
    substep,
    code,
    checks,
    pageErrors,
    cancelledResponses,
    responseProblem,
  })
  console.error(`Production QA acceptance stopped: ${code}`)
  process.exitCode = 1
} finally {
  clearTimeout(timer)

  if (browser) {
    progress("browser-close")

    try {
      await bounded(browser.close(), "browser-close-timeout")
    } catch {
      process.exitCode = 1
      writeReport("cleanup-failure.json", {
        stage,
        substep,
        code: "browser-close-timeout",
        completedAt: new Date().toISOString(),
      })
    }
  }

  token = ""
}
