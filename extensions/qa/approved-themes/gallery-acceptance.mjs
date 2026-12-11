import fs from "node:fs/promises"
import path from "node:path"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
const root =
  process.env.APPROVED_QA_ROOT ||
  "/mnt/development/projects/tadazz-approved-themes-20261129"
const qa = path.join(root, ".approved-qa")
const require = createRequire(path.join(root, "extensions/package.json"))
const { chromium, webkit, expect } = require("@playwright/test")
const state = JSON.parse(
  await fs.readFile(path.join(qa, "synthetic-account.json"), "utf8"),
)
const run = process.env.CANDIDATE_RUN || "candidate-v1"
const out = path.join(
  qa,
  `gallery-acceptance-${
    run
  }${process.env.ATTEMPT ? `-${process.env.ATTEMPT}` : ""}`,
)
await fs.mkdir(out, { recursive: true })
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const receiptPath = path.join(qa, run, "build-receipt.json")
const candidateIndexPath = path.join(qa, run, "web", "index.html")
const report = {
  run,
  started: new Date().toISOString(),
  buildReceiptSha256: hash(await fs.readFile(receiptPath)),
  candidateIndexSha256: hash(await fs.readFile(candidateIndexPath)),
  browsers: [],
  checks: [],
  screenshots: [],
  errors: [],
  success: false,
}
const browsers = []
const record = (name, detail = {}) => {
  report.checks.push({ name, passed: true, ...detail })
  console.log(JSON.stringify({ check: name, passed: true }))
}
async function shot(page, name) {
  await page.screenshot({
    path: path.join(out, `${name}.jpg`),
    type: "jpeg",
    quality: 90,
  })
  report.screenshots.push(`${name}.jpg`)
}
async function contextFor(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...options,
  })
  await context.addInitScript(
    ({ token }) => {
      localStorage.setItem("token", token)
      localStorage.setItem("i18nextLng", "en")
      window.__audioQA = []
      window.__audioElements = []
      const original = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function play() {
        const item = {
          src: this.currentSrc || this.src,
          muted: this.muted,
          volume: this.volume,
        }
        window.__audioQA.push(item)
        window.__audioElements.push(this)
        const result = original.call(this)
        result?.then(
          () => {
            item.resolved = true

            return true
          },
          (error) => {
            const { name: errorName } = error
            item.error = errorName

            return errorName
          },
        )

        return result
      }
    },
    { token: state.token },
  )
  await context.addCookies(state.cookies)
  const page = await context.newPage()
  page.on("pageerror", (error) => report.errors.push(error.message))

  return { context, page }
}
async function gallery(page, lang = "en") {
  await page.goto(`${state.origin}/studio/explore?lng=${lang}`)
  await expect(page.locator("[data-catalogue-card]")).toHaveCount(19, {
    timeout: 20000,
  })
  await page.mouse.move(0, 0)
}
async function overflow(page) {
  const value = await page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  assert(value.scrollWidth <= value.width + 1, JSON.stringify(value))

  return value
}
async function fullControlsVisible(page) {
  const boxes = await page.locator("dialog:modal").evaluate((dialog) => {
    const d = dialog.getBoundingClientRect()

    return [...dialog.querySelectorAll("button,input[type=range]")]
      .filter(
        (e) =>
          e.getBoundingClientRect().width && e.getBoundingClientRect().height,
      )
      .map((e) => {
        const b = e.getBoundingClientRect()

        return {
          name: e.getAttribute("aria-label"),
          x: b.x,
          y: b.y,
          right: b.right,
          bottom: b.bottom,
          w: b.width,
          h: b.height,
          dialog: { x: d.x, y: d.y, right: d.right, bottom: d.bottom },
        }
      })
  })
  for (const b of boxes) {
    assert(
      b.x >= b.dialog.x - 1 &&
        b.y >= b.dialog.y - 1 &&
        b.right <= b.dialog.right + 1 &&
        b.bottom <= b.dialog.bottom + 1,
      JSON.stringify(b),
    )
  }

  return boxes
}

