import assert from "node:assert/strict"
import { chromium } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url))
const manifests = [
  "/mnt/development/projects/tadazz-preview-label-geometry-20261204/extensions/qa/preview-label-geometry-20261204/baseline/candidate-server.json",
  path.join(here, "candidate-b67d7835/candidate-server.json"),
  path.join(here, "candidate-a3a3f5b7/candidate-server.json"),
]
const report = { startedAt: new Date().toISOString(), scope: "Exact preserved native 0bb baseline, production b67 binary and a3 union binary, same unmodified public Family source and two failing result chapters. No CSS injection.", cases: [], errors: [] }
const directory = path.join(here, "screenshots/family-badge-baseline")
await mkdir(directory, { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: "/opt/credit-monitor/browser/chrome", args: ["--no-sandbox"] })
const overlap = (a, b) => ({ x: Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)), y: Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)) })
try {
  for (const manifest of manifests) {
    const server = JSON.parse(await readFile(manifest, "utf8"))
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
    await page.route("**/*", route => new URL(route.request().url()).origin === server.origin && ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort())
    try {
      await page.goto(server.origin + "/?game=family-mixup", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await page.waitForFunction(() => document.getElementById("status")?.dataset.ready === "true", null, { timeout: 120_000 })
      for (const index of [33, 210]) {
        await page.evaluate(index => window.fullPreviewQA.session.seekChapter(window.fullPreviewQA.session.chapters[index].id, new AbortController().signal), index)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await page.waitForFunction(index => { const root = document.getElementById("stage").shadowRoot; return root.querySelector("[data-native-application-preview]")?.getAttribute("data-preview-chapter-index") === String(index) && [...root.querySelectorAll("img")].every(image => image.complete && image.naturalWidth > 0) }, index, { timeout: 45_000 })
        const state = await page.evaluate(() => {
          const root = document.getElementById("stage").shadowRoot
          const box = element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height } }
          const visible = element => getComputedStyle(element).visibility !== "hidden" && getComputedStyle(element).display !== "none" && element.getBoundingClientRect().width > 0
          const take = selector => [...root.querySelectorAll(selector)].filter(visible).map(element => ({ text: element.textContent.trim(), rect: box(element) }))
          return { snapshot: window.fullPreviewQA.session.snapshot(), badges: take(".answer-result-badge"), numbers: take(".fm-choice-number,.fm-answer-index,.answer-index"), choices: take("[data-v4-choice]"), rowGap: getComputedStyle(root.querySelector(".fm-answers")).rowGap }
        })
        assert.equal(state.numbers.length, 4, "The baseline comparison must measure all four actual number plates")
        assert.equal(state.badges.length, 1, "The original correct-answer badge must be present")
        const overlaps = state.badges.flatMap(badge => state.numbers.map(number => ({ badge: badge.text, number: number.text, ...overlap(badge.rect, number.rect) }))).filter(item => item.x > 2 && item.y > 2)
        const file = path.join(directory, `${server.revision.slice(0, 8)}-${index}.jpg`)
        await page.screenshot({ path: file, type: "jpeg", quality: 84 })
        const bytes = await readFile(file)
        const row = { revision: server.revision, renderer: server.renderer, index, state, overlaps, screenshot: path.relative(here, file), screenshotSha256: createHash("sha256").update(bytes).digest("hex") }
        report.cases.push(row); console.log(JSON.stringify({ revision: server.revision, index, overlaps }))
      }
    } catch (error) { report.errors.push({ revision: server.revision, error: String(error) }) }
    finally { await page.close(); await writeFile(path.join(here, "family-badge-baseline.json"), JSON.stringify(report, null, 2)) }
  }
} finally { await browser.close(); report.finishedAt = new Date().toISOString(); await writeFile(path.join(here, "family-badge-baseline.json"), JSON.stringify(report, null, 2)) }
if (report.errors.length || report.cases.length !== 6) process.exitCode = 1
