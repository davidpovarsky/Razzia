import assert from "node:assert/strict"
import path from "node:path"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir, stat } from "node:fs/promises"
import { createServer } from "node:http"

const [bindingPath, output, variant] = process.argv.slice(2)
assert(path.isAbsolute(bindingPath) && path.isAbsolute(output))
assert(["before", "candidate"].includes(variant))
const binding = JSON.parse(await readFile(bindingPath, "utf8"))
const sourceRoot = binding.sourceRoot
const fixtureInput = path.join(
  sourceRoot,
  "extensions/qa/native-phone-layout-20261210/fixture.tsx",
)
const require = createRequire(binding.dependencyRequireFrom)
const { build } = require("esbuild")
const { chromium, webkit } = require("@playwright/test")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const save = (name, value) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
  })
await mkdir(output, { recursive: false })
const report = {
  schemaVersion: 1,
  status: "INCOMPLETE",
  variant,
  startedAt: new Date().toISOString(),
  productCommit: binding.productCommit,
  sourceHead: binding.sourceHead,
  beforeCommit: variant === "before" ? binding.base : null,
  bindingSha256: hash(await readFile(bindingPath)),
  scope:
    "Actual GameViewer, host Button/provider, authored conversion, native adapter/director/Stage and privacy portal components. Synthetic in-memory copy only. Host CSS is an unchanged stylesheet dependency; this is not a newly built application, backend/API, live room, consent collector, physical device, deployment or independent visual acceptance.",
  screenshots: [],
  videos: [],
  cases: [],
  errors: [],
  requestsFailed: [],
  assetRequests: [],
  offlineConfigurationRequests: [],
  browserVersions: [],
  sourceInputs: [],
  independentVisualAcceptance: false,
  physicalDeviceTest: false,
}
let browser, server, activePage, activeCase
const frame = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
async function shot(page, label) {
  const file = label + ".png"
  const bytes = await page.screenshot({
    path: path.join(output, file),
    fullPage: false,
    timeout: 5000,
  })
  report.screenshots.push({
    file,
    bytes: bytes.length,
    sha256: hash(bytes),
    case: activeCase,
  })
}
async function ready(page, phase) {
  await page.waitForFunction(
    (expected) => {
      const sample = window.nativePhoneQA?.sample()
      if (!sample || sample.mode !== expected || sample.errors.length)
        return false
      const node = document.querySelector(".tzv4-stage")
      if (!node) return false
      if (expected === "results") {
        const targets = [...node.querySelectorAll("[data-target-percentage]")]
        return (
          targets.length === sample.route.expectedPercentages.length &&
          targets.every((item) => {
            const text = Number(
              (item.textContent ?? "").replace(/[^0-9.-]/g, ""),
            )
            return text === Number(item.getAttribute("data-target-percentage"))
          })
        )
      }
      return (
        node.querySelectorAll("[data-v4-choice]").length ===
        sample.route.expectedAnswers.length
      )
    },
    phase,
    { timeout: 10000 },
  )
  await page.evaluate(async () => {
    // FontFaceSet.ready does not request an unused locale subset. Load only the
    // actual rendered text/font, preserving the glyph/geometry oracles below.
    await Promise.all(
      [
        ...document.querySelectorAll(
          ".native-question-text, .answer-text-fit, .photo-option-label",
        ),
      ].map((node) => {
        const style = getComputedStyle(node)
        return document.fonts.load(
          `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
          node.textContent ?? "",
        )
      }),
    )
    await document.fonts.ready
    await Promise.all(
      [...document.images].map((image) =>
        image.decode().catch(() => undefined),
      ),
    )
    const node = document.querySelector(".tzv4-stage")
    const finite = node.getAnimations({ subtree: true }).filter((animation) => {
      const end = animation.effect?.getComputedTiming().endTime
      return (
        animation.playState === "running" && Number.isFinite(end) && end < 3000
      )
    })
    await Promise.allSettled(finite.map((animation) => animation.finished))
  })
  await frame(page)
}
async function observe(page) {
  return page.evaluate(() => {
    const rect = (node) => {
      if (!node) return null
      const b = node.getBoundingClientRect(),
        s = getComputedStyle(node)
      return {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        right: b.right,
        bottom: b.bottom,
        visible:
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          Number(s.opacity) > 0,
        display: s.display,
        color: s.color,
        fontFamily: s.fontFamily,
        fontWeight: s.fontWeight,
        fontSize: parseFloat(s.fontSize),
        lineHeight: s.lineHeight,
        textAlign: s.textAlign,
        textShadow: s.textShadow,
        overflowX: s.overflowX,
        overflowY: s.overflowY,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
        scrollTop: node.scrollTop,
        tabIndex: node.tabIndex,
        text: node.textContent ?? "",
        dir: s.direction,
      }
    }
    const glyphs = (node) => {
      if (!node) return null
      const range = document.createRange()
      range.selectNodeContents(node)
      const boxes = [...range.getClientRects()].filter(
        (b) => b.width > 0 && b.height > 0,
      )
      return boxes.length
        ? {
            x: Math.min(...boxes.map((b) => b.x)),
            y: Math.min(...boxes.map((b) => b.y)),
            right: Math.max(...boxes.map((b) => b.right)),
            bottom: Math.max(...boxes.map((b) => b.bottom)),
            lines: boxes.length,
          }
        : null
    }
    const stage = document.querySelector(".tzv4-stage")
    const viewport = document.querySelector(".tzv4-viewport")
    const q = stage?.querySelector(
      ".native-question-text, .q-text, [data-testid='tadazz-question-panel']",
    )
    const question = stage?.querySelector(
      "[data-testid='tadazz-question-panel'], .q-frame",
    )
    const answers = stage?.querySelector("[data-v4='answer-cards']")
    const scale = stage?.clientWidth
      ? stage.getBoundingClientRect().width / stage.clientWidth
      : 0
    const cards = [...(stage?.querySelectorAll("[data-v4-choice]") ?? [])].map(
      (card) => {
        const text = card.querySelector(
          ".native-answer-text, .answer-text-fit, .photo-option-label",
        )
        const label = text?.querySelector("span") ?? text
        const percentage = card.querySelector("[data-target-percentage]")
        const badge = card.querySelector(".answer-result-badge")
        const image = card.querySelector(
          "img.answer-image, img.photo-answer-image",
        )
        return {
          index: Number(card.getAttribute("data-index")),
          box: rect(card),
          hostControl: card.getAttribute("data-control-source"),
          wrapperDisplay:
            card.firstElementChild &&
            getComputedStyle(card.firstElementChild).display,
          disabled: card.disabled,
          pressed: card.getAttribute("aria-pressed"),
          caption: rect(label),
          captionGlyphs: glyphs(label),
          panel: rect(card.querySelector(".answer-card")),
          indexBox: rect(
            card.querySelector(".answer-index, .photo-choice-label"),
          ),
          percentage: rect(percentage),
          percentageGlyphs: glyphs(percentage),
          target: percentage
            ? Number(percentage.getAttribute("data-target-percentage"))
            : null,
          badge: rect(badge),
          badgeHidden: badge?.getAttribute("aria-hidden"),
          correct: card.classList.contains("is-correct"),
          favourite: card.classList.contains("is-favourite"),
          image: image
            ? {
                ...rect(image),
                url: image.getAttribute("src"),
                complete: image.complete,
                width: image.naturalWidth,
                height: image.naturalHeight,
                objectFit: getComputedStyle(image).objectFit,
              }
            : null,
        }
      },
    )
    const sample = window.nativePhoneQA.sample()
    const fontChecks = [
      q,
      ...[...(stage?.querySelectorAll(".native-answer-text") ?? [])],
    ]
      .filter(Boolean)
      .map((node) => {
        const style = getComputedStyle(node),
          text = node.textContent ?? ""
        return {
          text,
          family: style.fontFamily,
          weight: style.fontWeight,
          font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
          readyForActualText: document.fonts.check(
            `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
            text,
          ),
        }
      })
    return {
      viewport: rect(viewport),
      stage: rect(stage),
      scale,
      stageClient: stage
        ? { width: stage.clientWidth, height: stage.clientHeight }
        : null,
      responsive: viewport?.getAttribute("data-native-responsive"),
      layout: stage?.getAttribute("data-native-layout"),
      originalFamily: stage?.getAttribute("data-original-family"),
      themeSlot: stage?.getAttribute("data-theme-slot"),
      themePalette: stage?.getAttribute("data-theme-palette"),
      dialog: rect(document.querySelector(".game-viewer-dialog")),
      dialogModal: document
        .querySelector(".game-viewer-dialog")
        ?.matches(":modal"),
      viewerStage: rect(document.querySelector(".game-viewer-stage")),
      header: rect(document.querySelector(".game-viewer-header")),
      controls: rect(document.querySelector(".game-viewer-controls")),
      details: rect(document.querySelector(".game-viewer-details")),
      q: rect(q),
      qGlyphs: glyphs(q),
      question: rect(question),
      note: rect(stage?.querySelector(".q-note")),
      answers: rect(answers),
      cards,
      timer: rect(stage?.querySelector(".countdown-floater")),
      timerText:
        stage?.querySelector(".countdown-value")?.textContent?.trim() ?? null,
      backdrop: rect(stage?.querySelector("[data-testid='tadazz-backdrop']")),
      backdropImage: stage?.querySelector("[data-testid='tadazz-backdrop']")
        ? getComputedStyle(
            stage.querySelector("[data-testid='tadazz-backdrop']"),
          ).backgroundImage
        : null,
      bodyWidth: document.documentElement.scrollWidth,
      windowWidth: innerWidth,
      windowHeight: innerHeight,
      fontChecks,
      fontFaces: [...document.fonts].map((face) => ({
        family: face.family,
        weight: face.weight,
        status: face.status,
        unicodeRange: face.unicodeRange,
      })),
      sample,
    }
  })
}
const near = (a, b, tolerance = 2) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance
const insideX = (a, b, pad = 2) =>
  a && b && a.x >= b.x - pad && a.right <= b.right + pad
