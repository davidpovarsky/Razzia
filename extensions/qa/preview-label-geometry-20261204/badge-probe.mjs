import { chromium } from "@playwright/test"
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
const q = path.dirname(fileURLToPath(import.meta.url))
const server = JSON.parse(
  await readFile(
    "/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204/candidate-server.json",
    "utf8",
  ),
)
const browser = await chromium.launch({
  headless: true,
  executablePath: "/opt/credit-monitor/browser/chrome",
  args: ["--no-sandbox"],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
await page.goto(`${server.origin}/?game=retro-tv`)
await page.waitForFunction(
  () => document.querySelector("#status")?.dataset.ready === "true",
  null,
  { timeout: 120000 },
)
await page.evaluate(() => window.fullPreviewQA.seek(48))
const root =
  '.tzv4-stage[data-original-version="1.1.0"] .ap-world .og-answers[data-images="true"] .answer-result-badge'
const compact = `${root}{gap:4px;padding-inline:6px}${
  root
}>svg{width:16px;height:16px;flex-basis:16px}`
const report = { variants: [] }
for (const [name, css] of [
  ["baseline", ""],
  ["compact", compact],
  [
    "compact-space",
    `${compact + root}{max-width:calc(100% - 96px);inset-inline-end:6px}`,
  ],
]) {
  await page.evaluate((injectedCss) => {
    const shadow = document.querySelector("#stage").shadowRoot
    shadow.querySelector("#badge-probe")?.remove()
    const s = document.createElement("style")
    s.id = "badge-probe"
    s.textContent = injectedCss
    shadow.append(s)
  }, css)
  await page.waitForTimeout(200)
  const value = await page.evaluate(() => {
    const shadow = document.querySelector("#stage").shadowRoot
    const badge = shadow.querySelector(
      '.answer-result-badge[aria-hidden="false"]',
    )

    return [
      badge,
      badge.querySelector(".answer-result-label"),
      badge.querySelector(".stage-fit-text"),
      badge.querySelector("svg"),
    ].map((el) => {
      const s = getComputedStyle(el),
        r = el.getBoundingClientRect()

      return {
        class: el.className?.baseVal ?? el.className,
        text: el.textContent,
        rect: {
          x: r.x,
          y: r.y,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        fontSize: s.fontSize,
        fitOverflow: el.dataset.fitOverflow,
      }
    })
  })
  report.variants.push({ name, css, value })
  await page.screenshot({
    path: path.join(q, `badge-${name}.jpg`),
    type: "jpeg",
    quality: 82,
  })
}
await writeFile(
  path.join(q, "badge-probe.json"),
  JSON.stringify(report, null, 2),
)
console.log(JSON.stringify(report))
await browser.close()
