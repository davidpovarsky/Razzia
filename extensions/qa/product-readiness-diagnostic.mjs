import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { chromium, expect } from "@playwright/test"

const origin = process.env.TQL_PRODUCT_ORIGIN
const candidateRoot = process.env.TQL_CANDIDATE_ROOT
const revision = process.env.TQL_EXPECTED_REVISION
const output = process.env.TQL_PRODUCT_EVIDENCE_DIR
assert(
  origin && candidateRoot && output && /^[a-f0-9]{40}$/u.test(revision ?? ""),
)
const address = new URL(origin)
assert(address.hostname === "127.0.0.1" || address.hostname === "localhost")
mkdirSync(output, { recursive: false })
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const candidateHead = () =>
  execFileSync("git", ["-C", candidateRoot, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim()
assert.equal(candidateHead(), revision)
const pinBytes = readFileSync(
  path.join(
    candidateRoot,
    "extensions/src/core/show-library/application-preview-build.json",
  ),
)
const pin = JSON.parse(pinBytes)
const result = {
  at: new Date().toISOString(),
  revision,
  source: "original application on isolated candidate server",
  purpose:
    "Resolve earlier readiness failures with unchanged 5s and 15s assertions",
  rendererManifestSha256: hash(pinBytes),
  rendererFiles: pin.files,
  cases: [],
}
const browser = await chromium.launch({ headless: true })
result.browser = browser.version()
const persist = () =>
  writeFileSync(
    path.join(output, "results.json"),
    JSON.stringify(result, null, 2),
  )

async function observedPage(language) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    locale: language,
  })
  const observations = { requests: [], errors: [], requestFailures: [] }
  const requests = new Map()
  page.on("pageerror", (error) => observations.errors.push(String(error)))
  page.on("request", (request) => requests.set(request, Date.now()))
  page.on("response", (response) => {
    const request = response.request()
    observations.requests.push({
      path: new URL(response.url()).pathname,
      type: request.resourceType(),
      status: response.status(),
      startedAt: requests.get(request),
      responseAt: Date.now(),
    })
  })
  page.on("requestfailed", (request) =>
    observations.requestFailures.push({
      path: new URL(request.url()).pathname,
      error: request.failure()?.errorText,
    }),
  )
  await page.addInitScript(() => {
    const trace = {
      timeOrigin: performance.timeOrigin,
      states: [],
      longTasks: [],
    }
    const deepQuery = (selector, root = document) => {
      const match = root.querySelector(selector)

      if (match) {
        return match
      }

      for (const element of root.querySelectorAll("*")) {
        if (!element.shadowRoot) {
          continue
        }

        const nested = deepQuery(selector, element.shadowRoot)

        if (nested) {
          return nested
        }
      }

      return null
    }
    window.__tqlDeepQuery = deepQuery
    window.__tqlReadiness = trace
    let previous = ""
    const sample = () => {
      const gallery = deepQuery(".ready-made-gallery")
      const native = deepQuery("[data-native-application-preview]")
      const state = {
        gallery: Boolean(gallery),
        native: native
          ? {
              ready: native.getAttribute("data-preview-ready"),
              phase: native.getAttribute("data-preview-phase"),
              chapter: native.getAttribute("data-preview-chapter-index"),
              visibility: getComputedStyle(native).visibility,
            }
          : null,
        message: deepQuery(".game-preview-message")?.textContent,
        fonts: document.fonts.status,
      }
      const encoded = JSON.stringify(state)

      if (encoded !== previous) {
        previous = encoded
        trace.states.push({ ms: performance.now(), ...state })
      }
    }
    const interval = setInterval(sample, 100)
    window.__stopTqlReadiness = () => {
      sample()
      clearInterval(interval)
    }

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          trace.longTasks.push({
            start: entry.startTime,
            duration: entry.duration,
          })
        }
      }).observe({ type: "longtask", buffered: true })
    } catch {
      // Timing support is diagnostic only and never controls acceptance.
    }
  })
  const collect = async () => ({
    ...observations,
    page: await page.evaluate(() => {
      window.__stopTqlReadiness?.()

      return {
        trace: window.__tqlReadiness,
        navigation: performance
          .getEntriesByType("navigation")
          .map((x) => x.toJSON()),
        resources: performance.getEntriesByType("resource").map((x) => {
          const entry = x.toJSON()

          return { ...entry, name: new URL(entry.name).pathname }
        }),
        heading: window.__tqlDeepQuery("h1")?.textContent,
      }
    }),
  })

  return { page, collect }
}