const inside = (a, b, pad = 2) =>
  insideX(a, b, pad) && a.y >= b.y - pad && a.bottom <= b.bottom + pad
const overlap = (a, b, tolerance = 1) =>
  a &&
  b &&
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > tolerance &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > tolerance
function checksFor(state, config, phase, expectedPortrait) {
  const checks = []
  const check = (name, pass, actual) =>
    checks.push({ name, pass: Boolean(pass), actual })
  const route = state.sample.route
  const authoredQuestion = route.authoredQuestion.question
  const authoredAnswers = route.authoredQuestion.answers.map(
    (answer) => answer.text,
  )
  check(
    "actual factory remains unchanged",
    route.originalFactoryUnchanged === true,
    route.originalQuestionCount,
  )
  check(
    "real authored-to-native conversion preserves original copy",
    route.nativeQuestion.question === authoredQuestion &&
      JSON.stringify(route.nativeQuestion.answers) ===
        JSON.stringify(authoredAnswers),
    route.nativeQuestion,
  )
  check(
    "real native stage conversion preserves original copy",
    route.expectedQuestion === authoredQuestion &&
      JSON.stringify(route.expectedAnswers) === JSON.stringify(authoredAnswers),
    { question: route.expectedQuestion, answers: route.expectedAnswers },
  )
  check(
    "real native authoring roundtrip preserves original copy",
    route.roundtripQuestion.question === authoredQuestion &&
      JSON.stringify(
        route.roundtripQuestion.answers.map((answer) => answer.text),
      ) === JSON.stringify(authoredAnswers),
    route.roundtripQuestion,
  )
  check(
    "exact native theme/version",
    route.resolvedThemeId === (config.theme ?? config.game ?? "perfect-pair") &&
      route.resolvedThemeVersion === "1.1.0",
    [route.resolvedThemeId, route.resolvedThemeVersion],
  )
  check(
    "actual theme slot follows native phase",
    state.themeSlot === route.visualSlot,
    [state.themeSlot, route.visualSlot],
  )
  check(
    "original controller has no exception",
    state.sample.errors.length === 0,
    state.sample.errors,
  )
  check(
    "native question identity is retained",
    Boolean(state.sample.questionKey) && state.sample.stageNodeRetained,
    state.sample.questionKey,
  )
  check(
    "real host answer controls mounted",
    state.cards.length === authoredAnswers.length &&
      state.cards.every((card) => card.hostControl === "razzia"),
    state.cards.map((card) => card.hostControl),
  )
  check(
    "real host contents wrapper participates correctly",
    state.cards.every((card) => card.wrapperDisplay === "contents"),
    state.cards.map((card) => card.wrapperDisplay),
  )
  check(
    "native direction matches requested locale",
    state.stage?.dir === (config.locale === "he" ? "rtl" : "ltr"),
    state.stage?.dir,
  )
  check(
    "viewer does not widen the document",
    state.bodyWidth <= state.windowWidth + 2,
    [state.bodyWidth, state.windowWidth],
  )
  check("native phase reached", state.sample.mode === phase, state.sample.mode)
  if (config.theme === "school-files") {
    check(
      "School keeps its actual original renderer",
      state.originalFamily === "school-files",
      state.originalFamily,
    )
    check(
      "School does not opt into the new portrait family",
      state.layout !== "portrait" && state.responsive !== "portrait",
      [state.layout, state.responsive],
    )
    return checks
  }
  check(
    "authored question stays intact",
    state.q?.text === authoredQuestion,
    state.q?.text,
  )
  if (config.content === "image-only")
    check(
      "authored image-only mode remains without invented captions",
      state.cards.every((card) => card.caption === null),
      state.cards.map((card) => card.caption),
    )
  else
    check(
      "authored captions stay intact",
      JSON.stringify(state.cards.map((card) => card.caption?.text)) ===
        JSON.stringify(authoredAnswers),
      state.cards.map((card) => card.caption?.text),
    )
  check(
    "expected native portrait eligibility",
    (state.layout === "portrait") === expectedPortrait,
    { layout: state.layout, expectedPortrait },
  )
  if (expectedPortrait) {
    check(
      "local canonical width is 960",
      state.stageClient?.width === 960,
      state.stageClient,
    )
    check(
      "stage fills local viewport without double transform",
      near(state.stage.width, state.viewport.width) &&
        near(state.stage.height, state.viewport.height),
      [state.stage, state.viewport],
    )
    check(
      "question and answers reserve separate areas",
      state.question &&
        state.answers &&
        !overlap(state.question, state.answers),
      [state.question, state.answers],
    )
    check(
      "question and answers fit stage horizontally",
      insideX(state.question, state.stage) &&
        insideX(state.answers, state.stage),
      [state.question, state.answers, state.stage],
    )
    check(
      "answer scroll region is keyboard reachable",
      state.answers?.tabIndex === 0 && state.answers.overflowY === "auto",
      state.answers,
    )
    check(
      "question uses the actual outer scroll owner",
      state.question?.tabIndex === 0 && state.question.overflowY === "auto",
      state.question,
    )
    check(
      "question glyphs fit their flow element",
      inside(state.qGlyphs, state.q, 3),
      [state.qGlyphs, state.q],
    )
    if (config.content !== "image-only")
      check(
        "answer glyphs fit their own captions",
        state.cards.every((card) =>
          inside(card.captionGlyphs, card.caption, 3),
        ),
        state.cards.map((card) => [card.captionGlyphs, card.caption]),
      )
    check(
      "answer numbers are separate from caption text",
      state.cards.every((card) => !overlap(card.indexBox, card.captionGlyphs)),
      state.cards.map((card) => [card.indexBox, card.captionGlyphs]),
    )
    const outerScale = config.scale ?? 1
    if (config.content !== "image-only")
      check(
        "body copy is at least 16 physical pixels at the local scale",
        state.cards.every(
          (card) => card.caption.fontSize * state.scale >= 15.5 * outerScale,
        ),
        state.cards.map((card) => card.caption.fontSize * state.scale),
      )
    if (config.authored !== "typography")
      check(
        "question uses readable native size",
        state.q.fontSize * state.scale >= 21.5 * outerScale,
        state.q.fontSize * state.scale,
      )
    if (!config.scale)
      check(
        "viewer footer stays inside the viewport",
        state.controls.bottom <= state.windowHeight + 2,
        [state.controls.bottom, state.windowHeight],
      )
    check(
      "native question has no added glow",
      state.q.textShadow === "none",
      state.q.textShadow,
    )
    if (
      config.content === "text" &&
      [3, 5].includes(route.expectedAnswers.length)
    )
      check(
        "all odd-count text answers retain full column width",
        state.cards.every((card) =>
          near(card.box.width, state.cards[0].box.width, 1),
        ),
        state.cards.map((card) => card.box.width),
      )
    check(
      "option number fits its own complete card bounds",
      state.cards.every((card) => inside(card.indexBox, card.box, 2)),
      state.cards.map((card) => [card.indexBox, card.box]),
    )
  } else {
    check(
      "canonical landscape canvas remains",
      state.stageClient?.width === 1920 &&
        (config.theme === "school-files" || state.stageClient.height === 1080),
      state.stageClient,
    )
  }
  if (config.authored === "typography") {
    check(
      "authored font size remains on actual visible question",
      near(state.q.fontSize, 52, 0.1),
      state.q.fontSize,
    )
    check(
      "authored title color and alignment remain",
      state.q.color === "rgb(101, 67, 33)" && state.q.textAlign === "end",
      [state.q.color, state.q.textAlign],
    )
  }
  if (config.authored === "url")
    check(
      "explicit authored background survives native roundtrip",
      route.roundtripQuestion.background?.url ===
        route.authoredQuestion.background?.url &&
        route.backdrop.url === route.authoredQuestion.background?.url,
      route.backdrop,
    )
  if (config.authored === "fill")
    check(
      "explicit authored fill survives native roundtrip",
      route.roundtripQuestion.background?.fill?.color === "#182a42" &&
        route.backdrop.fill?.color === "#182a42",
      route.backdrop,
    )
  if (config.content === "images" || config.content === "image-only") {
    check(
      "original public image bytes decode in every answer",
      state.cards.every(
        (card, index) =>
          card.image?.complete &&
          card.image.width > 0 &&
          card.image.height > 0 &&
          card.image.url === route.expectedImages[index],
      ),
      state.cards.map((card) => card.image),
    )
    if (config.content !== "image-only")
      check(
        "images and captions reserve different areas",
        state.cards.every((card) => !overlap(card.image, card.captionGlyphs)),
        state.cards.map((card) => [card.image, card.captionGlyphs]),
      )
  }
  check(
    "actual rendered text is font ready",
    state.fontChecks.every((item) => item.readyForActualText),
    state.fontChecks,
  )
  if (phase === "results") {
    check(
      "real result targets and visible values equal authoritative projection",
      state.cards.every(
        (card, index) =>
          card.target === Math.round(route.expectedPercentages[index]) &&
          card.percentage.text ===
            `${Math.round(route.expectedPercentages[index])}%`,
      ),
      state.cards.map((card) => [card.target, card.percentage?.text]),
    )
    check(
      "result buttons cannot accept another vote",
      state.cards.every((card) => card.disabled),
      state.cards.map((card) => card.disabled),
    )
    if (expectedPortrait) {
      check(
        "result numbers are readable",
        state.cards.every(
          (card) =>
            card.percentage.fontSize * state.scale >=
            17.5 * (config.scale ?? 1),
        ),
        state.cards.map((card) => card.percentage.fontSize * state.scale),
      )
      check(
        "results do not overlap answer captions",
        state.cards.every(
          (card) => !overlap(card.percentageGlyphs, card.captionGlyphs),
        ),
        state.cards.map((card) => [card.percentageGlyphs, card.captionGlyphs]),
      )
      check(
        "result and option badges do not overlap",
        state.cards.every(
          (card) =>
            card.badgeHidden === "true" || !overlap(card.badge, card.indexBox),
        ),
        state.cards.map((card) => [card.badge, card.indexBox]),
      )
      check(
        "visible result numbers remain inside the actual answer panel",
        state.cards.every(
          (card) =>
            inside(card.percentage, card.panel, 2) &&
            inside(card.percentageGlyphs, card.percentage, 2),
        ),
        state.cards.map((card) => [
          card.percentage,
          card.panel,
          card.percentageGlyphs,
        ]),
      )
      check(
        "visible result badges remain inside the actual card",
        state.cards.every(
          (card) =>
            card.badgeHidden === "true" || inside(card.badge, card.box, 2),
        ),
        state.cards.map((card) => [card.badgeHidden, card.badge, card.box]),
      )
    }
    if (config.survey) {
      check(
        "poll results never label an answer quiz-correct",
        state.cards.every((card) => !card.correct),
        state.cards.map((card) => card.correct),
      )
      check(
        "all positive tied audience favourites are retained",
        state.cards.every(
          (card, index) =>
            card.favourite ===
            (route.expectedCounts[index] ===
              Math.max(...route.expectedCounts) &&
              route.expectedCounts[index] > 0),
        ),
        state.cards.map((card) => card.favourite),
      )
    } else
      check(
        "quiz correctness matches actual native solutions",
        state.cards.every(
          (card, index) =>
            card.correct === route.expectedSolutions.includes(index),
        ),
        [state.cards.map((card) => card.correct), route.expectedSolutions],
      )
  }
  return checks
}

