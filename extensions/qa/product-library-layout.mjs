import { chromium, expect } from "@playwright/test"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
const origin = "http://127.0.0.1:39521",
  out = `../docs/quality-lab/product-evidence-20261207/${process.env.TQL_LAYOUT_RUN ?? "library-layout"}`
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
const results = {
  at: new Date().toISOString(),
  browser: browser.version(),
  evidenceType: "real Chromium original site, responsive viewport emulation",
  scenarios: [],
}

try {
  for (const locale of process.env.TQL_LAYOUT_LOCALES?.split(",") ?? [
    "en",
    "fr",
    "de",
    "es",
    "it",
    "ja",
    "tr",
    "vi",
    "he",
  ]) {
    for (const width of process.env.TQL_LAYOUT_WIDTHS?.split(",").map(
      Number,
    ) ?? [320, 768, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 1000 },
        locale: locale === "he" ? "he-IL" : locale,
      })
      page.setDefaultTimeout(15000)
      const item = { locale, width, status: "NOT_RUN", errors: [] }
      page.on("pageerror", (e) => item.errors.push(e.message))

      try {
        await page.goto(`${origin}/?view=store&lng=${locale}`, {
          waitUntil: "domcontentloaded",
        })
        const gallery = page.locator(".ready-made-gallery")
        await expect(gallery).toBeVisible()
        const trigger = gallery.locator(".catalogue-filter-trigger")
        await expect(trigger).toBeVisible()
        const search = gallery.locator('input[type="search"]')
        item.document = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          width: document.documentElement.scrollWidth,
          innerWidth,
        }))
        expect(item.document.width).toBeLessThanOrEqual(width + 1)
        item.controls = await gallery.locator(".store-tools").evaluate((el) =>
          [
            el.querySelector("input[type=search]"),
            el.querySelector(".occasion-filter select"),
            el.querySelector(".catalogue-filter-trigger"),
          ].map((node) => {
            const r = node.getBoundingClientRect()
            const s = getComputedStyle(node)

            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              height: r.height,
              radius: s.borderRadius,
              fontSize: s.fontSize,
            }
          }),
        )
        for (const control of item.controls) {
          expect(control.left).toBeGreaterThanOrEqual(-1)
          expect(control.right).toBeLessThanOrEqual(width + 1)
          expect(control.height).toBeGreaterThanOrEqual(44)
          expect(parseFloat(control.radius)).toBeGreaterThanOrEqual(20)
        }
        expect(
          Math.abs(item.controls[0].height - item.controls[2].height),
        ).toBeLessThanOrEqual(2)
        await trigger.click()
        await expect(trigger).toHaveAttribute("aria-expanded", "true")
        const panel = gallery.locator(".catalogue-filter-fields")
        await expect(panel).toBeVisible()
        item.panel = await panel.boundingBox()
        expect(item.panel.x).toBeGreaterThanOrEqual(0)
        expect(item.panel.x + item.panel.width).toBeLessThanOrEqual(width + 1)
        const firstCard = gallery.locator("[data-catalogue-card]").first()
        item.firstCard = await firstCard.boundingBox()
        expect(item.firstCard.y).toBeGreaterThanOrEqual(
          item.panel.y + item.panel.height,
        )
        await panel.locator("select").first().focus()
        await page.keyboard.press("Escape")
        await expect(panel).toHaveCount(0)
        await expect(trigger).toBeFocused()
        await expect(trigger).toHaveAttribute("aria-expanded", "false")

        if (["en", "he", "ja"].includes(locale)) {
          await page.screenshot({
            path: `${out}/${locale}-${width}.png`,
            fullPage: false,
          })
        }

        expect(item.errors).toEqual([])
        item.status = "PASS"
      } catch (e) {
        item.status = "FAIL"
        item.error = String(e)
        await page
          .screenshot({ path: `${out}/${locale}-${width}-failure.png` })
          .catch(() => {})
      }

      results.scenarios.push(item)
      writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2))
      console.log(JSON.stringify(item))
      await page.close()
    }
  }
} finally {
  await browser.close()
}

if (results.scenarios.some((s) => s.status !== "PASS")) {
  process.exitCode = 1
}