try {
  const probe = await browser.newPage()
  const served = await probe.request.get(origin)
  assert.equal(served.status(), 200)
  const servedBytes = await served.body()
  const builtIndex = readFileSync(
    path.join(candidateRoot, "packages/web/dist/index.html"),
  )
  result.siteIndexSha256 = hash(servedBytes)
  assert.equal(
    result.siteIndexSha256,
    hash(builtIndex),
    "Candidate server must serve the exact built index",
  )
  await probe.close()

  {
    const item = {
      id: "es-1440-gallery-and-translated-filters",
      status: "NOT_RUN",
    }
    const { page, collect } = await observedPage("es-ES")

    try {
      await page.goto(`${origin}/?view=store&lng=es`, {
        waitUntil: "domcontentloaded",
      })
      item.assertionStartedAt = Date.now()
      await expect(page.locator(".ready-made-gallery")).toBeVisible({
        timeout: 5000,
      })
      item.galleryReadyAt = Date.now()
      await expect(page.locator("h1")).toHaveText(
        "Encuentra el juego perfecto para tu ocasión",
      )
      const trigger = page.getByRole("button", { name: "Filtros", exact: true })
      await trigger.click()
      await expect(trigger).toHaveAttribute("aria-expanded", "true")
      const panel = page.locator(".catalogue-filter-fields")
      await expect(panel).toContainText("Duración")
      await expect(panel).toContainText("¿Quién juega?")
      await expect(panel).toContainText("Tipo de juego")
      const geometry = await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }))
      assert(geometry.scrollWidth <= geometry.width + 1)
      item.geometry = geometry
      await panel.locator("select").first().focus()
      await page.keyboard.press("Escape")
      await expect(trigger).toBeFocused()
      await expect(panel).toHaveCount(0)
      item.status = "PASS"
    } catch (error) {
      item.status = "FAIL"
      item.failureAt = Date.now()
      item.error = String(error)
    } finally {
      item.beforeScreenshot = await collect()
      item.screenshotStartedAt = Date.now()
      await page
        .screenshot({ path: path.join(output, "es-1440.png"), timeout: 5000 })
        .catch((error) => {
          item.screenshotError = String(error)
        })
      item.screenshotFinishedAt = Date.now()
      item.afterScreenshot = await page.evaluate(() => ({
        gallery: Boolean(window.__tqlDeepQuery(".ready-made-gallery")),
        at: performance.now(),
      }))
      result.cases.push(item)
      persist()
      await page.close()
    }
  }

  {
    const item = {
      id: "missing-native-css-detection-and-retry",
      status: "NOT_RUN",
      injected: [],
    }
    const { page, collect } = await observedPage("en-US")

    try {
      await page.route("**/renderer.css", (route) => {
        item.injected.push(new URL(route.request().url()).pathname)

        return route.fulfill({ status: 404, body: "Isolated known CSS fault" })
      })
      await page.goto(`${origin}/?view=preview&game=the-big-12`, {
        waitUntil: "domcontentloaded",
      })
      await expect(page.locator(".game-preview-message")).toContainText(
        "Preview unavailable",
        { timeout: 30000 },
      )
      assert.equal(item.injected.length, 2)
      const native = page.locator(
        '[data-native-application-preview][data-preview-ready="true"]',
      )
      let detected = false

      try {
        await expect(native).toBeVisible({ timeout: 1200 })
      } catch (error) {
        detected = true
        item.negativeAssertion = String(error)
      }

      assert(
        detected,
        "The normal ready assertion must detect the known missing CSS",
      )
      item.detection = "PASS"
      await page.unroute("**/renderer.css")
      item.retryStartedAt = Date.now()
      await page.getByRole("button", { name: "Try again", exact: true }).click()
      await expect(native).toBeVisible({ timeout: 15000 })
      item.nativeReadyAt = Date.now()
      item.status = "PASS"
    } catch (error) {
      item.status = "FAIL"
      item.failureAt = Date.now()
      item.error = String(error)
    } finally {
      item.beforeScreenshot = await collect()
      item.screenshotStartedAt = Date.now()
      await page
        .screenshot({ path: path.join(output, "css-retry.png"), timeout: 5000 })
        .catch((error) => {
          item.screenshotError = String(error)
        })
      item.screenshotFinishedAt = Date.now()
      item.afterScreenshot = await page.evaluate(() => {
        const native = window.__tqlDeepQuery(
          "[data-native-application-preview]",
        )

        return {
          at: performance.now(),
          ready: native?.getAttribute("data-preview-ready") ?? null,
          phase: native?.getAttribute("data-preview-phase") ?? null,
        }
      })
      result.cases.push(item)
      persist()
      await page.close()
    }
  }
  assert.equal(
    candidateHead(),
    revision,
    "Source candidate moved during the run",
  )
  result.traceIntegrity = {
    boundary: "Document and every open ShadowRoot",
    galleryObserved: result.cases[0].beforeScreenshot.page.trace.states.some(
      (state) => state.gallery,
    ),
    readyNativeObserved:
      result.cases[1].beforeScreenshot.page.trace.states.some(
        (state) => state.native?.ready === "true",
      ),
  }
  assert(
    result.traceIntegrity.galleryObserved,
    "Gallery must appear in the trace",
  )
  assert(
    result.traceIntegrity.readyNativeObserved,
    "Ready native renderer must appear in the trace",
  )
  result.status = result.cases.every((item) => item.status === "PASS")
    ? "PASS"
    : "FAIL"
} catch (error) {
  result.status = "FAIL"
  result.error = String(error)
} finally {
  result.finishedAt = new Date().toISOString()
  persist()
  await browser.close()
}

if (result.status !== "PASS") {
  process.exitCode = 1
}