async function scrollEvidence(page, label) {
  const evidence = await page.evaluate(async () => {
    const one = async (selector) => {
      const node = document.querySelector(selector)
      if (!node) return null
      const initial = node.scrollTop,
        max = node.scrollHeight - node.clientHeight
      node.scrollTop = node.scrollHeight
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const end = node.scrollTop
      return {
        selector,
        initial,
        max,
        end,
        reachable: max <= 1 || end >= max - 2,
      }
    }
    return { question: await one(".q-frame"), answers: await one(".answers") }
  })
  await frame(page)
  await shot(page, label + "-scroll-end")
  return evidence
}
async function cell(
  page,
  engine,
  label,
  viewport,
  config,
  phases = ["question", "voting", "results"],
) {
  await page.setViewportSize(viewport)
  const expectedPortrait =
    variant === "candidate" &&
    viewport.width <= 700 &&
    viewport.height >= viewport.width &&
    !config.embedded &&
    config.content !== "question-photo" &&
    !["geometry", "url", "fill"].includes(config.authored) &&
    config.theme !== "school-files"
  await page.evaluate((options) => window.nativePhoneQA.load(options), config)
  for (const phase of phases) {
    activeCase = `${engine}-${label}-${phase}`
    const result = {
      id: activeCase,
      engine,
      viewport,
      config,
      phase,
      status: "INCOMPLETE",
      checks: [],
    }
    report.cases.push(result)
    try {
      if (phase !== "question")
        await page.evaluate(
          (next) => window.nativePhoneQA.transition(next),
          phase,
        )
      await ready(page, phase)
      const state = await observe(page)
      result.observation = state
      result.checks = checksFor(state, config, phase, expectedPortrait)
      // Baseline is contextual source evidence. Preserve its observations rather
      // than declaring old small text to satisfy the new portrait requirements.
      if (variant === "before") result.baselineOnly = true
      if (
        phase === "voting" &&
        !config.embedded &&
        (config.role ?? "player") === "player"
      ) {
        const first = page.locator("[data-v4-choice='0']")
        await first.click()
        await frame(page)
        const selection = await page.evaluate(() =>
          window.nativePhoneQA.sample(),
        )
        result.selection = selection.selected
        result.checks.push({
          name: "actual player answer callback and selected state",
          pass:
            selection.selected.at(-1) === 0 &&
            (await first.getAttribute("aria-pressed")) === "true",
          actual: selection.selected,
        })
      }
      await shot(page, activeCase)
      if (config.long && phase === "results" && expectedPortrait) {
        result.scroll = await scrollEvidence(page, activeCase)
        result.checks.push({
          name: "long question and answer scroll ends are reachable",
          pass: Boolean(
            result.scroll.question?.reachable &&
            result.scroll.answers?.reachable,
          ),
          actual: result.scroll,
        })
      }
      result.status = result.checks.every((item) => item.pass) ? "PASS" : "FAIL"
    } catch (error) {
      result.status = "FAIL"
      result.error = error.stack ?? String(error)
      await shot(page, activeCase + "-failure").catch(() => undefined)
    }
  }
}

