/** Observed browser acceptance for the six approved theme releases. */
import fs from "node:fs/promises"
import path from "node:path"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"

const root =
  process.env.APPROVED_QA_ROOT ||
  "/mnt/development/projects/tadazz-approved-themes-20261129"
const qa = path.join(root, ".approved-qa")
const run = process.env.CANDIDATE_RUN || "candidate-v1"
const out = path.join(
  qa,
  `themes-acceptance-${
    run
  }${process.env.ATTEMPT ? `-${process.env.ATTEMPT}` : ""}`,
)
const require = createRequire(path.join(root, "extensions/package.json"))
const { chromium, webkit, expect } = require("@playwright/test")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const state = JSON.parse(
  await fs.readFile(path.join(qa, "synthetic-account.json"), "utf8"),
)
const expected = JSON.parse(
  await fs.readFile(path.join(qa, "theme-flow-expectations.json"), "utf8"),
)
const slots = [
  "firstPaint",
  "opening",
  "lobby",
  "question",
  "answerCards",
  "voting",
  "timer",
  "voteLock",
  "resultsReveal",
  "leaderboard",
  "rankUpdate",
  "zzTransition",
  "interlude",
  "closing",
  "personalResult",
]
const report = {
  run,
  started: new Date().toISOString(),
  success: false,
  buildReceiptSha256: hash(
    await fs.readFile(path.join(qa, run, "build-receipt.json")),
  ),
  candidateIndexSha256: hash(
    await fs.readFile(path.join(qa, run, "web/index.html")),
  ),
  expectationsSha256: hash(
    await fs.readFile(path.join(qa, "theme-flow-expectations.json")),
  ),
  browsers: [],
  checks: [],
  screenshots: [],
  errors: [],
  failedAssets: [],
  coverage: { themes: [] },
}
const browsers = []
let currentPage = undefined
await fs.mkdir(out, { recursive: true })
const record = (name, detail = {}) => {
  report.checks.push({ name, passed: true, ...detail })
  console.log(JSON.stringify({ check: name, passed: true }))
}
const persist = () =>
  fs.writeFile(path.join(out, "report.json"), JSON.stringify(report, null, 2))
