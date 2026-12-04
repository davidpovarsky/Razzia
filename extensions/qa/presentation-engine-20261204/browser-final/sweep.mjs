import assert from "node:assert/strict"
import { chromium, webkit } from "@playwright/test"
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const server = JSON.parse(await readFile(process.env.QA_SERVER_MANIFEST || path.join(here, "candidate-server.json"), "utf8"))
if (process.env.QA_EXPECT_REVISION) assert.equal(server.revision, process.env.QA_EXPECT_REVISION)
const engine = process.env.QA_BROWSER || "chromium"
const attempt = process.env.QA_ATTEMPT || "initial"
const allViewports = [{ name: "desktop", width: 1280, height: 820 }, { name: "tablet", width: 820, height: 1180 }, { name: "mobile", width: 390, height: 844 }]
const viewportNames = process.env.QA_VIEWPORTS?.split(",")
if (viewportNames) assert(viewportNames.length > 0 && new Set(viewportNames).size === viewportNames.length && viewportNames.every(name => allViewports.some(view => view.name === name)))
const viewports = viewportNames ? allViewports.filter(view => viewportNames.includes(view.name)) : allViewports
assert(["chromium", "webkit"].includes(engine))
const label = `sweep-${engine}-${attempt}`
const directory = path.join(here, "screenshots", label)
await mkdir(directory, { recursive: true })
const selection = process.env.QA_RETEST_LIST ? JSON.parse(await readFile(process.env.QA_RETEST_LIST, "utf8")) : null
const requested = selection ? new Set(selection.map(item => `${item.game}/${item.viewport}/${item.index}`)) : null
const normalize = text => (text || "").replace(/\s+/gu, " ").trim()
const inside = (small, big, tolerance = 2) => small.x >= big.x - tolerance && small.y >= big.y - tolerance && small.right <= big.right + tolerance && small.bottom <= big.bottom + tolerance
const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.x, b.x) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 2
const report = {
  startedAt: new Date().toISOString(), engine, attempt, revision: server.revision, renderer: server.renderer,
  scope: "Requested authored chapters of the eight original public demos through the existing public provider and exact digest-verified native renderer, paused seek at desktop/tablet/mobile. Selection, if supplied, lists every failed/unvisited key and explicit previously passed parity cases. Includes hidden question and answerCards phases. No fabricated votes or authored edits; no private, production, phone or room calls. This is rendered-state/layout/decode acceptance, not full-duration musical audition.",
  publicSources: server.publicSources, games: [], checks: [], failures: [], unvisited: [], screenshots: [], pageErrors: [], blockedRequests: [], complete: false,
}
const chromiumExecutable = process.env.QA_CHROMIUM_EXECUTABLE || (process.platform === "linux" ? "/opt/credit-monitor/browser/chrome" : undefined)
const browser = await (engine === "webkit" ? webkit : chromium).launch(engine === "webkit" ? { headless: true } : {
  headless: true,
  ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
  ...(process.platform === "linux" ? { args: ["--no-sandbox"] } : {}),
})
report.browser = browser.version()
const persist = async () => writeFile(path.join(here, label + ".json"), JSON.stringify(report, null, 2))
const capture = async (page, name, record) => {
  const file = path.join(directory, name + ".jpg")
  await page.screenshot({ path: file, type: "jpeg", quality: 80 })
  const bytes = await readFile(file)
  const item = { ...record, path: path.relative(here, file), bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }
  report.screenshots.push(item)
  return item.path
}
async function seek(page, index) {
  let timeout
  try {
    await Promise.race([
      page.evaluate(async index => {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 45_000)
        try { await window.fullPreviewQA.session.seekChapter(window.fullPreviewQA.session.chapters[index].id, controller.signal) }
        finally { clearTimeout(timer) }
      }, index),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Real renderer commit deadline exceeded after 60s")), 60_000) }),
    ])
  } finally { clearTimeout(timeout) }
  await page.waitForFunction(index => {
    const owner = window.fullPreviewQA
    if (!owner) return false
    const view = owner.inspect()
    return view.index === index && view.native?.index === String(index) && view.native?.ready === "true" && view.native.visible
  }, index, { timeout: 30_000 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.waitForFunction(() => {
    const value = window.fullPreviewQA.inspect()
    return value.images.every(image => image.complete && image.width > 0) && value.renderedMedia.every(media => media.readyState >= 1 || media.error)
  }, null, { timeout: 30_000 })
  // Readiness must describe the settled DOM after layout/image replacement,
  // not an earlier image element that a native scene just replaced.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.waitForFunction(() => window.fullPreviewQA.inspect().images.every(image => image.complete && image.width > 0), null, { timeout: 30_000 })
}
function verify(state, index, chapter) {
  const issues = []
  const test = (value, message) => { if (!value) issues.push(message) }
  test(state.index === index && state.snapshot.chapterId === chapter.id, "session identifies requested chapter")
  test(state.snapshot.clock.paused === true && state.snapshot.clock.elapsedMs === 0, "seek reconstructs a paused zero-elapsed stage")
  test(state.native?.ready === "true" && state.native?.visible, "native renderer commits a visible stage")
  const nativePhase = ["transition", "media", "answerRecap"].includes(chapter.phase) ? "interlude" : chapter.phase
  test(state.native?.phase === nativePhase, `native phase matches authored ${chapter.phase} through ${nativePhase}: ${state.native?.phase}`)
  test(state.native?.index === String(index), "native chapter index matches requested chapter")
  test(Boolean(state.native?.text.length) || (state.cardKind === "media" && state.expected.textOverlay === false && (state.images.length > 0 || state.renderedMedia.length > 0)), "native stage presents text or its explicitly authored textless cinema media")
  test(state.theme?.locale === "en", "requested locale reaches the original renderer")
  test(state.media.every(media => media.paused || media.ended), "paused seek owns no active audio/video")
  test(state.renderedMedia.every(media => (media.paused || media.ended) && !media.error), "authored media is paused and has no decoder error")
  test(state.plays === 0, "muted preview has never called media.play")
  test(state.errors.length === 0, "no provider fixture error")
  test(state.images.every(image => image.complete && image.width > 0 && image.height > 0), "all visible images decoded")
  test(state.fitOverflow.length === 0, "visible stage text reports no fitting overflow: " + state.fitOverflow.map(item => item.text).join(" | "))
  if (state.cardKind === "media") {
    if (state.expected.mediaType === "image") test(state.images.some(image => image.src.endsWith(state.expected.mediaUrl)), "cinema image is the authored source")
    else test(state.renderedMedia.some(media => media.src.endsWith(state.expected.mediaUrl) && media.readyState >= 1 && media.duration > 0 && !media.error), "cinema audio/video loads the authored source and measured duration")
  }
  if (["quiz", "survey"].includes(state.cardKind)) {
    const expected = normalize(state.expected.question)
    test(state.question?.visible && normalize(state.question.text) === expected, "full authored question rendered visibly without stale text")
    test(inside(state.question.rect, state.stageRect), "question panel stays inside stage")
    const count = chapter.phase === "question" ? 0 : state.expected.answers.length
    test(state.choices.length === count, `actual answer count matches ${count}: ${state.choices.length}`)
    for (let i = 0; i < state.choices.length; i += 1) {
      const choice = state.choices[i], answer = state.expected.answers[i]
      test(choice.index === String(i), `choice ${i} has current authored position`)
      test(choice.disabled, `choice ${i} is non-voting in read-only preview`)
      test(inside(choice.rect, state.stageRect), `choice ${i} stays inside stage`)
      test(!overlaps(choice.rect, state.question.rect), `choice ${i} does not overlap question`)
      for (const other of state.choices.slice(i + 1)) test(!overlaps(choice.rect, other.rect), `choice ${i} does not overlap choice ${other.index}`)
      if (answer && answer.display !== "image") test(normalize(choice.text).includes(normalize(answer.text)), `choice ${i} preserves authored answer text`)
      if (answer?.imageUrl && ["image", "both"].includes(answer.display)) {
        test(state.images.some(image => image.src.endsWith(answer.imageUrl) && image.width > 0), `choice ${i} preserves decoded authored image`)
      }
    }
    for (const run of state.textRuns) {
      if (!run.text) continue
      test(inside(run.rect, state.stageRect), "authored text stays inside stage: " + run.text.slice(0, 65))
      if (run.container) test(inside(run.rect, run.container, 3), "authored text fits its panel/card: " + run.text.slice(0, 65))
      if (run.ink && run.container) test(inside(run.ink, run.container, 3), "authored text glyphs fit their panel/card: " + run.text.slice(0, 65))
    }
    if (state.choices.length) {
      test(state.numbers.length === count && state.numbers.every((number, i) => Number(number.text) === i + 1), "answer numbering remains in authored order")
    }
    for (const badge of state.badges) {
      test(inside(badge.rect, state.stageRect), "visible result badge stays inside stage")
      test(!overlaps(badge.rect, state.question.rect), "result badge does not overlap question")
      test(state.numbers.every(number => !overlaps(badge.rect, number.rect)), "result badge does not overlap answer number")
      test(state.images.filter(image => image.choice !== undefined).every(image => !overlaps(badge.rect, image.rect)), "result badge does not overlap answer image")
    }
  }
  return issues
}
try {
  for (const viewport of viewports) {
    for (const game of server.publicSources) {
      if (requested && !selection.some(item => item.game === game.id && item.viewport === viewport.name)) continue
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } })
      page.setDefaultTimeout(90_000)
      page.on("pageerror", error => report.pageErrors.push({ game: game.id, viewport: viewport.name, error: String(error) }))
      await page.route("**/*", route => {
        const req = route.request()
        if (!["GET", "HEAD"].includes(req.method()) || new URL(req.url()).origin !== server.origin) {
          report.blockedRequests.push({ game: game.id, viewport: viewport.name, method: req.method(), url: req.url() }); return route.abort()
        }
        return route.continue()
      })
      const entry = { game: game.id, viewport: viewport.name, sourceRevision: game.immutableRevision, chapters: null, phases: {}, passed: 0, failed: 0 }
      report.games.push(entry)
      try {
        const started = Date.now()
        await page.goto(server.origin + "/?game=" + game.id, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await page.waitForFunction(() => document.getElementById("status")?.dataset.ready === "true" || document.getElementById("status")?.dataset.failed === "true", null, { timeout: 120_000 })
        assert.equal(await page.locator("#status").getAttribute("data-failed"), null, await page.locator("#status").innerText())
        const inventory = await page.evaluate(() => ({ chapters: window.fullPreviewQA.session.chapters, source: window.fullPreviewQA.session.source, plan: window.fullPreviewQA.session.plan, coverage: window.fullPreviewQA.session.coverage }))
        assert.equal(inventory.source.immutableRevision, game.immutableRevision)
        assert.equal(inventory.coverage, "full-show")
        assert.equal(inventory.plan.resolution.kind, "exact")
        entry.chapters = inventory.chapters.length; entry.bootstrapMs = Date.now() - started
        entry.renderer = inventory.plan.resolution
        const representative = new Set([inventory.chapters.findIndex(chapter => chapter.phase === "question"), inventory.chapters.findIndex(chapter => chapter.phase === "results")])
        for (let index = 0; index < inventory.chapters.length; index += 1) {
          const chapter = inventory.chapters[index], key = `${game.id}/${viewport.name}/${index}`
          if (requested && !requested.has(key)) continue
          const record = { key, game: game.id, viewport: viewport.name, index, chapterId: chapter.id, phase: chapter.phase, authoredKey: chapter.authoredKey, startedAt: new Date().toISOString() }
          const phaseStart = Date.now()
          try {
            await seek(page, index)
            const state = await page.evaluate(() => window.fullPreviewQA.inspect())
            const issues = verify(state, index, chapter)
            if (issues.length) { record.issues = issues; record.state = state; throw new Error(issues.join("; ")) }
            Object.assign(record, { passed: true, elapsedMs: Date.now() - phaseStart, answerCount: state.choices.length, decodedImages: state.images.length, textRuns: state.textRuns.length })
            entry.passed += 1; entry.phases[chapter.phase] = (entry.phases[chapter.phase] || 0) + 1
            report.checks.push(record)
            if (representative.has(index)) record.screenshot = await capture(page, `${game.id}-${viewport.name}-${index}-${chapter.phase}`, { game: game.id, viewport: viewport.name, index, chapterId: chapter.id, representative: true })
          } catch (error) {
            Object.assign(record, { passed: false, elapsedMs: Date.now() - phaseStart, error: String(error) })
            record.state ??= await page.evaluate(() => window.fullPreviewQA.inspect()).catch(() => null)
            if (report.failures.length < 48) record.screenshot = await capture(page, `${game.id}-${viewport.name}-${index}-failure`, { game: game.id, viewport: viewport.name, index, chapterId: chapter.id, failure: true }).catch(() => null)
            entry.failed += 1; report.failures.push(record)
          }
          await appendFile(path.join(here, label + ".jsonl"), JSON.stringify(record) + "\n")
          if ((index + 1) % 20 === 0 || !record.passed) console.log(JSON.stringify({ game: game.id, viewport: viewport.name, index, passed: entry.passed, failed: entry.failed, issue: record.issues?.[0] || record.error }))
          if (entry.failed >= 8) {
            for (let rest = index + 1; rest < inventory.chapters.length; rest += 1) {
              if (!requested || requested.has(`${game.id}/${viewport.name}/${rest}`)) report.unvisited.push({ game: game.id, viewport: viewport.name, index: rest, reason: "bounded stop after eight distinct frame failures in this game/viewport" })
            }
            break
          }
        }
        await page.evaluate(() => window.fullPreviewQA.dispose())
        const disposed = await page.evaluate(() => window.fullPreviewQA.lifecycle())
        assert.equal(disposed.activeMedia, 0); assert.equal(disposed.rootChildren, 0)
        entry.disposal = disposed
      } catch (error) { entry.error = String(error); report.unvisited.push({ game: game.id, viewport: viewport.name, reason: String(error) }) }
      finally { await page.close(); await persist() }
      console.log(JSON.stringify({ completedGame: entry }))
    }
  }
  const inventoryComplete = requested || (report.games.length === server.publicSources.length * viewports.length && report.games.every(game => Number.isInteger(game.chapters) && game.chapters > 0))
  const expected = requested ? requested.size : report.games.reduce((total, game) => total + (game.chapters || 0), 0)
  report.inventoryComplete = Boolean(inventoryComplete)
  report.expectedFrames = expected
  report.passedFrames = report.checks.length
  report.hiddenPhaseFrames = report.checks.filter(item => ["question", "answerCards"].includes(item.phase)).length
  report.complete = Boolean(inventoryComplete) && report.checks.length === expected && report.failures.length === 0 && report.unvisited.length === 0 && report.pageErrors.length === 0 && report.blockedRequests.length === 0
} catch (error) { report.error = String(error) }
finally { await browser.close(); report.finishedAt = new Date().toISOString(); await persist() }
console.log(JSON.stringify({ engine, attempt, complete: report.complete, passed: report.passedFrames, failed: report.failures.length, unvisited: report.unvisited.length, pageErrors: report.pageErrors.length, blocked: report.blockedRequests.length }))
if (!report.complete) process.exitCode = 1
