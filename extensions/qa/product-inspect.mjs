import { chromium } from "@playwright/test"
console.log("launch")
const browser = await chromium.launch({ headless: true, timeout: 20000 })
console.log("launched", browser.version())
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  locale: "en-US",
})
page.setDefaultTimeout(15000)
page.setDefaultNavigationTimeout(20000)
console.log("page ready")
const issues = []
page.on("pageerror", (e) => {
  issues.push(e.message)
  console.log("PAGE ERROR", e.message)
})
page.on("response", (r) => {
  if (r.status() >= 400) {
    issues.push(`${r.status()} ${r.url()}`)
  }
})

try {
  await page.goto("http://127.0.0.1:39521/?view=preview&game=the-big-12", {
    waitUntil: "domcontentloaded",
  })
  console.log("navigated")
  await page.waitForTimeout(2500)
  console.log(await page.locator("body").innerText())
  console.log(
    JSON.stringify({
      buttons: await page.getByRole("button").allTextContents(),
      issues,
    }),
  )
  await page.screenshot({
    path: "../docs/quality-lab/product-evidence-20261207/big12-after.png",
  })
} catch (e) {
  console.log("ERROR", e)
  console.log(await page.locator("body").innerText())
} finally {
  await browser.close()
}