async function controlCases(page, engine) {
  const viewport = { width: 390, height: 844 }
  for (const authored of ["typography", "geometry", "url", "fill"]) {
    await cell(
      page,
      engine,
      `authored-${authored}`,
      viewport,
      { game: "perfect-pair", locale: "he", authored, count: 3 },
      ["question", "results"],
    )
  }
  await cell(
    page,
    engine,
    "embedded-fixed-canvas",
    viewport,
    {
      game: "perfect-pair",
      locale: "en",
      embedded: true,
      content: "images",
      count: 4,
    },
    ["question", "results"],
  )
  await cell(
    page,
    engine,
    "local-parent-transform",
    viewport,
    {
      game: "birthday-spotlight",
      locale: "en",
      width: 376,
      scale: 0.75,
      count: 3,
    },
    ["question", "results"],
  )
  await cell(
    page,
    engine,
    "desktop",
    { width: 1920, height: 1080 },
    { game: "perfect-pair", locale: "en", content: "images", count: 5 },
    ["question", "results"],
  )
  await cell(
    page,
    engine,
    "question-photo-canonical",
    viewport,
    { game: "perfect-pair", locale: "he", content: "question-photo", count: 3 },
    ["question", "results"],
  )
  await cell(
    page,
    engine,
    "school-native-control",
    viewport,
    { game: "perfect-pair", theme: "school-files", locale: "he", count: 4 },
    ["question", "results"],
  )
  await cell(
    page,
    engine,
    "spectator-poll",
    viewport,
    {
      game: "birthday-spotlight",
      locale: "he",
      role: "spectator",
      content: "images",
      count: 2,
      survey: true,
    },
    ["question", "results"],
  )
  for (const locale of ["en", "he"])
    for (const count of [3, 5])
      await cell(
        page,
        engine,
        `odd-text-${locale}-${count}`,
        viewport,
        { game: "perfect-pair", locale, content: "text", count },
        ["question", "results"],
      )
  for (const content of ["images", "image-only"])
    await cell(
      page,
      engine,
      `rtl-${content}-100-percent`,
      { width: 320, height: 720 },
      {
        game: "birthday-spotlight",
        locale: "he",
        content,
        count: 4,
        distribution: "one-winner",
        survey: true,
      },
      ["question", "results"],
    )

  activeCase = `${engine}-viewer-modal-details-privacy`
  const entry = { id: activeCase, engine, status: "INCOMPLETE", checks: [] }
  report.cases.push(entry)
  try {
    await page.setViewportSize(viewport)
    await page.evaluate(() =>
      window.nativePhoneQA.load({
        game: "perfect-pair",
        locale: "he",
        privacy: true,
        count: 3,
      }),
    )
    await ready(page, "question")
    const initial = await page.evaluate(() => window.nativePhoneQA.sample())
    await page.getByTestId("game-viewer-expand").click()
    await frame(page)
    const modal = await observe(page)
    entry.checks.push({
      name: "expand retains same renderer and question",
      pass:
        modal.dialogModal &&
        modal.sample.stageNodeRetained &&
        modal.sample.questionKey === initial.questionKey,
      actual: modal.sample,
    })
    await page.locator(".game-viewer-details > summary").click()
    await frame(page)
    const details = await observe(page)
    entry.checks.push({
      name: "localized expanded details fit measured chrome",
      pass:
        details.controls.bottom <= viewport.height + 2 &&
        details.details.bottom <= viewport.height + 2,
      actual: [details.controls, details.details],
    })
    await page.evaluate(() =>
      window.dispatchEvent(new Event("tadazz:privacy-open")),
    )
    await page.locator(".activity-privacy-card").waitFor({ state: "visible" })
    const privacy = await page.evaluate(() => {
      const card = document.querySelector(".activity-privacy-card")
      const dialog = document.querySelector(".game-viewer-dialog")
      const rect = card.getBoundingClientRect()
      return {
        nativePortal: Boolean(card.closest("[data-native-modal-portal]")),
        insideActiveDialog: dialog.contains(card),
        x: rect.x,
        right: rect.right,
        y: rect.y,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        viewport: { width: innerWidth, height: innerHeight },
        dir: getComputedStyle(card).direction,
      }
    })
    entry.privacy = privacy
    entry.checks.push({
      name: "actual privacy surface joins active native modal layer",
      pass: privacy.nativePortal && privacy.insideActiveDialog,
      actual: privacy,
    })
    entry.checks.push({
      name: "actual privacy surface remains within phone viewport",
      pass:
        privacy.x >= -2 &&
        privacy.right <= viewport.width + 2 &&
        privacy.y >= -2 &&
        privacy.bottom <= viewport.height + 2,
      actual: privacy,
    })
    const focusTarget = page.locator(".activity-privacy-card header button")
    await focusTarget.focus()
    entry.checks.push({
      name: "actual privacy controls remain focusable above modal stage",
      pass: await focusTarget.evaluate(
        (node) => document.activeElement === node,
      ),
      actual: await focusTarget.getAttribute("aria-label"),
    })
    await shot(page, activeCase)
    await focusTarget.click()
    await page.locator(".activity-privacy-card").waitFor({ state: "hidden" })
    await page.getByTestId("game-viewer-expand").click()
    await frame(page)
    const collapsed = await observe(page)
    entry.checks.push({
      name: "collapse retains same native renderer",
      pass:
        !collapsed.dialogModal &&
        collapsed.sample.stageNodeRetained &&
        collapsed.sample.questionKey === initial.questionKey,
      actual: collapsed.sample,
    })
    entry.status = entry.checks.every((check) => check.pass) ? "PASS" : "FAIL"
  } catch (error) {
    entry.status = "FAIL"
    entry.error = error.stack ?? String(error)
    await shot(page, activeCase + "-failure").catch(() => undefined)
  }
}

