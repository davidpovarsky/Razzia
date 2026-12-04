import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const manifestPath = process.env.QA_SERVER_MANIFEST || path.join(here, "candidate-server.json")
const candidate = JSON.parse(await fs.readFile(manifestPath, "utf8"))
const game = process.env.QA_GAME
const engineName = process.env.QA_BROWSER
const attempt = process.env.QA_ATTEMPT
assert(game && candidate.publicSources.some(value => value.id === game), "known public game required")
assert(["chromium", "webkit"].includes(engineName), "explicit browser required")
assert(attempt && /^[a-zA-Z0-9_-]+$/.test(attempt), "unique attempt required")
assert.equal(candidate.revision, process.env.QA_EXPECT_REVISION, "frozen revision")
const engine = engineName === "chromium" ? chromium : webkit
const dir = path.join(here, "natural-" + attempt + "-" + engineName + "-" + game)
await fs.mkdir(dir)
const result = {
  startedAt: new Date().toISOString(), game, browser: engineName,
  revision: candidate.revision, renderer: candidate.renderer,
  scope: "Complete original public-provider playback, authored durations, actual browser audio, no seek or clock mutation",
  viewport: { width: 1280, height: 820 }, errors: [], networkErrors: [], networkCancellations: [], assertions: [], completed: false,
}
const save = () => fs.writeFile(path.join(dir, "result.json"), JSON.stringify(result, null, 2))
const check = (name, passed, detail = undefined) => {
  result.assertions.push({ name, passed: Boolean(passed), detail })
}
let browser, context, page
try {
  browser = await engine.launch({ headless: true })
  context = await browser.newContext({
    viewport: result.viewport, locale: "en-US", reducedMotion: "no-preference",
    ...(game === "family-mixup" || game === "great-guessoff" ? {
      recordVideo: { dir, size: { width: 960, height: 540 } },
    } : {}),
  })
  page = await context.newPage()
  page.on("pageerror", error => result.errors.push(String(error)))
  page.on("response", response => {
    if (response.status() >= 400) result.networkErrors.push({ url: response.url(), status: response.status() })
  })
  page.on("requestfailed", request => {
    const value = { url: request.url(), error: request.failure()?.errorText }
    if (/ERR_ABORTED|cancelled|canceled/i.test(String(value.error))) result.networkCancellations.push(value)
    else result.networkErrors.push(value)
  })
  await page.goto(candidate.origin + "/?game=" + encodeURIComponent(game), { waitUntil: "domcontentloaded" })
  await page.waitForFunction(() => document.querySelector("#status")?.dataset.ready === "true", null, { timeout: 45000 })
  result.inventory = await page.evaluate(() => {
    const q = window.fullPreviewQA
    return {
      chapters: q.session.chapters,
      coverage: q.session.coverage,
      sampleData: q.session.sampleData,
      initial: q.session.snapshot(),
      cards: q.draft.show.cards.map(card => ({ key: card.key, kind: card.kind, theme: card.theme })),
      source: q.session.source,
    }
  })
  assert.equal(result.inventory.coverage, "full-show")
  // Readiness-owned answer/result chapters deliberately project a manual duration.
  // Their original runtime still advances them; this budget only bounds the QA process.
  result.knownDurationMs = result.inventory.chapters.reduce((sum, chapter) =>
    sum + (chapter.duration.kind === "known" ? chapter.duration.milliseconds : 0), 0)
  result.readinessOwnedChapters = result.inventory.chapters.filter(chapter => chapter.duration.kind !== "known").length
  result.maximumRuntimeMs = Math.min(7200000, Math.max(180000,
    result.knownDurationMs * 2 + result.readinessOwnedChapters * 15000 + 120000))
  result.silentBeforeGesture = await page.evaluate(() => ({
    plays: window.fullPreviewQA.plays.length,
    active: window.fullPreviewQA.refs.filter(media => !media.paused && !media.ended && !media.muted && media.volume > 0).length,
  }))
  check("quiet preview remains inaudible before a gesture", result.silentBeforeGesture.active === 0, result.silentBeforeGesture)
  await page.evaluate(() => {
    const q = window.fullPreviewQA
    const byId = new Map(q.session.chapters.map((chapter, index) => [chapter.id, { ...chapter, index }]))
    const cards = new Map(q.draft.show.cards.map(card => [card.key, card]))
    const trace = {
      startedAt: performance.now(), transitions: [], renderedChapters: [], resultTimings: {},
      violations: [], audioProgress: {}, phaseMedia: {}, done: false, cancelled: false,
      progress: null, unsubscribe: null, raf: null, lastSample: -1000,
    }
    const seenRendered = new Set()
    const violated = new Set()
    const addViolation = (kind, chapterId, detail) => {
      const key = kind + ":" + chapterId
      if (!violated.has(key)) { violated.add(key); trace.violations.push({ kind, chapterId, detail }) }
    }
    const visible = element => {
      if (!element) return false
      const style = getComputedStyle(element), box = element.getBoundingClientRect()
      return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0 && box.width > 0 && box.height > 0
    }
    const onSnapshot = () => {
      const snapshot = q.session.snapshot()
      const chapter = byId.get(snapshot.chapterId)
      const at = performance.now()
      if (chapter && trace.transitions.at(-1)?.id !== chapter.id) {
        trace.transitions.push({ id: chapter.id, index: chapter.index, phase: chapter.phase, at, elapsedMs: snapshot.clock.elapsedMs, deadlineMs: snapshot.clock.deadlineMs })
      }
      if (chapter && trace.transitions.at(-1)?.id === chapter.id && snapshot.clock.deadlineMs !== null) {
        trace.transitions.at(-1).deadlineMs = snapshot.clock.deadlineMs
      }
      trace.progress = { chapterId: snapshot.chapterId, index: chapter?.index, phase: chapter?.phase,
        elapsedMs: snapshot.clock.elapsedMs, paused: snapshot.clock.paused, ended: snapshot.ended, at }
      if (snapshot.ended) { trace.done = true; trace.endedAt = at }
    }
    trace.unsubscribe = q.session.subscribe(onSnapshot)
    onSnapshot()
    const sample = () => {
      if (trace.cancelled) return
      onSnapshot()
      const snap = q.session.snapshot(), chapter = byId.get(snap.chapterId)
      const root = document.querySelector("#stage")?.shadowRoot
      const native = root?.querySelector("[data-native-application-preview]")
      if (chapter && root && native?.dataset.previewReady === "true" && native.dataset.previewPhase === chapter.phase) {
        if (!seenRendered.has(chapter.id)) {
          seenRendered.add(chapter.id)
          trace.renderedChapters.push({ id: chapter.id, at: performance.now(), elapsedMs: snap.clock.elapsedMs })
        }
        if (chapter.phase === "results") {
          const card = cards.get(chapter.authoredKey)
          const marks = [...root.querySelectorAll(".is-correct,.is-incorrect,[data-correct='true'],[data-correct='false']")].filter(visible)
          const timing = trace.resultTimings[chapter.id] ||= { kind: card?.kind, samples: 0, firstVerdictMs: null, lastElapsedMs: 0 }
          timing.samples += 1
          timing.lastElapsedMs = snap.clock.elapsedMs
          if (marks.length) {
            if (timing.firstVerdictMs === null) timing.firstVerdictMs = snap.clock.elapsedMs
            if (card?.kind === "survey") addViolation("survey-correctness", chapter.id, { elapsedMs: snap.clock.elapsedMs })
            if (snap.clock.elapsedMs < 2995) addViolation("early-verdict", chapter.id, { elapsedMs: snap.clock.elapsedMs })
          }
        }
      }
      if (performance.now() - trace.lastSample >= 500) {
        trace.lastSample = performance.now()
        for (const media of q.refs) {
          const url = media.currentSrc || media.src
          if (!url) continue
          const value = trace.audioProgress[url] ||= {
            maxTime: 0, advancingSamples: 0, audibleSamples: 0, maxReadyState: 0, errors: [],
          }
          if (media.currentTime > value.maxTime + 0.05) value.advancingSamples += 1
          value.maxTime = Math.max(value.maxTime, media.currentTime)
          value.maxReadyState = Math.max(value.maxReadyState, media.readyState)
          if (!media.paused && !media.ended && !media.muted && media.volume > 0) value.audibleSamples += 1
          if (media.error && !value.errors.includes(media.error.code)) value.errors.push(media.error.code)
        }
        if (chapter) {
          const phase = trace.phaseMedia[chapter.phase] ||= { samples: 0, activeSamples: 0, decodedVisibleImages: 0, brokenImages: [] }
          phase.samples += 1
          if (q.refs.some(media => !media.paused && !media.ended && !media.muted && media.volume > 0)) phase.activeSamples += 1
          for (const image of [...(root?.querySelectorAll("img") || [])].filter(visible)) {
            if (image.complete && image.naturalWidth > 0) phase.decodedVisibleImages += 1
            if (image.complete && image.naturalWidth === 0 && !phase.brokenImages.includes(image.currentSrc || image.src))
              phase.brokenImages.push(image.currentSrc || image.src)
          }
        }
      }
      if (!trace.done) trace.raf = requestAnimationFrame(sample)
    }
    window.fullNaturalTrace = trace
    trace.raf = requestAnimationFrame(sample)
  })
  await page.screenshot({ path: path.join(dir, "before-play.png") })
  // These are real trusted UI actions. No synthetic input, clock change, or direct seek.
  await page.locator("#sound").click()
  await page.locator("#play").click()
  const start = Date.now()
  const deadline = start + result.maximumRuntimeMs
  let done = false
  while (Date.now() < deadline) {
    await page.waitForTimeout(5000)
    const progress = await page.evaluate(() => ({
      progress: window.fullNaturalTrace.progress,
      transitions: window.fullNaturalTrace.transitions.length,
      violations: window.fullNaturalTrace.violations,
      done: window.fullNaturalTrace.done,
      errors: window.fullPreviewQA.errors,
    }))
    result.progress = progress
    await save()
    if (progress.done) { done = true; break }
    if (progress.errors.length) break
  }
  result.observedWallMs = Date.now() - start
  result.trace = await page.evaluate(() => {
    const q = window.fullPreviewQA, trace = window.fullNaturalTrace
    trace.cancelled = true
    trace.unsubscribe?.()
    cancelAnimationFrame(trace.raf)
    const { unsubscribe, raf, ...plain } = trace
    return { ...plain, plays: q.plays, cues: q.cues, errors: q.errors, finalSnapshot: q.session.snapshot() }
  })
  await page.screenshot({ path: path.join(dir, "after-play.png") })
  const expectedIds = result.inventory.chapters.map(chapter => chapter.id)
  const actualIds = result.trace.transitions.map(chapter => chapter.id)
  check("reached natural end", done && result.trace.finalSnapshot.ended, result.trace.progress)
  check("visited every authored chapter in order", JSON.stringify(expectedIds) === JSON.stringify(actualIds), {
    expected: expectedIds.length, actual: actualIds.length,
    missing: expectedIds.filter(id => !actualIds.includes(id)),
  })
  const rendered = new Set(result.trace.renderedChapters.map(chapter => chapter.id))
  check("rendered every chapter", expectedIds.every(id => rendered.has(id)), expectedIds.filter(id => !rendered.has(id)))
  check("no early verdict or survey correctness", result.trace.violations.length === 0, result.trace.violations)
  const resultDuration = result.trace.transitions.flatMap((chapter, i, values) => {
    if (chapter.phase !== "results") return []
    const duration = (values[i + 1]?.at ?? result.trace.endedAt) - chapter.at + chapter.elapsedMs
    const declared = result.inventory.chapters[chapter.index].duration
    const expected = chapter.deadlineMs ?? (declared.kind === "known" ? declared.milliseconds : 5000)
    return [{ id: chapter.id, durationMs: duration, expectedMs: expected, runtimeDeadlineMs: chapter.deadlineMs, passed: duration >= expected - 150 }]
  })
  check("results receive their complete authored interval", resultDuration.every(value => value.passed), resultDuration)
  const audio = Object.entries(result.trace.audioProgress)
  check("actual audio decoded and advanced audibly", audio.some(([, value]) => value.maxReadyState >= 2 && value.advancingSamples >= 2 && value.audibleSamples >= 2), audio.map(([url, value]) => ({ url, ...value })))
  check("no media decode errors", audio.every(([, value]) => value.errors.length === 0))
  check("no JavaScript or provider errors", result.errors.length === 0 && result.trace.errors.length === 0, { page: result.errors, provider: result.trace.errors })
  check("no failed asset requests", result.networkErrors.length === 0, result.networkErrors)
  check("no broken visible authored images", Object.values(result.trace.phaseMedia).every(value => value.brokenImages.length === 0))
  await page.locator("#close").click()
  await page.waitForTimeout(1000)
  result.afterClose = await page.evaluate(() => window.fullPreviewQA.lifecycle())
  check("close disposes renderer and audio", result.afterClose.disposals === result.afterClose.openings && result.afterClose.activeMedia === 0, result.afterClose)
  result.completed = true
} catch (error) {
  result.errors.push(String(error.stack || error))
  await page?.screenshot({ path: path.join(dir, "failure.png") }).catch(() => {})
} finally {
  result.finishedAt = new Date().toISOString()
  result.passed = result.completed && result.errors.length === 0 && result.assertions.every(value => value.passed)
  await context?.close()
  await browser?.close()
  await save()
}
console.log(JSON.stringify({ game, browser: engineName, passed: result.passed, assertions: result.assertions.length, knownDurationMs: result.knownDurationMs, observedWallMs: result.observedWallMs, result: path.join(dir, "result.json") }))
process.exitCode = result.passed ? 0 : 1
