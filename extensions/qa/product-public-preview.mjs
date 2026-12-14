import { chromium, webkit, expect } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
// BEGIN first-authored-question paint import
import {
  beginFirstQuestionPaint,
  remainingFirstQuestionBudget,
  requireFirstQuestionPaint,
} from "./public-preview-paint.mjs"
// END first-authored-question paint import
const origin = process.env.TQL_PRODUCT_ORIGIN ?? "http://127.0.0.1:39521"
const ids = [
  "great-guessoff",
  "story",
  "family-mixup",
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "the-big-12",
  "classroom",
  "number-quest",
  "time-travellers",
  "around-the-world",
]
const out = `../docs/quality-lab/product-evidence-20261207/public-preview-${process.env.TQL_BROWSER ?? "chromium"}`
mkdirSync(out, { recursive: true })
const browser = await (
  process.env.TQL_BROWSER === "webkit" ? webkit : chromium
).launch({ headless: true })
const results = {
  at: new Date().toISOString(),
  origin,
  browser: browser.version(),
  evidenceType: "real-browser-original-application-original-api",
  scenarios: [],
}

try {
  for (const id of ids) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      locale: "en-US",
    })
    page.setDefaultTimeout(15000)
    page.setDefaultNavigationTimeout(25000)
    const failures = []
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("response", (r) => {
      if (r.status() >= 400) {
        failures.push({ url: r.url(), status: r.status() })
      }
    })
    const item = { id, status: "NOT_RUN", errors, failures }
    const started = Date.now()

    try {
      const response = await page.request.get(
        `${origin}/api/extensions/preview/public/${id}`,
      )
      const bytes = await response.body()
      item.publicPayload = {
        status: response.status(),
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }

      if (response.status() !== 200) {
        throw Error("public source unavailable")
      }

      const source = JSON.parse(bytes)
      item.revision = source.source.immutableRevision
      item.questionCount = source.show.cards.filter((c) =>
        ["quiz", "survey"].includes(c.kind),
      ).length
      await page.goto(`${origin}/?view=preview&game=${id}`, {
        waitUntil: "domcontentloaded",
      })
      const stage = page.locator(
        '[data-native-application-preview][data-preview-ready="true"]',
      )
      await stage.waitFor()
      item.openedNative = true
      item.initialPhase = await stage.getAttribute("data-preview-phase")
      const pause = page.getByRole("button", { name: "Pause", exact: true })

      if (await pause.isVisible()) {
        await pause.click()
      }

      const next = page.getByRole("button", { name: "Next", exact: true })
      const firstQuestion = source.show.cards.find((c) =>
        ["quiz", "survey"].includes(c.kind),
      )
      for (let n = 0; n < 10; n += 1) {
        if (
          await stage.getByText(firstQuestion.question, { exact: true }).count()
        ) {
          item.firstQuestion = firstQuestion.question

          break
        }

        const before = await stage.getAttribute("data-preview-chapter-index")
        await next.click()
        await expect(stage).not.toHaveAttribute(
          "data-preview-chapter-index",
          before,
        )
        await stage.waitFor()
      }

      if (!item.firstQuestion) {
        throw Error("could not reach first authored question using Next")
      }

      // BEGIN first-authored-question paint checkpoint
      item.firstQuestionPaint = await beginFirstQuestionPaint(stage, {
        firstQuestion,
        theme: source.show.defaults?.showTheme,
        id,
      })
      // END first-authored-question paint checkpoint
      await expect(
        stage.getByText(firstQuestion.question, { exact: true }),
      ).toBeVisible({
        timeout: remainingFirstQuestionBudget(item.firstQuestionPaint, 5000),
      })
      item.phase = await stage.getAttribute("data-preview-phase")
      await expect
        .poll(
          () =>
            stage
              .locator("img")
              .evaluateAll((images) =>
                images.every((img) => img.complete && img.naturalWidth > 0),
              ),
          { timeout: remainingFirstQuestionBudget(item.firstQuestionPaint) },
        )
        .toBe(true)
      item.images = await stage.locator("img").evaluateAll((images) =>
        images.map((img) => ({
          src: img.getAttribute("src"),
          complete: img.complete,
          width: img.naturalWidth,
        })),
      )
      // BEGIN first-authored-question paint admission
      await requireFirstQuestionPaint(stage, item.firstQuestionPaint, expect)
      // END first-authored-question paint admission
      await page.screenshot({ path: `${out}/preview-${id}.png` })

      if (errors.length) {
        throw Error("page error")
      }

      if (failures.some((f) => !f.url.endsWith("/branding/theme.json"))) {
        throw Error("failed runtime resource")
      }

      await page.getByRole("button", { name: "Close", exact: true }).click()
      await page.locator(".game-viewer-dialog").waitFor({ state: "hidden" })
      item.closed = true
      item.status = "PASS"
    } catch (error) {
      item.status = "FAIL"
      item.error = String(error)
      await page
        .screenshot({ path: `${out}/preview-${id}-failure.png` })
        .catch(() => {
          /* Preserve the primary failure if its screenshot cannot be saved. */
        })
    }

    item.elapsedMs = Date.now() - started
    results.scenarios.push(item)
    writeFileSync(
      `${out}/public-preview-results.json`,
      JSON.stringify(results, null, 2),
    )
    console.log(JSON.stringify(item))
    await page.close()
  }
} finally {
  await browser.close()
}

if (results.scenarios.some((s) => s.status !== "PASS")) {
  process.exitCode = 1
}