async function liveControllerCase(browser, origin, engine) {
  activeCase = `${engine}-native-controller-pause-resume-replay`
  const entry = { id: activeCase, engine, status: "INCOMPLETE", checks: [] }
  report.cases.push(entry)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: {
      dir: path.join(output, "video"),
      size: { width: 390, height: 844 },
    },
  })
  const page = await context.newPage()
  activePage = page
  const video = page.video()
  await attachPage(page, engine, origin)
  try {
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.nativePhoneQA))
    await page.evaluate(() =>
      window.nativePhoneQA.load({
        game: "perfect-pair",
        locale: "en",
        content: "images",
        count: 3,
        reduced: false,
      }),
    )
    await ready(page, "question")
    await page.getByTestId("native-qa-next").click()
    await page.waitForFunction(
      () => window.nativePhoneQA.sample().mode === "voting",
    )
    await page.waitForTimeout(350)
    await page.getByTestId("native-qa-playback").click()
    const before = await observe(page)
    await page.waitForTimeout(1250)
    const after = await observe(page)
    entry.pause = { before, after }
    entry.checks.push({
      name: "real pause keeps countdown stable",
      pass:
        before.sample.paused &&
        after.sample.paused &&
        before.timerText === after.timerText,
      actual: [before.timerText, after.timerText],
    })
    const pausedAnimations = before.sample.animations.filter(
      (item) => Number.isFinite(item.end) && item.state === "paused",
    )
    entry.checks.push({
      name: "actual finite controller animations are paused",
      pass: pausedAnimations.length > 0,
      actual: pausedAnimations,
    })
    await shot(page, activeCase + "-paused")
    await page.getByTestId("native-qa-playback").click()
    await page.waitForTimeout(1150)
    const resumed = await observe(page)
    entry.checks.push({
      name: "resume advances real countdown without replacing Stage",
      pass:
        !resumed.sample.paused &&
        resumed.timerText !== after.timerText &&
        resumed.sample.stageNodeRetained,
      actual: [after.timerText, resumed.timerText],
    })
    await page.getByTestId("native-qa-replay").click()
    await frame(page)
    const replayed = await observe(page)
    entry.checks.push({
      name: "restart question uses original public operation on same Stage",
      pass:
        replayed.sample.generation > resumed.sample.generation &&
        replayed.sample.stageNodeRetained &&
        replayed.sample.questionKey === resumed.sample.questionKey &&
        replayed.sample.plan.some((step) => step.op === "showQuestion"),
      actual: replayed.sample,
    })
    await ready(page, "question")
    await page.getByTestId("native-qa-next").click()
    await page.waitForFunction(
      () => window.nativePhoneQA.sample().mode === "voting",
    )
    await page.locator("[data-v4-choice='1']").click()
    await page.getByTestId("native-qa-next").click()
    await ready(page, "results")
    const results = await observe(page)
    entry.results = results
    entry.checks.push(
      ...checksFor(
        results,
        {
          game: "perfect-pair",
          locale: "en",
          content: "images",
          count: 3,
          reduced: false,
        },
        "results",
        true,
      ),
    )
    await shot(page, activeCase + "-results")
    const unmounted = await page.evaluate(() => window.nativePhoneQA.unmount())
    entry.checks.push({
      name: "native unmount closes Stage and modal portal",
      pass: unmounted.stageCount === 0 && unmounted.portalCount === 0,
      actual: unmounted,
    })
    entry.status = entry.checks.every((item) => item.pass) ? "PASS" : "FAIL"
  } catch (error) {
    entry.status = "FAIL"
    entry.error = error.stack ?? String(error)
    await shot(page, activeCase + "-failure").catch(() => undefined)
  } finally {
    await context.close()
    if (video) {
      const file = await video.path(),
        bytes = await readFile(file)
      report.videos.push({
        file: path.relative(output, file),
        bytes: bytes.length,
        sha256: hash(bytes),
        case: entry.id,
      })
    }
  }
}
function attachPage(page, engine, origin) {
  page.setDefaultTimeout(7000)
  page.setDefaultNavigationTimeout(12000)
  page.on("pageerror", (error) =>
    report.errors.push({ engine, message: error.message }),
  )
  return page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    return url.origin === origin || ["data:", "blob:"].includes(url.protocol)
      ? route.continue()
      : route.abort()
  })
}

