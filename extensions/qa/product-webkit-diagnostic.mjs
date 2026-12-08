import { webkit } from "@playwright/test"
import { writeFileSync } from "node:fs"
const browser = await webkit.launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  locale: "en-US",
})
const t = Date.now(),
  rows = []
const log = (k, v) => {
  rows.push({ ms: Date.now() - t, k, v })
  console.log(k, v)
}
for (const event of ["request", "requestfinished", "requestfailed"]) {
  page.on(event, (r) => {
    if (/preview|renderer/.test(r.url())) {
      log(event, { url: r.url(), failure: r.failure() })
    }
  })
}
page.on("response", (r) => {
  if (/preview|renderer/.test(r.url())) {
    log("response", { url: r.url(), status: r.status() })
  }
})
page.on("pageerror", (e) => log("pageerror", e.message))
page.on("console", (m) => {
  if (m.type() === "error") {
    log("console", m.text())
  }
})

try {
  await page.goto("http://127.0.0.1:39521/?view=preview&game=the-big-12", {
    waitUntil: "domcontentloaded",
  })
  log("navigate", {})
  await page
    .locator('[data-native-application-preview][data-preview-ready="true"]')
    .waitFor({ timeout: 45000 })
  log("ready", {})
} catch (e) {
  log("failed", String(e))
} finally {
  log("status", await page.locator(".game-preview-message").allTextContents())
  log(
    "stage",
    await page.locator(".game-preview-stage").evaluateAll((es) =>
      es.map((e) => ({
        html: e.innerHTML,
        shadow: e.shadowRoot?.innerHTML?.slice(0, 2000),
      })),
    ),
  )
  await page.screenshot({
    path: "../docs/quality-lab/product-evidence-20261207/webkit-diagnostic.png",
  })
  writeFileSync(
    "../docs/quality-lab/product-evidence-20261207/webkit-diagnostic.json",
    JSON.stringify(rows, null, 2),
  )
  await browser.close()
}
