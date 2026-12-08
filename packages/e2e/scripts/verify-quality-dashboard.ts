import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

import { chromium, expect, type Browser } from "@playwright/test"

interface DashboardReport {
  candidate: Record<string, string | null>
  coverage: { inventory: number }
  verdict: string
  scenarios: Array<{ status: string }>
}

interface DashboardReceipt {
  startedAt: string
  completedAt?: string
  htmlSha256: string
  candidate: DashboardReport["candidate"]
  expectedCoverage: DashboardReport["coverage"]
  expectedHistoricalReceipts: number
  node: string
  browser?: string
  observations: Array<Record<string, unknown>>
  status: "RUNNING" | "PASS" | "FAIL"
  error?: string
}

const root = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const { values } = parseArgs({
  options: {
    html: {
      type: "string",
      default: path.join(root, "docs/quality-lab/quality-dashboard.html"),
    },
    output: {
      type: "string",
      default: path.join(root, "work/quality-lab/golden/dashboard"),
    },
  },
})
const output = path.resolve(values.output)
await mkdir(output, { recursive: true })
const htmlPath = values.html
const html = await readFile(htmlPath)
const report = JSON.parse(
  await readFile(
    path.join(root, "docs/quality-lab/quality-report.json"),
    "utf8",
  ),
) as DashboardReport
const history = JSON.parse(
  await readFile(
    path.join(root, "docs/quality-lab/evidence-history.json"),
    "utf8",
  ),
) as { entries: unknown[] }
const observations: Array<Record<string, unknown>> = []
const receipt: DashboardReceipt = {
  startedAt: new Date().toISOString(),
  htmlSha256: createHash("sha256").update(html).digest("hex"),
  candidate: report.candidate,
  expectedCoverage: report.coverage,
  expectedHistoricalReceipts: history.entries.length,
  node: process.version,
  observations,
  status: "RUNNING",
}
let browser: Browser | undefined = undefined

try {
  browser = await chromium.launch({ headless: true })
  receipt.browser = browser.version()
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  })
  page.setDefaultTimeout(5000)
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  await page.goto(pathToFileURL(path.resolve(htmlPath)).href)
  const rows = page.locator("tr[data-status]")
  const historyRows = page.locator("#evidence-history tbody tr")
  assert.equal(report.scenarios.length, report.coverage.inventory)
  await expect(rows).toHaveCount(report.coverage.inventory)
  await expect(historyRows).toHaveCount(history.entries.length)
  await expect(page.locator("#shown")).toHaveText(
    `${report.coverage.inventory} / ${
      report.coverage.inventory
    } scenarios shown`,
  )
  await expect(page.locator(".verdict")).toHaveText(report.verdict)
  await page.screenshot({ path: path.join(output, "desktop.png") })
  observations.push({ check: "all-scenarios", count: await rows.count() })

  for (const status of [
    "PASS",
    "FAIL",
    "BLOCKED",
    "NOT_RUN",
    "NOT_APPLICABLE",
  ]) {
    const expected = report.scenarios.filter(
      (row) => row.status === status,
    ).length
    await page.locator("#status").selectOption(status)
    await expect(page.locator("#shown")).toHaveText(
      `${expected} / ${report.coverage.inventory} scenarios shown`,
    )
    await expect(page.locator("tr[data-status]:visible")).toHaveCount(expected)
    await expect(
      page.locator("#evidence-history tbody tr:visible"),
    ).toHaveCount(history.entries.length)
    observations.push({
      check: `status-${status}`,
      count: expected,
      historyStillVisible: history.entries.length,
    })

    if (status === "FAIL") {
      await page.locator("#status").scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(output, "failed-scenarios.png") })
    }
  }

  await page.locator("#status").selectOption("")
  await page.locator("#search").fill("__TQL_ABSENT_SCENARIO_SENTINEL__")
  await expect(page.locator("#shown")).toHaveText(
    `0 / ${report.coverage.inventory} scenarios shown`,
  )
  await expect(page.locator("tr[data-status]:visible")).toHaveCount(0)
  await expect(page.locator("#evidence-history tbody tr:visible")).toHaveCount(
    history.entries.length,
  )
  observations.push({
    check: "empty-search",
    count: 0,
    historyStillVisible: history.entries.length,
  })
  await page.locator("#search").fill("")
  await expect(page.locator("tr[data-status]:visible")).toHaveCount(
    report.coverage.inventory,
  )
  await expect(page.locator("#shown")).toHaveText(
    `${report.coverage.inventory} / ${
      report.coverage.inventory
    } scenarios shown`,
  )

  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.scrollTo(0, 0))
  const horizontalOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  )
  assert.ok(
    horizontalOverflow <= 1,
    `Dashboard page overflowed by ${horizontalOverflow}px`,
  )
  await page.screenshot({ path: path.join(output, "mobile.png") })
  assert.deepEqual(pageErrors, [])
  observations.push({
    check: "mobile-page-bounds",
    horizontalOverflow,
    pageErrors,
  })
  receipt.status = "PASS"
} catch (error) {
  receipt.status = "FAIL"
  receipt.error = error instanceof Error ? error.stack : String(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  receipt.completedAt = new Date().toISOString()
  await writeFile(
    path.join(output, "receipt.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  )
  console.log(JSON.stringify(receipt))
}