try {
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  })
  browsers.push(browser)
  report.browsers.push("chromium")
  const { context, page } = await contextFor(browser)
  await gallery(page)
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(180)
    const bounds = await overflow(page)
    const actions = await page
      .locator("[data-catalogue-card]")
      .first()
      .locator(".catalogue-studio-actions")
      .evaluate((e) =>
        [...e.children].map((n) => {
          const b = n.getBoundingClientRect()

          return { x: b.x, y: b.y, w: b.width, h: b.height }
        }),
      )
    assert.equal(Math.round(actions[0].y), Math.round(actions[1].y))
    assert(actions.every((a) => a.h >= 43))
    await shot(page, `gallery-${width}`)
    record(`gallery-layout-${width}`, { ...bounds, actions })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole("searchbox").fill("Crown")
  await expect(page.locator("[data-catalogue-card]")).toHaveCount(1)
  await page.getByRole("searchbox").fill("")
  await expect(page.locator("[data-catalogue-card]")).toHaveCount(19)
  record("gallery-search")
  const family = page.locator('[data-catalogue-card="family-mixup"]')
  await family.locator("summary").click()
  await expect(family.locator("details")).toHaveAttribute("open", "")
  await shot(page, "gallery-details")
  await family.locator("summary").click()
  record("details-expand-collapse")
  await family.locator("[data-preview-cover-action]").hover()
  await expect(family.locator('[data-preview-mode="teaser"]')).toBeVisible()
  await expect(family.locator('[data-preview-ready="true"]')).toBeVisible({
    timeout: 20000,
  })
  assert.equal(await page.locator("dialog:modal").count(), 0)
  assert.equal(
    await page.evaluate(
      () => window.__audioQA.filter((a) => !a.muted && a.volume > 0).length,
    ),
    0,
  )
  const renderer = await family.locator("[data-preview-engine]").elementHandle()
  await shot(page, "gallery-hover-muted")
  record("hover-real-stage-muted-no-modal")
  await family.locator("[data-preview-cover-action]").click()
  await expect(page.locator("dialog:modal")).toBeVisible()
  await expect(
    page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Pause")
  assert(
    await family
      .locator("[data-preview-engine]")
      .evaluate((node, previous) => node === previous, renderer),
  )
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          window.__audioElements.some(
            (a) => !a.muted && a.volume > 0 && !a.paused && a.currentTime > 0,
          ),
        ),
      { timeout: 10000 },
    )
    .toBe(true)
  record("click-promotes-same-renderer-and-plays-audible-audio")
  record("modal-controls-visible-1440", {
    boxes: await fullControlsVisible(page),
  })
  await shot(page, "preview-desktop")
  await page.getByTestId("game-preview-play-pause").click()
  await expect(
    page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Resume")
  const paused = await family
    .locator("[data-preview-chapter-index]")
    .getAttribute("data-preview-chapter-index")
  await page.waitForTimeout(650)
  assert.equal(
    await family
      .locator("[data-preview-chapter-index]")
      .getAttribute("data-preview-chapter-index"),
    paused,
  )
  record("pause-is-stable")
  await page.getByTestId("game-preview-sound").click()
  await expect(page.getByTestId("game-preview-sound")).toHaveAccessibleName(
    "Enable sound",
  )
  await page.getByTestId("game-preview-play-pause").click()
  await expect(page.getByTestId("game-preview-sound")).toHaveAccessibleName(
    "Enable sound",
  )
  record("resume-respects-explicit-mute")
  await page.locator("dialog:modal").getByTestId("game-viewer-expand").click()
  assert.equal(await page.locator("dialog:modal").count(), 1)
  assert(
    await family
      .locator("[data-preview-engine]")
      .evaluate((node, previous) => node === previous, renderer),
  )
  await page.locator("dialog:modal").getByTestId("game-viewer-expand").click()
  record("expand-collapse-retains-renderer")
  const phases = new Set()
  const flow = []
  const deadline = Date.now() + 65000
  let resultsIndex = null
  let secondQuestion = false

  while (Date.now() < deadline) {
    const stage = family.locator("[data-preview-phase]")
    const p = await stage.getAttribute("data-preview-phase")
    const chapter = Number(
      await stage.getAttribute("data-preview-chapter-index"),
    )
    phases.add(p)

    if (flow.at(-1)?.chapter !== chapter) {
      flow.push({ chapter, phase: p, at: new Date().toISOString() })
    }

    if (p === "results") {
      resultsIndex = chapter
    }

    if (p === "question" && resultsIndex !== null && chapter > resultsIndex) {
      secondQuestion = true

      break
    }

    await page.waitForTimeout(150)
  }

  report.flow = flow
  assert(
    secondQuestion,
    "Playback did not advance from results to next authored question",
  )
  assert(phases.has("results"), "Results were not observed")
  await expect(family.locator("[data-preview-engine]")).toContainText(
    "You're running a race",
  )
  record("unassisted-opening-question-vote-result-next", {
    phases: [...phases],
    flow,
  })
  await shot(page, "preview-second-question")
  await family.locator("input[type=range]").first().press("End")
  await expect(page.getByTestId("game-preview-replay")).toBeVisible({
    timeout: 12000,
  })
  await page.getByTestId("game-preview-replay").click()
  await expect(
    page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Pause")
  record("ending-and-replay")
  await page.setViewportSize({ width: 640, height: 360 })
  await page.waitForTimeout(200)
  record("modal-controls-visible-short", {
    boxes: await fullControlsVisible(page),
  })
  await shot(page, "preview-short-landscape")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press("Escape")
  await expect(page.locator("dialog:modal")).toHaveCount(0)
  await page.mouse.move(0, 0)
  await expect(page.locator("[data-preview-active]")).toHaveCount(0)
  record("escape-closes-and-releases-stage")
  await family.locator("[data-preview-cover-action]").hover()
  await expect(family.locator('[data-preview-mode="teaser"]')).toBeVisible()
  await page
    .locator('[data-catalogue-card="royal-quiz"] [data-preview-cover-action]')
    .hover()
  await expect(page.locator("[data-preview-active]")).toHaveCount(1)
  await expect(
    page.locator(
      '[data-catalogue-card="royal-quiz"] [data-preview-mode="teaser"]',
    ),
  ).toBeVisible()
  await page.mouse.wheel(0, 250)
  await expect(page.locator("[data-preview-active]")).toHaveCount(0)
  record("one-teaser-and-scroll-cancels")
  await page.setViewportSize({ width: 390, height: 844 })
  await gallery(page)
  await family.locator(".game-preview-trigger").click()
  await expect(page.locator("dialog:modal")).toBeVisible()
  await expect(family.locator('[data-preview-ready="true"]')).toBeVisible()
  record("modal-controls-visible-phone", {
    boxes: await fullControlsVisible(page),
  })
  await shot(page, "preview-phone")
  await page.keyboard.press("Escape")
  await gallery(page, "he")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await overflow(page)
  await shot(page, "gallery-hebrew-phone")
  record("gallery-hebrew-rtl")
  await context.close()
  const touch = await contextFor(browser, {
    viewport: { width: 768, height: 1024 },
    isMobile: true,
    hasTouch: true,
  })
  await gallery(touch.page)
  const tile = touch.page.locator('[data-catalogue-card="family-mixup"]')
  const box = await tile.locator("[data-preview-cover-action]").boundingBox()
  const point = {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  }
  const cdp = await touch.context.newCDPSession(touch.page)
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  })
  await touch.page.waitForTimeout(600)
  await expect(tile.locator('[data-preview-mode="teaser"]')).toBeVisible()
  assert.equal(await touch.page.locator("dialog:modal").count(), 0)
  await shot(touch.page, "gallery-touch-hold")
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  })
  await expect(touch.page.locator("[data-preview-active]")).toHaveCount(0)
  assert.equal(await touch.page.locator("dialog:modal").count(), 0)
  record("touch-hold-muted-and-release-no-click")
  await touch.page.touchscreen.tap(point.x, point.y)
  await expect(touch.page.locator("dialog:modal")).toBeVisible()
  await expect(
    touch.page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Pause")
  record("touch-tap-starts-modal")
  await touch.page
    .locator("dialog:modal")
    .getByTestId("game-viewer-close")
    .click()
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  })
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: point.x, y: point.y - 90 }],
  })
  await touch.page.waitForTimeout(550)
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  })
  assert.equal(await touch.page.locator("dialog:modal").count(), 0)
  assert.equal(await touch.page.locator("[data-preview-active]").count(), 0)
  record("touch-pan-does-not-launch-preview")
  await touch.context.close()
  await browser.close()
  const safari = await webkit.launch({ headless: true })
  browsers.push(safari)
  report.browsers.push("webkit")
  const wk = await contextFor(safari, {
    viewport: { width: 1024, height: 768 },
  })
  await gallery(wk.page)
  await wk.page
    .locator('[data-catalogue-card="royal-quiz"] [data-preview-cover-action]')
    .click()
  await expect(wk.page.locator("dialog:modal")).toBeVisible()
  await expect(
    wk.page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Pause", { timeout: 20000 })
  await fullControlsVisible(wk.page)
  await shot(wk.page, "preview-webkit")
  record("webkit-modal-and-playback")
  await wk.context.close()
  assert.deepEqual(report.errors, [])
  report.success = true
} catch (error) {
  report.failure = error.stack
  throw error
} finally {
  report.finished = new Date().toISOString()
  await fs.writeFile(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  )
  for (const browser of browsers) {
    await browser.close()
  }
  console.log(
    JSON.stringify({
      success: report.success,
      run,
      output: out,
      checks: report.checks.length,
      failure: report.failure,
      errors: report.errors,
    }),
  )
}
