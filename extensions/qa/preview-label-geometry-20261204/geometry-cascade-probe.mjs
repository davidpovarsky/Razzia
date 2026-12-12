import { chromium } from "@playwright/test"
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url))
const state = JSON.parse(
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
await page.goto(`${state.origin}/?game=royal-quiz`)
await page.waitForFunction(
  () => document.querySelector("#status")?.dataset.ready === "true",
  null,
  { timeout: 120000 },
)
await page.evaluate(() => window.fullPreviewQA.seek(72))
await page.waitForTimeout(250)
const inspect = () =>
  page.evaluate(() => {
    const root = document.querySelector("#stage").shadowRoot
    const card = root.querySelector('[data-v4-choice="0"]')
    const nodes = [
      card,
      card.querySelector(".og-choice-body"),
      card.querySelector(".og-choice-title"),
      card.querySelector(".stage-fit-text"),
      card.querySelector(".og-choice-result"),
      card.querySelector(".result-track"),
    ]

    return nodes.map((el) => {
      const st = getComputedStyle(el)
      const r = el.getBoundingClientRect()

      return {
        class: el.className,
        html: el.outerHTML.slice(0, 1600),
        rect: {
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          bottom: r.bottom,
        },
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        matched: (() => {
          const hits = []
          const visit = (rules) => {
            for (const rule of rules) {
              if (rule.selectorText) {
                try {
                  if (
                    el.matches(rule.selectorText) &&
                    (rule.style.padding ||
                      rule.style.paddingTop ||
                      rule.style.height)
                  ) {
                    hits.push({
                      selector: rule.selectorText,
                      css: rule.style.cssText,
                    })
                  }
                } catch {
                  // Keep failed selector inspection nonfatal; inspect nested rules below.
                }
              }

              if (rule.cssRules) {
                visit(rule.cssRules)
              }
            }
          }
          for (const sheet of root.adoptedStyleSheets) {
            visit(sheet.cssRules)
          }
          for (const style of root.querySelectorAll("style")) {
            if (style.sheet) {
              visit(style.sheet.cssRules)
            }
          }

          return hits
        })(),
        styles: Object.fromEntries(
          [
            "display",
            "position",
            "top",
            "left",
            "right",
            "bottom",
            "transform",
            "alignSelf",
            "alignItems",
            "justifyContent",
            "height",
            "width",
            "gridTemplateColumns",
            "gridTemplateRows",
            "gridAutoRows",
            "padding",
            "margin",
            "boxSizing",
            "fontSize",
            "lineHeight",
            "overflow",
            "flex",
            "maxHeight",
            "minHeight",
          ].map((k) => [k, st[k]]),
        ),
      }
    })
  })
const report = {
  revision: state.revision,
  before: await inspect(),
  variants: [],
}
for (const [name, css] of [
  [
    "scoped-fix",
    await readFile(path.join(here, "scoped-layout-patch.css"), "utf8"),
  ],
]) {
  await page.evaluate((injectedCss) => {
    const root = document.querySelector("#stage").shadowRoot
    root.querySelector("#probe-css")?.remove()
    const s = document.createElement("style")
    s.id = "probe-css"
    s.textContent = injectedCss
    root.append(s)
  }, css)
  await page.waitForTimeout(180)
  report.variants.push({ name, css, nodes: await inspect() })
  await page.screenshot({
    path: path.join(here, `probe-${name}.jpg`),
    type: "jpeg",
    quality: 82,
  })
}
await writeFile(
  path.join(here, "geometry-cascade-probe.json"),
  JSON.stringify(report, null, 2),
)
console.log(JSON.stringify(report))
await browser.close()