function watch(page) {
  return new Promise((resolve) => {
    currentPage = page
    page.on("pageerror", (e) => report.errors.push(e.message))
    page.on("response", (r) => {
      if (
        r.status() >= 400 &&
        /\.(?:webp|png|mp3|mp4|woff2|css|m?js)(?:\?|$)/.test(r.url())
      ) {
        report.failedAssets.push({ url: r.url(), status: r.status() })
      }
    })
    resolve()
  })
}
async function contextFor(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1200 },
    ...options,
  })
  await context.addInitScript(
    ({ token }) => {
      localStorage.setItem("token", token)
      localStorage.setItem("i18nextLng", "en")
    },
    { token: state.token },
  )
  await context.addCookies(state.cookies)
  const page = await context.newPage()
  await watch(page)

  return { context, page }
}
async function shot(page, name, locator) {
  const file = path.join(out, `${name}.jpg`)

  if (locator) {
    await expect(locator).toBeVisible({ timeout: 15000 })
    const box = await locator.boundingBox()
    assert(
      box && box.width > 0 && box.height > 0,
      "Visible stage required for screenshot",
    )
    await page.screenshot({
      path: file,
      clip: box,
      animations: "allow",
      type: "jpeg",
      quality: 90,
    })
  } else {
    await page.screenshot({
      path: file,
      animations: "allow",
      type: "jpeg",
      quality: 90,
    })
  }

  const data = await fs.readFile(file)
  report.screenshots.push({
    path: `${name}.jpg`,
    bytes: data.length,
    sha256: hash(data),
  })
}
async function settleEntrances(locator) {
  await locator.evaluate(async (element) => {
    const finite = element.getAnimations({ subtree: true }).filter((a) => {
      const t = a.effect?.getComputedTiming(),
        target = a.effect?.target
      const openingText =
        target instanceof Element &&
        target.matches(".full-opening-tag,.full-opening-footnote")

      return (
        a.playState === "running" &&
        t &&
        Number.isFinite(t.endTime) &&
        (t.endTime < 3000 || openingText)
      )
    })
    await Promise.allSettled(finite.map((a) => a.finished))
  })
}
async function layout(stage, label) {
  const observation = await stage.evaluate((el) => {
    const bound = el.getBoundingClientRect()
    const nodes = [
      ...el.querySelectorAll(
        ".og-question-text,.og-choice-title,.og-status,.ap-round-badge,.ap-clock-dock,.leader-head h2,.og-leader .team-name,.og-leader .team-score,.interlude-title,.interlude-sub,.ap-score-strip,.ap-score-name,.ap-score-value,.full-opening-tag,.full-opening-footnote,.ap-finale-caption,.tz-x-headline",
      ),
    ]
    const issues = []
    for (const n of nodes) {
      const b = n.getBoundingClientRect(),
        c = getComputedStyle(n)

      if (
        !b.width ||
        !b.height ||
        c.visibility === "hidden" ||
        c.display === "none"
      ) {
        continue
      }

      const text = n.textContent?.trim().slice(0, 130)

      if (
        b.left < bound.left - 2 ||
        b.right > bound.right + 2 ||
        b.top < bound.top - 2 ||
        b.bottom > bound.bottom + 2
      ) {
        issues.push({
          kind: "outside-stage",
          class: n.className,
          text,
          box: { x: b.x, y: b.y, w: b.width, h: b.height },
        })
      }

      if (
        n.matches(".og-question-text,.og-choice-title") &&
        (n.scrollWidth > n.clientWidth + 2 ||
          n.scrollHeight > n.clientHeight + 2)
      ) {
        issues.push({
          kind: "text-overflow",
          class: n.className,
          text,
          client: [n.clientWidth, n.clientHeight],
          scroll: [n.scrollWidth, n.scrollHeight],
        })
      }
    }
    const images = [...el.querySelectorAll("img")]
      .filter((n) => n.getBoundingClientRect().width > 0)
      .map((n) => ({
        src: n.currentSrc || n.src,
        loaded: n.complete && n.naturalWidth > 0,
      }))

    return {
      theme: el.getAttribute("data-original-theme"),
      version: el.getAttribute("data-original-version"),
      aspect: bound.width / bound.height,
      issues,
      images,
    }
  })
  assert.equal(observation.version, "1.1.0", label)
  assert(
    Math.abs(observation.aspect - 16 / 9) < 0.02,
    `${label}:stage aspect ${observation.aspect}`,
  )
  assert.deepEqual(
    observation.issues,
    [],
    `${label}: ${JSON.stringify(observation.issues)}`,
  )
  assert(
    observation.images.every((i) => i.loaded),
    `${label}: unloaded images ${JSON.stringify(observation.images)}`,
  )

  return observation
}
async function openGame(page, id) {
  await page.goto(`${state.origin}/studio/explore?lng=en`)
  await expect(page.locator("[data-catalogue-card]")).toHaveCount(19, {
    timeout: 20000,
  })
  const tile = page.locator(`[data-catalogue-card="${id}"]`)
  await tile.locator(".game-preview-trigger").click()
  await expect(page.locator("dialog:modal")).toBeVisible()
  await expect(tile.locator('[data-preview-ready="true"]')).toBeVisible({
    timeout: 25000,
  })
  const play = page.getByTestId("game-preview-play-pause")
  const range = tile.locator("input[type=range]").first()
  await expect(range).toHaveAttribute("aria-busy", "false", { timeout: 15000 })
  await expect(play).toBeEnabled()

  if ((await play.getAttribute("aria-label")) === "Pause") {
    await play.click()
  }

  await expect(range).toHaveAttribute("aria-busy", "false", { timeout: 15000 })
  await expect(play).toBeEnabled()
  await expect(play).not.toHaveAccessibleName("Pause")

  return {
    tile,
    stage: tile.locator('.tzv4-stage[data-original-version="1.1.0"]').last(),
    range,
  }
}
async function pressTimeline(range, key) {
  await expect(range).toHaveAttribute("aria-busy", "false", { timeout: 15000 })

  if (key === "Home" && (await range.inputValue()) === "0") {
    return
  }

  await range.press(key)
  await expect(range).toHaveAttribute("aria-busy", "false", { timeout: 15000 })
}
async function readyChapter(tile, range, { chapter, index }) {
  await expect(range).toHaveAttribute("aria-busy", "false", { timeout: 15000 })
  await expect(range).toHaveValue(String(index))
  const native = tile.locator(
    "[data-native-application-preview][data-preview-chapter-index]",
  )
  await expect(native).toHaveAttribute(
    "data-preview-chapter-index",
    String(chapter.index),
    { timeout: 15000 },
  )
  await expect(native).toHaveAttribute("data-preview-ready", "true", {
    timeout: 15000,
  })
  const phase = ["transition", "answerRecap"].includes(chapter.phase)
    ? "interlude"
    : chapter.phase
  await expect(native).toHaveAttribute("data-preview-phase", phase, {
    timeout: 15000,
  })
}
async function gameFlow(page, game) {
  const { tile, stage, range } = await openGame(page, game.id)
  const stops = game.chapters.filter(
    (c) => c.phase !== "question" && c.phase !== "answerCards",
  )
  assert.equal(
    Number(await range.getAttribute("max")),
    stops.length - 1,
    `${game.id} chapter count`,
  )
  await pressTimeline(range, "Home")
  const seen = new Set(),
    flow = []
  for (let i = 0; i < stops.length; i += 1) {
    const chapter = stops[i]

    if (i > 0) {
      await pressTimeline(range, "ArrowRight")
    }

    await readyChapter(tile, range, { chapter, index: i })
    await expect(stage).toBeVisible()
    assert.equal(await stage.getAttribute("data-original-theme"), game.id)

    if (chapter.questionIndex !== undefined) {
      const q = game.questions[chapter.questionIndex]
      await expect(stage.locator(".og-question-text")).toHaveText(q.title, {
        timeout: 10000,
      })

      if (chapter.phase === "voting") {
        await expect(stage.locator("[data-v4-choice]")).toHaveCount(
          q.answers.length,
        )
        seen.add(q.index)
      }

      if (chapter.phase === "results") {
        await expect(stage.locator(".ap-world")).toHaveAttribute(
          "data-approved-scene",
          "survey-results",
          { timeout: 15000 },
        )
        await expect(stage.locator("[data-v4-choice]")).toHaveCount(
          q.answers.length,
        )
        await expect
          .poll(
            () =>
              stage
                .locator("[data-v4-choice].is-correct")
                .evaluateAll((nodes) =>
                  nodes.map(
                    (n) => Number(n.getAttribute("data-v4-choice")) + 1,
                  ),
                ),
            {
              timeout: 5000,
              message: `${game.id}:native result reveal ${q.authoredKey}`,
            },
          )
          .toEqual(q.solutions.map((s) => s.number))
        const correct = await stage
          .locator("[data-v4-choice].is-correct")
          .evaluateAll((nodes) =>
            nodes.map((n) => Number(n.getAttribute("data-v4-choice")) + 1),
          )
        assert.deepEqual(
          correct,
          q.solutions.map((s) => s.number),
          `${game.id}:authored correct answers for ${q.authoredKey}`,
        )
        flow.push({
          chapter: chapter.index,
          questionIndex: q.index,
          phase: chapter.phase,
          correctMarked: correct,
        })
      }

      if (
        chapter.questionIndex === 0 ||
        q.answers.length === 5 ||
        (q.answers.some((a) => a.imageUrl) && chapter.phase === "voting")
      ) {
        await settleEntrances(stage)
        await layout(stage, `${game.id}:${chapter.id}`)

        if (chapter.questionIndex === 0) {
          await shot(page, `${game.id}-gallery-${chapter.phase}`, stage)
        }
      }
    } else {
      await settleEntrances(stage)
      await shot(
        page,
        `${game.id}-gallery-${chapter.index}-${chapter.phase}`,
        stage,
      )
      await readyChapter(tile, range, { chapter, index: i })
      flow.push({ chapter: chapter.index, phase: chapter.phase })
    }
  }
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    Array.from({ length: 18 }, (_, i) => i),
  )
  assert.equal(stops.at(-1).phase, "closing")
  // A paused seek presents the closing frame; play its real duration before replay.
  const finish = page.getByTestId("game-preview-play-pause")

  if (
    (await finish.count()) &&
    (await finish.getAttribute("aria-label")) !== "Pause"
  ) {
    await finish.click()
  }

  await expect(page.getByTestId("game-preview-replay")).toBeVisible({
    timeout: 15000,
  })
  await page.getByTestId("game-preview-replay").click()
  await expect(
    page.getByTestId("game-preview-play-pause"),
  ).toHaveAccessibleName("Pause")
  await page.keyboard.press("Escape")
  await expect(page.locator("dialog:modal")).toHaveCount(0)
  await page.mouse.move(0, 0)
  await expect(page.locator("[data-preview-active]")).toHaveCount(0)
  record(`${game.id}-all18questions-results-acts-finale-replay`, { flow })
  report.coverage.themes.push({
    id: game.id,
    version: "1.1.0",
    questionCount: 18,
    visitedQuestionIndices: [...seen].sort((a, b) => a - b),
    renderedSlots: [],
    flowComplete: true,
    passed: false,
  })
  await persist()
}
function fixtureCall(page, fixtureMethod, ...fixtureArgs) {
  return new Promise((resolve) => {
    resolve(
      page.evaluate(
        ({ method, args }) =>
          new Promise((resolveFixture) => {
            const api = window.__approvedThemeQA

            if (!api || typeof api[method] !== "function") {
              throw Error(`Fixture method unavailable: ${method}`)
            }

            resolveFixture(api[method](...args))
          }),
        { method: fixtureMethod, args: fixtureArgs },
      ),
    )
  })
}
async function rendererCoverage(page, game) {
  const fixture =
    process.env.APPROVED_FIXTURE_URL ||
    `${state.origin}/@fs/${
      root
    }/extensions/qa/approved-themes/renderer-fixture.html`
  await page.goto(fixture)
  await page.waitForFunction(() => window.__approvedThemeQA?.ready === true)
  await fixtureCall(page, "setTheme", game.id)
  const stage = page.locator('.tzv4-stage[data-original-version="1.1.0"]')
  const coverage = report.coverage.themes.find((x) => x.id === game.id)
  for (const slot of slots) {
    const cueOffset = await page.evaluate(
      () => window.__approvedThemeQA.cues.length,
    )
    await fixtureCall(page, "showSlot", slot, {
      question: game.questions[0].title,
      answerCount: 4,
      ...(slot === "zzTransition" ? { pauseAtCue: "wipe-covered" } : {}),
    })
    await expect(stage).toBeVisible()

    if (slot === "zzTransition") {
      await page.waitForFunction(
        (offset) =>
          window.__approvedThemeQA.cues
            .slice(offset)
            .some((c) => c.name === "wipe-covered"),
        cueOffset,
        { timeout: 5000 },
      )
      await shot(page, `${game.id}-slot-${slot}`, stage)
      record(`${game.id}-native-wipe-covered-cue`, {
        cues: await page.evaluate(
          (offset) => window.__approvedThemeQA.cues.slice(offset),
          cueOffset,
        ),
      })
      await fixtureCall(page, "resume")
    }

    if (slot === "closing") {
      await page.waitForFunction(
        (offset) =>
          window.__approvedThemeQA.cues
            .slice(offset)
            .some((c) => c.name === "finale-impact"),
        cueOffset,
        { timeout: 6000 },
      )
      await stage.locator(".full-grand-finale").evaluate(async (element) => {
        const entrances = element
          .getAnimations({ subtree: true })
          .filter((animation) => {
            const end = animation.effect?.getComputedTiming().endTime

            return Number.isFinite(end) && end > 0 && end <= 6000
          })
        await Promise.allSettled(
          entrances.map((animation) => animation.finished),
        )
      })
      await fixtureCall(page, "pause")
    }

    await settleEntrances(stage)
    await layout(stage, `${game.id}:${slot}`)

    if (slot !== "zzTransition") {
      await shot(page, `${game.id}-slot-${slot}`, stage)
    }

    if (slot === "closing") {
      await fixtureCall(page, "resume")
    }

    coverage.renderedSlots.push(slot)
  }
  record(`${game.id}-all15slots`, {
    renderedSlots: [...coverage.renderedSlots],
  })
  for (const count of [2, 3, 4, 5]) {
    await fixtureCall(page, "showSlot", "voting", {
      answerCount: count,
      imageAnswers: true,
    })
    await expect(stage.locator("[data-v4-choice]")).toHaveCount(count)
    await settleEntrances(stage)
    await layout(stage, `${game.id}:images${count}`)
    assert.equal(await stage.locator(".og-choice-image").count(), count)

    if (count === 5) {
      await shot(page, `${game.id}-five-image-answers`, stage)
    }
  }
  for (const [label, counts] of [
    ["survey-tie", [9, 9, 3, 0]],
    ["survey-zero", [0, 0, 0, 0]],
  ]) {
    await fixtureCall(page, "showSlot", "resultsReveal", {
      answerCount: 4,
      mode: "survey",
      counts,
    })
    await settleEntrances(stage)
    await layout(stage, `${game.id}:${label}`)
    await shot(page, `${game.id}-${label}`, stage)
  }
  record(`${game.id}-2to5-image-answers-survey-tie-zero`)
  await fixtureCall(page, "showSlot", "question", {
    question: game.questions[0].title,
    answerCount: 4,
  })
  const panel = await stage.getByTestId("tadazz-question-panel").elementHandle()
  const title = await stage.locator(".og-question-text").elementHandle()
  for (const slot of ["answerCards", "voting", "voteLock", "resultsReveal"]) {
    await fixtureCall(page, "showSlot", slot, {
      question: game.questions[0].title,
      answerCount: 4,
      continuous: true,
    })
    assert(
      await stage
        .getByTestId("tadazz-question-panel")
        .evaluate((e, p) => e === p, panel),
      `${game.id}:panel continuity ${slot}`,
    )
    assert(
      await stage
        .locator(".og-question-text")
        .evaluate((e, p) => e === p, title),
      `${game.id}:text continuity ${slot}`,
    )
  }
  record(`${game.id}-question-dom-continuity`)
  await fixtureCall(page, "showSlot", "timer", { answerCount: 4, seconds: 12 })
  const clock = stage.locator(".ap-clock-dock .countdown-value")
  await expect(clock).toBeVisible()
  const before = Number(await clock.textContent())
  assert(before > 0)
  await expect
    .poll(async () => Number(await clock.textContent()), { timeout: 3500 })
    .toBeLessThan(before)
  await fixtureCall(page, "pause")
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
  const paused = await clock.textContent()
  await page.waitForTimeout(700)
  assert.equal(await clock.textContent(), paused)
  await fixtureCall(page, "resume")
  await expect
    .poll(async () => Number(await clock.textContent()), { timeout: 3500 })
    .toBeLessThan(Number(paused))
  record(`${game.id}-live-clock-pause-resume`)
  await fixtureCall(page, "setReducedMotion", true)
  await fixtureCall(page, "showSlot", "resultsReveal", {
    answerCount: 5,
    mode: "quiz",
    direction: "rtl",
    question: "איזו תשובה מתאימה לשאלה הזאת? בדיקת תצוגה בעברית",
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
  await settleEntrances(stage)
  await layout(stage, `${game.id}:narrow-rtl-reduced`)
  await shot(page, `${game.id}-phone-rtl-reduced`, stage)
  const body = await page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  assert(body.scrollWidth <= body.width + 1, `${game.id}:horizontal overflow`)
  await page.setViewportSize({ width: 1920, height: 1200 })
  await fixtureCall(page, "setReducedMotion", false)
  await fixtureCall(page, "unmount")
  await expect(page.locator(".tzv4-stage")).toHaveCount(0)
  record(`${game.id}-narrow-rtl-reduced-motion-and-unmount`)
  coverage.passed = true
  await persist()
}

try {
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  })
  browsers.push(browser)
  report.browsers.push("chromium")
  const { context, page } = await contextFor(browser)
  for (const game of expected.games) {
    await gameFlow(page, game)
  }
  for (const game of expected.games) {
    await rendererCoverage(page, game)
  }
  await context.close()
  await browser.close()
  const safari = await webkit.launch({ headless: true })
  browsers.push(safari)
  report.browsers.push("webkit")
  const wk = await contextFor(safari, {
    viewport: { width: 1280, height: 800 },
  })
  for (const game of expected.games) {
    const { stage, range, tile } = await openGame(wk.page, game.id)
    const first = game.chapters
      .filter((c) => c.phase !== "question" && c.phase !== "answerCards")
      .findIndex((c) => c.phase === "voting")
    await pressTimeline(range, "Home")
    for (let i = 0; i < first; i += 1) {
      await pressTimeline(range, "ArrowRight")
    }
    await expect(stage.locator(".og-question-text")).toHaveText(
      game.questions[0].title,
      { timeout: 15000 },
    )
    await settleEntrances(stage)
    await layout(stage, `${game.id}:webkit`)
    await shot(wk.page, `${game.id}-webkit`, stage)
    await wk.page.keyboard.press("Escape")
    await wk.page.mouse.move(0, 0)
    await expect(tile.locator("[data-preview-active]")).toHaveCount(0)
    record(`${game.id}-webkit-real-stage`)
  }
  await wk.context.close()
  assert.deepEqual(report.errors, [])
  assert.deepEqual(report.failedAssets, [])
  assert(
    report.coverage.themes.every(
      (x) => x.passed && x.flowComplete && x.renderedSlots.length === 15,
    ),
  )
  report.success = true
} catch (error) {
  report.failure = error.stack || String(error)

  try {
    if (currentPage && !currentPage.isClosed()) {
      await shot(currentPage, "failure")
    }
  } catch {
    // A failed optional screenshot must not replace the recorded test failure.
  }

  process.exitCode = 1
} finally {
  report.finished = new Date().toISOString()
  await persist()
  for (const browser of browsers) {
    await browser.close()
  }
  console.log(
    JSON.stringify({
      success: report.success,
      run,
      output: out,
      checks: report.checks.length,
      screenshots: report.screenshots.length,
      failure: report.failure,
      errors: report.errors,
    }),
  )
}