try {
  const projections = new Map()
  if (variant === "before")
    for (const item of binding.baselineProjection) {
      const bytes = await readFile(item.path)
      assert.equal(hash(bytes), item.sha256, "exact baseline Git blob")
      projections.set(path.join(sourceRoot, item.relative), { ...item, bytes })
    }
  const bundle = await build({
    absWorkingDir: sourceRoot,
    nodePaths: [binding.dependencyNodePath],
    entryPoints: [fixtureInput],
    outfile: path.join(output, "fixture.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: false,
    metafile: true,
    alias: {
      "@razzia/extensions": path.join(sourceRoot, "extensions/src"),
      "@razzia/common": path.join(sourceRoot, "packages/common/src"),
      "@razzia/web": path.join(sourceRoot, "packages/web/src"),
      "@razzia/socket": path.join(sourceRoot, "packages/socket/src"),
    },
    plugins: [
      {
        name: "exact-source-and-inline-native-css",
        setup(builder) {
          builder.onLoad({ filter: /\.(tsx?|css)$/ }, (args) => {
            const item = projections.get(args.path)
            return item
              ? {
                  contents: item.bytes.toString("utf8"),
                  loader: path.extname(args.path).slice(1),
                  resolveDir: path.dirname(args.path),
                }
              : undefined
          })
          builder.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.slice(0, -7)),
            namespace: "inline-css",
          }))
          builder.onLoad(
            { filter: /.*/, namespace: "inline-css" },
            async (args) => ({
              contents: await readFile(args.path, "utf8"),
              loader: "text",
            }),
          )
        },
      },
    ],
    external: ["/tadazz-show/*", "/fonts/*"],
    loader: {
      ".svg": "dataurl",
      ".png": "dataurl",
      ".webp": "dataurl",
      ".woff2": "dataurl",
      ".woff": "dataurl",
      ".ttf": "dataurl",
    },
    define: { "process.env.NODE_ENV": '"production"' },
  })
  for (const key of Object.keys(bundle.metafile.inputs)) {
    const logicalPath = key.startsWith("inline-css:")
      ? key.slice(11)
      : path.resolve(sourceRoot, key)
    const filename = projections.get(logicalPath)?.path ?? logicalPath
    const bytes = await readFile(filename)
    report.sourceInputs.push({
      path: filename,
      logicalPath,
      bytes: bytes.length,
      sha256: hash(bytes),
    })
  }
  await save("BUILD_INPUTS.json", report.sourceInputs)
  await save("BUILD_METAFILE.json", bundle.metafile)
  const script = await readFile(path.join(output, "fixture.mjs"))
  const stylesheet = await readFile(path.join(output, "fixture.css"))
  const hostCss = await readFile(binding.hostStylesheet.path)
  assert.equal(hash(hostCss), binding.hostStylesheet.sha256)
  report.hostStylesheet = binding.hostStylesheet
  const publicRoot = path.join(sourceRoot, "packages/web/public")
  const types = {
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  }
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost")
      if (url.pathname === "/") {
        response.writeHead(200, { "content-type": "text/html" })
        response.end(
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/host.css"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100%;min-height:100vh"></div><script type="module" src="/fixture.mjs"></script></body></html>',
        )
      } else if (
        ["/fixture.mjs", "/fixture.css", "/host.css"].includes(url.pathname)
      ) {
        response.writeHead(200, {
          "content-type": types[path.extname(url.pathname)],
        })
        response.end(
          url.pathname === "/fixture.mjs"
            ? script
            : url.pathname === "/host.css"
              ? hostCss
              : stylesheet,
        )
      } else if (url.pathname === "/favicon.ico") {
        response.writeHead(204)
        response.end()
      } else if (url.pathname === "/api/activity/collect") {
        // Real ActivityPrivacy handles an unavailable optional collector. No API
        // response is fabricated and no collection/backend result is claimed.
        report.offlineConfigurationRequests.push({
          method: request.method,
          path: url.pathname,
          status: 404,
        })
        response.writeHead(404)
        response.end()
      } else {
        let filename = path.resolve(
          publicRoot,
          decodeURIComponent(url.pathname).slice(1),
        )
        assert(
          filename.startsWith(publicRoot + path.sep),
          "asset outside owned public root",
        )
        try {
          await stat(filename)
        } catch {
          filename = path.resolve(
            binding.publicFallbackRoot,
            decodeURIComponent(url.pathname).slice(1),
          )
          assert(
            filename.startsWith(binding.publicFallbackRoot + path.sep),
            "asset outside retained public fallback",
          )
        }
        const bytes = await readFile(filename)
        report.assetRequests.push({
          url: url.pathname,
          path: filename,
          bytes: bytes.length,
          sha256: hash(bytes),
        })
        response.writeHead(200, {
          "content-type":
            types[path.extname(filename)] ?? "application/octet-stream",
        })
        response.end(bytes)
      }
    } catch (error) {
      report.requestsFailed.push({ path: request.url, message: error.message })
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  report.port = server.address().port
  const origin = `http://127.0.0.1:${report.port}`
  const engines =
    variant === "candidate"
      ? [
          ["chromium", chromium],
          ["webkit", webkit],
        ]
      : [["chromium", chromium]]
  for (const [engine, launcher] of engines) {
    browser = await launcher.launch({ headless: true })
    report.browserVersions.push({ engine, version: browser.version() })
    const context = await browser.newContext()
    const page = await context.newPage()
    activePage = page
    await attachPage(page, engine, origin)
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.nativePhoneQA))
    if (variant === "before") {
      for (const game of ["perfect-pair", "birthday-spotlight"])
        await cell(
          page,
          engine,
          `${game}-before-390`,
          { width: 390, height: 844 },
          { game, locale: "he", content: "images", count: 4 },
          ["question", "results"],
        )
      await cell(
        page,
        engine,
        "before-desktop",
        { width: 1920, height: 1080 },
        { game: "perfect-pair", locale: "en", content: "text", count: 4 },
        ["question", "results"],
      )
    } else {
      for (const game of ["perfect-pair", "birthday-spotlight"])
        for (const locale of ["en", "he"])
          for (const width of [320, 390])
            for (const content of ["text", "images"]) {
              const count =
                width === 320
                  ? content === "text"
                    ? 2
                    : 5
                  : content === "text"
                    ? 3
                    : 4
              await cell(
                page,
                engine,
                `${game}-${locale}-${width}-${content}`,
                { width, height: width === 320 ? 720 : 844 },
                {
                  game,
                  locale,
                  content,
                  count,
                  long: width === 320,
                  survey: content === "images",
                },
              )
            }
      await controlCases(page, engine)
    }
    const unmounted = await page.evaluate(() => window.nativePhoneQA.unmount())
    report.cases.push({
      id: `${engine}-static-unmount`,
      status:
        unmounted.stageCount === 0 && unmounted.portalCount === 0
          ? "PASS"
          : "FAIL",
      actual: unmounted,
    })
    await context.close()
    if (variant === "candidate")
      await liveControllerCase(browser, origin, engine)
    await browser.close()
    browser = undefined
  }
  for (const input of report.sourceInputs)
    assert.equal(
      hash(await readFile(input.path)),
      input.sha256,
      "native source input changed during run",
    )
  report.status =
    report.cases.every((item) => item.status === "PASS") &&
    report.errors.length === 0 &&
    report.requestsFailed.length === 0
      ? "PASS"
      : "FAIL"
} catch (error) {
  report.status = "FAIL"
  report.fatal = error.stack ?? String(error)
  if (activePage && !activePage.isClosed())
    await shot(activePage, "fatal").catch(() => undefined)
} finally {
  if (browser)
    await browser.close().catch((error) => {
      report.browserCloseError = String(error)
    })
  if (server) await new Promise((resolve) => server.close(resolve))
  report.finishedAt = new Date().toISOString()
  report.passCount = report.cases.filter(
    (item) => item.status === "PASS",
  ).length
  report.failCount = report.cases.filter(
    (item) => item.status === "FAIL",
  ).length
  await save("NATIVE_REPORT.json", report)
  console.log(
    JSON.stringify({
      status: report.status,
      pass: report.passCount,
      fail: report.failCount,
      screenshots: report.screenshots.length,
      videos: report.videos.length,
      port: report.port,
      fatal: report.fatal,
    }),
  )
}
if (report.status !== "PASS") process.exitCode = 1
