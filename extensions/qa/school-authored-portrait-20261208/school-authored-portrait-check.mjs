import assert from "node:assert/strict"
import path from "node:path"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { createServer } from "node:http"
import {
  observeSchoolGeometry,
  schoolGeometryIssues,
  observeSchoolArtwork,
  schoolArtworkIssues,
} from "./school-authored-portrait-geometry.mjs"

import { runPlayerPadCase } from "./player-pad-case.mjs"

const [sourceRoot, cssInput, output, mode, stageInput, fixtureInput] =
  process.argv.slice(2)
assert(
  sourceRoot && cssInput && output && stageInput && fixtureInput,
  "source root, exact CSS/Stage/fixture inputs and fresh output are required",
)
assert(["baseline", "candidate"].includes(mode), "explicit variant is required")
for (const value of [sourceRoot, cssInput, output, stageInput, fixtureInput]) {
  assert(path.isAbsolute(value))
}
const require = createRequire(path.join(sourceRoot, "extensions/package.json"))
const { build } = require("esbuild")
const { chromium, webkit } = require("@playwright/test")
const hash = (value) => createHash("sha256").update(value).digest("hex")
const candidate = await readFile(cssInput, "utf8")
const relativeCss = "extensions/src/presentation/school-files/school-files.css"
const originalCssPath = path.join(sourceRoot, relativeCss)
const originalStagePath = path.join(
  sourceRoot,
  "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
)
const stageCandidate = await readFile(stageInput, "utf8")
const fixtureCandidate = await readFile(fixtureInput, "utf8")
const sourceStageBefore = hash(await readFile(originalStagePath))
const sourceCssBefore = hash(await readFile(originalCssPath))
const entry = path.join(
  sourceRoot,
  "extensions/qa/school-authored-portrait-20261208/fixture.tsx",
)
const sourceFixtureBefore = hash(await readFile(entry))
await mkdir(output, { recursive: false })
const report = {
  schemaVersion: 1,
  status: "INCOMPLETE",
  startedAt: new Date().toISOString(),
  mode,
  scope:
    "Real native React TadazzV4Stage/CSS in isolated browser fixture; no Game, Socket.IO or production acceptance.",
  css: { inputSha256: hash(candidate), originalSourceSha256: sourceCssBefore },
  observations: [],
  geometryObservations: [],
  phoneReadabilityAcceptanceClaim: false,
  authoredPortraitLayoutAcceptanceClaim: false,
  playerPadObservations: [],
  longContentObservations: [],
  artworkObservations: [],
  artworkScreenshotFiles: [],
  sourceProjection: {
    stage: {
      originalPath: originalStagePath,
      originalSha256: sourceStageBefore,
      inputPath: stageInput,
      inputSha256: hash(stageCandidate),
    },
    fixture: {
      originalPath: entry,
      originalSha256: sourceFixtureBefore,
      inputPath: fixtureInput,
      inputSha256: hash(fixtureCandidate),
    },
  },
  errors: [],
  requestsFailed: [],
  screenshotFiles: [],
  catalogBindings: [],
}

async function runAuthoredPaintCheckpoints(page, engine) {
  for (const checkpoint of ["selected", "terminal"]) {
    activeIdentity = {
      engine,
      name: "authored-paint-checkpoints",
      checkpoint,
      stage: "native-props-load",
      viewport: { width: 390, height: 844 },
      theme: schoolIdentity,
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(async (value) => {
      const shell = document.getElementById("portrait-shell")

      if (!shell) {
        throw new Error("Portrait fixture shell is absent")
      }

      Object.assign(shell.style, {
        width: "100vw",
        height: "100vh",
        transform: "none",
        transformOrigin: "0 0",
      })
      await window.revealQA.load({
        theme: "school-files",
        version: "1.1.0",
        role: "player",
        scene: value === "terminal" ? "survey-results" : "voting-open",
        selectedIndices: [1],
        solutions: [2],
        counts: [20, 10, 60, 10],
        showPercentages: true,
        reduced: true,
        ...(value === "terminal" ? { resultElapsedMs: 5000 } : {}),
      })
      await document.fonts.ready
      await window.schoolPortraitQA.frame()
    }, checkpoint)
    activeIdentity.stage = "paint-observation"
    const artwork = await page.evaluate(observeSchoolArtwork)
    const issues = schoolArtworkIssues(artwork, checkpoint)
    report.artworkObservations.push({
      engine,
      name: "authored-paint-checkpoints",
      checkpoint,
      role: "player",
      viewport: { width: 390, height: 844 },
      scope:
        "Real native component props; terminal seed is explicit fixture input, not Game/Socket timing acceptance",
      artwork,
      issues,
    })
    const filename = `${engine}-authored-paint-${checkpoint}.png`
    const png = await page.screenshot({
      path: path.join(output, filename),
      fullPage: false,
    })
    report.artworkScreenshotFiles.push({
      file: filename,
      bytes: png.length,
      sha256: hash(png),
    })
    assert.deepEqual(
      issues,
      [],
      `Authored School ${checkpoint} answer paint must be preserved`,
    )
  }
}

let server = undefined
let browser = undefined
let sourceInputs = undefined
let activePage = undefined
let activeIdentity = undefined
const schoolIdentity = {
  id: "school-files",
  version: "1.1.0",
  renderer: "tadazz-original-stage",
}
const save = async (name, value) => {
  await writeFile(path.join(output, name), `${JSON.stringify(value)}\n`, {
    flag: "wx",
  })
}

async function runLongContentPortraitCase(page) {
  const record = {
    engine: "chromium",
    name: "long-content-portrait-resize",
    role: "spectator",
    scene: "voting-open",
    profile: "synthetic-long-copy",
    scope:
      "One additive real component resize/scroll observation; no authored catalogue replacement or Game acceptance.",
    status: "INCOMPLETE",
    samples: [],
    screenshots: [],
  }
  report.longContentObservations.push(record)
  activeIdentity = { ...record, stage: "long-content-landscape" }
  const expectedQuestion =
    "Read every sentence in the class note before choosing an answer. Compare the examples, explain the differences, and keep the full question available as you scroll. "
      .repeat(4)
      .trim()
  const explanation =
    "This explanation stays with its answer when the page wraps. Read the complete reasoning before making your choice. "
      .repeat(3)
      .trim()
  const expectedAnswers = [
    "Answer One",
    "Answer Two",
    "Answer Three",
    "Answer Four",
  ].map((label) => `${label}: ${explanation}`)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(async () => {
    await window.schoolPortraitQA.configurePlayerPad(false, false)
    await window.revealQA.load({
      theme: "school-files",
      version: "1.1.0",
      role: "spectator",
      scene: "voting-open",
      reduced: true,
      showPercentages: true,
      portraitLongContent: true,
    })
    await document.fonts.ready
    await window.schoolPortraitQA.frame()
  })
  const stageElement = await page.$(".tzv4-stage")
  assert(stageElement, "Long-content native Stage is absent")
  const observe = async (checkpoint) => {
    const geometry = await page.evaluate(observeSchoolGeometry)
    // Container text repeats the embedded stylesheet; retain actual text nodes.
    for (const key of ["stageViewport", "stage", "surface", "scene"]) {
      if (geometry[key]) {
        delete geometry[key].text
      }
    }
    const state = await page.evaluate(() => {
      const scene = document.querySelector(".sf-original .bms-scene.bms-quiz")
      const question = document.querySelector(".sf-original .og-question-text")
      const labels = [
        ...document.querySelectorAll(".sf-original .og-choice-title"),
      ]

      if (!scene || !question || labels.length !== 4) {
        throw new Error("Long-content native text/scroll nodes are absent")
      }

      return {
        viewport: { width: innerWidth, height: innerHeight },
        scrollTop: scene.scrollTop,
        scrollHeight: scene.scrollHeight,
        clientHeight: scene.clientHeight,
        inlineQuestionFont:
          question.querySelector(".stage-fit-text")?.style.fontSize,
        inlineAnswerFonts: labels.map(
          (label) => label.querySelector(".stage-fit-text")?.style.fontSize,
        ),
      }
    })
    const sameStageElement = await stageElement.evaluate(
      (node) => node === document.querySelector(".tzv4-stage"),
    )
    const sample = { checkpoint, geometry, state, sameStageElement }
    record.samples.push(sample)

    return sample
  }
  const landscape = await observe("landscape-before-resize")
  assert.equal(landscape.geometry.stage.clientWidth, 1920)
  assert.equal(landscape.geometry.stage.clientHeight, 1080)
  assert.equal(landscape.geometry.question.text, expectedQuestion)
  assert.deepEqual(
    landscape.geometry.cards.map((card) => card.label.text),
    expectedAnswers,
  )
  assert(
    Number.parseFloat(landscape.state.inlineQuestionFont) > 0,
    "Long-content transition must begin after the native fitter wrote a size",
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(async () => {
    await document.fonts.ready
    await window.schoolPortraitQA.frame()
  })
  activeIdentity.stage = "long-content-portrait"
  const portrait = await observe("portrait-after-resize")
  const { geometry } = portrait
  const close = (value, expected) =>
    Number.isFinite(value) && Math.abs(value - expected) <= 1
  const positive = (rect) =>
    rect &&
    ["x", "y", "width", "height"].every((key) => Number.isFinite(rect[key])) &&
    rect.width > 0 &&
    rect.height > 0
  const inside = (inner, outer) =>
    positive(inner) &&
    positive(outer) &&
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  assert(
    portrait.sameStageElement,
    "Resize must preserve the actual native Stage instance",
  )
  assert.equal(geometry.stageCount, 1)
  assert.equal(geometry.surfaceCount, 1)
  assert.equal(geometry.stage.clientWidth, 1920)
  assert(
    close(geometry.stage.clientHeight, (1920 * 844) / 390),
    "Long-content portrait height differs",
  )
  assert(
    inside(geometry.stage.rect, geometry.stage.clip),
    "Long-content Stage is clipped",
  )
  assert.equal(geometry.scene.overflowY, "auto")
  assert(
    portrait.state.scrollHeight > portrait.state.clientHeight,
    "Long copy must exercise authored scrolling instead of single-screen fitting",
  )
  assert.equal(geometry.question.text, expectedQuestion)
  assert.deepEqual(
    geometry.cards.map((card) => card.index),
    ["0", "1", "2", "3"],
  )
  assert.deepEqual(
    geometry.cards.map((card) => card.label.text),
    expectedAnswers,
  )
  const scale = geometry.stage.rect.width / 1920
  for (const [slot, text, font, lineHeight] of [
    [geometry.question, geometry.questionText, 1920 * 0.065, 1.12],
    ...geometry.cards.map((card) => [card.label, card.text, 1920 * 0.04, 1.25]),
  ]) {
    assert(
      slot.painted && slot.supported && text.painted && text.supported,
      "Long-content native text must remain painted",
    )
    assert(
      close(slot.computedFontSize, font) && close(text.computedFontSize, font),
      "Long-content portrait must preserve authored font sizes",
    )
    assert.equal(slot.computedFontWeight, 900)
    assert(
      close(slot.computedLineHeight, font * lineHeight),
      "Long-content line height differs",
    )
    assert.equal(
      slot.fitOverflow,
      "false",
      "Long-content text must grow its slot",
    )
    assert(
      inside(text.rect, slot.rect),
      "Long-content text exceeds its intrinsic slot",
    )
    assert(
      slot.rect.x >= geometry.stage.rect.x - 1 &&
        slot.rect.x + slot.rect.width <=
          geometry.stage.rect.x + geometry.stage.rect.width + 1,
      "Long-content text overflows horizontally",
    )
    assert(
      text.rect.height / scale >= 2 * text.computedLineHeight - 1,
      "Long-content observation must actually wrap onto multiple lines",
    )
  }
  for (const [index, card] of geometry.cards.entries()) {
    assert(
      inside(card.text.rect, card.card.rect),
      "Wrapped answer must grow its actual card",
    )

    if (index > 0) {
      const previous = geometry.cards[index - 1].card.rect
      assert(
        card.card.rect.y >= previous.y + previous.height - 1,
        "Long-content cards must retain vertical order without overlap",
      )
    }
  }
  const takeScreenshot = async (checkpoint) => {
    const file = `chromium-long-content-portrait-${checkpoint}.png`
    const bytes = await page.screenshot({
      path: path.join(output, file),
      fullPage: false,
    })
    record.screenshots.push({ file, bytes: bytes.length, sha256: hash(bytes) })
  }
  await takeScreenshot("top")
  await page.locator(".sf-original .bms-scene.bms-quiz").hover()
  await page.mouse.wheel(0, 10000)
  await page.waitForFunction(
    () => {
      const scene = document.querySelector(".sf-original .bms-scene.bms-quiz")

      return (
        scene &&
        scene.scrollTop > 0 &&
        scene.scrollTop + scene.clientHeight >= scene.scrollHeight - 1
      )
    },
    undefined,
    { timeout: 10000 },
  )
  await page.evaluate(() => window.schoolPortraitQA.frame())
  activeIdentity.stage = "long-content-scroll-end"
  const bottom = await observe("portrait-after-real-wheel")
  assert(bottom.sameStageElement, "Scrolling must preserve the native Stage")
  assert(
    bottom.state.scrollTop > portrait.state.scrollTop,
    "Real wheel must advance the page",
  )
  assert.equal(bottom.geometry.question.text, expectedQuestion)
  assert.deepEqual(
    bottom.geometry.cards.map((card) => card.label.text),
    expectedAnswers,
  )
  const [, , , last] = bottom.geometry.cards
  assert(
    last.text.painted &&
      last.text.supported &&
      inside(last.text.rect, last.text.clip) &&
      inside(last.text.rect, bottom.geometry.stage.rect),
    "The final complete answer must be reachable and visible after scrolling",
  )
  assert(
    close(last.text.computedFontSize, 1920 * 0.04),
    "Scrolling must not shrink the final answer",
  )
  await takeScreenshot("bottom")
  await stageElement.dispose()
  record.status = "PASS_REAL_COMPONENT_LONG_CONTENT_RESIZE_SCROLL"
}

const captureFailureEvidence = async () => {
  const evidence = {
    schemaVersion: 1,
    identity: activeIdentity ?? null,
    startedAt: new Date().toISOString(),
    browserObservationBudgetMs: 2000,
    nonAtomicDiagnosticCapture: true,
    errors: [],
  }
  report.failureEvidence = evidence

  if (!activePage || !activeIdentity) {
    evidence.unavailable = "No bound page/case exists at the original failure"
    evidence.finishedAt = new Date().toISOString()

    return
  }

  const deadline = performance.now() + 2000
  const bounded = async (label, operation) => {
    const remaining = Math.floor(deadline - performance.now())

    if (remaining <= 0) {
      throw new Error(`Failure evidence budget exhausted before ${label}`)
    }

    let timer = undefined

    try {
      return await Promise.race([
        operation(remaining),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Failure evidence deadline: ${label}`)),
            remaining,
          )
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  const normalName = `${activeIdentity.engine}-${activeIdentity.name}.png`
  const existing = report.screenshotFiles.find(
    (item) => item.file === normalName,
  )

  if (existing) {
    evidence.screenshot = {
      ...existing,
      capturedBy: "original pre-assertion screenshot",
    }
  } else {
    try {
      const suffix = `${activeIdentity.engine}-${activeIdentity.name}`
        .replace(/[^a-z0-9-]/g, "-")
        .slice(0, 100)
      const filename = `failure-${suffix}.png`
      const pixels = await bounded("page screenshot", (remaining) =>
        activePage.screenshot({
          path: path.join(output, filename),
          fullPage: false,
          timeout: remaining,
        }),
      )
      evidence.screenshot = {
        file: filename,
        bytes: pixels.length,
        sha256: hash(pixels),
        capturedBy: "actual failure viewport screenshot",
      }
    } catch (error) {
      evidence.errors.push({
        stage: "screenshot",
        name: error.name,
        message: error.message,
      })
    }
  }

  try {
    const snapshot = await bounded("DOM identity", () =>
      activePage.evaluate(() => {
        const selectors = [
          "#root",
          ".sf-original",
          ".bms-stage",
          ".bms-question-paper",
          ".sf-original .og-question-text",
          ".fm-question",
          ".tzv4-scene-root",
        ]
        const describe = (node) => {
          const box = node.getBoundingClientRect()
          const style = getComputedStyle(node)

          return {
            tag: node.tagName,
            id: node.id.slice(0, 128),
            className: String(node.className).slice(0, 512),
            text: (node.textContent ?? "").slice(0, 512),
            rect: { x: box.x, y: box.y, width: box.width, height: box.height },
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
          }
        }
        const observations = selectors.map((selector) => {
          const matches = document.querySelectorAll(selector)
          const examples = []
          for (let index = 0; index < Math.min(matches.length, 2); index += 1) {
            examples.push(describe(matches[index]))
          }

          return { selector, count: matches.length, examples }
        })
        const catalog = Array.isArray(window.revealQA?.catalog)
          ? window.revealQA.catalog
          : null
        const school =
          catalog?.filter((item) => item.id === "school-files") ?? []

        return {
          observedAt: new Date().toISOString(),
          location: (location.origin + location.pathname).slice(0, 512),
          documentReadyState: document.readyState,
          documentTitle: document.title.slice(0, 256),
          viewport: {
            width: innerWidth,
            height: innerHeight,
            devicePixelRatio,
          },
          revealQaPresent: Boolean(window.revealQA),
          schoolCatalogCount: school.length,
          schoolCatalog: school.slice(0, 8).map((item) => ({
            id: String(item.id).slice(0, 128),
            version: String(item.version).slice(0, 64),
            renderer: String(item.renderer).slice(0, 128),
          })),
          selectors: observations,
        }
      }),
    )
    const value = {
      schemaVersion: 1,
      identity: activeIdentity,
      nonAtomicDiagnosticCapture: true,
      snapshot,
    }
    const payload = `${JSON.stringify(value, null, 2)}\n`

    if (Buffer.byteLength(payload) > 32768) {
      throw new Error("Failure DOM metadata exceeds 32 KiB")
    }

    await writeFile(path.join(output, "FAILURE_DOM.json"), payload, {
      flag: "wx",
    })
    evidence.dom = {
      file: "FAILURE_DOM.json",
      bytes: Buffer.byteLength(payload),
      sha256: hash(payload),
    }
  } catch (error) {
    evidence.errors.push({
      stage: "dom",
      name: error.name,
      message: error.message,
    })
  }

  evidence.finishedAt = new Date().toISOString()
}

try {
  const result = await build({
    absWorkingDir: sourceRoot,
    nodePaths: [path.join(sourceRoot, "extensions/node_modules")],
    entryPoints: [entry],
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
        name: "exact-school-portrait-source-projection",
        setup(builder) {
          builder.onLoad({ filter: /\.tsx$/ }, (args) => {
            if (args.path === originalStagePath) {
              return {
                contents: stageCandidate,
                loader: "tsx",
                resolveDir: path.dirname(originalStagePath),
              }
            }

            if (args.path === entry) {
              return {
                contents: fixtureCandidate,
                loader: "tsx",
                resolveDir: path.dirname(entry),
              }
            }

            return undefined
          })
          builder.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.slice(0, -7)),
            namespace: "inline-css",
          }))
          builder.onLoad(
            { filter: /.*/, namespace: "inline-css" },
            async (args) => ({
              contents:
                args.path === originalCssPath
                  ? candidate
                  : await readFile(args.path, "utf8"),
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
    },
    define: { "process.env.NODE_ENV": '"production"' },
  })
  sourceInputs = []
  for (const key of Object.keys(result.metafile.inputs)) {
    const filename = key.startsWith("inline-css:")
      ? key.slice("inline-css:".length)
      : path.resolve(sourceRoot, key)
    let actualPath = filename

    if (filename === originalCssPath) {
      actualPath = cssInput
    } else if (filename === originalStagePath) {
      actualPath = stageInput
    } else if (filename === entry) {
      actualPath = fixtureInput
    }

    const bytes = await readFile(actualPath)
    sourceInputs.push({
      path: actualPath,
      logicalPath: filename,
      bytes: bytes.length,
      sha256: hash(bytes),
    })
  }
  await save("BUILD_INPUTS.json", sourceInputs)
  await save("BUILD_METAFILE.json", result.metafile)
  const script = await readFile(path.join(output, "fixture.mjs"))
  const stylesheet = await readFile(path.join(output, "fixture.css"))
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
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="portrait-shell" style="width:100vw;height:100vh;position:relative;display:flex;flex-direction:column;transform-origin:0 0"><div id="root" style="position:relative;flex:1 1 0%;min-width:0;min-height:0;width:100%;overflow:hidden"></div><div id="portrait-pad-root" style="flex:0 0 auto"></div></div><script type="module" src="/fixture.mjs"></script></body></html>',
        )
      } else if (
        url.pathname === "/fixture.mjs" ||
        url.pathname === "/fixture.css"
      ) {
        response.writeHead(200, {
          "content-type": types[path.extname(url.pathname)],
        })
        response.end(url.pathname === "/fixture.mjs" ? script : stylesheet)
      } else if (url.pathname === "/favicon.ico") {
        response.writeHead(204)
        response.end()
      } else {
        const filename = path.resolve(
          publicRoot,
          decodeURIComponent(url.pathname).slice(1),
        )
        assert(
          filename.startsWith(publicRoot + path.sep),
          "Asset path outside fixture public root",
        )
        const bytes = await readFile(filename)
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
  const address = server.address()
  assert(address && typeof address === "object")
  const origin = `http://127.0.0.1:${address.port}`
  report.port = address.port
  const cases =
    mode === "baseline"
      ? [
          {
            name: "portrait",
            role: "spectator",
            scene: "voting-open",
            photo: false,
            viewport: { width: 390, height: 844 },
            portrait: true,
          },
        ]
      : [
          {
            name: "portrait",
            role: "spectator",
            scene: "voting-open",
            photo: false,
            viewport: { width: 390, height: 844 },
            portrait: true,
          },
          {
            name: "landscape-resize",
            role: "manager",
            scene: "voting-open",
            photo: false,
            viewport: { width: 1440, height: 900 },
            portrait: false,
            reuse: true,
          },
          {
            name: "embedded-landscape",
            role: "spectator",
            scene: "voting-open",
            photo: false,
            viewport: { width: 390, height: 844 },
            portrait: false,
            reuse: true,
            embedded: true,
          },
        ]
  const engines =
    mode === "baseline"
      ? [["chromium", chromium]]
      : [
          ["chromium", chromium],
          ["webkit", webkit],
        ]
  for (const [engine, launcher] of engines) {
    browser = await launcher.launch({ headless: true })
    const context = await browser.newContext()
    const page = await context.newPage()
    activePage = page
    activeIdentity = {
      engine,
      name: "catalog-preflight",
      stage: "page-load",
      theme: schoolIdentity,
    }
    page.setDefaultTimeout(10_000)
    page.setDefaultNavigationTimeout(20_000)
    page.on("pageerror", (error) =>
      report.errors.push({ engine, message: error.message }),
    )
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())

      return url.origin === origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.revealQA))
    activeIdentity.stage = "catalog-check"
    const catalogBinding = {
      engine,
      requested: schoolIdentity,
      observed: await page.evaluate(() =>
        window.revealQA.catalog
          .filter(
            (item) => item.id === "school-files" && item.version === "1.1.0",
          )
          .map((item) => ({
            id: item.id,
            version: item.version,
            renderer: item.renderer,
          })),
      ),
    }
    report.catalogBindings.push(catalogBinding)

    if (
      catalogBinding.observed.length !== 1 ||
      ["id", "version", "renderer"].some(
        (key) => catalogBinding.observed[0][key] !== schoolIdentity[key],
      )
    ) {
      throw new Error(
        "Exact School 1.1.0 native renderer catalog binding unavailable",
      )
    }

    for (const item of cases) {
      activeIdentity = {
        engine,
        name: item.name,
        scene: item.scene,
        viewport: item.viewport,
        stage: "load",
        theme: schoolIdentity,
      }
      await page.setViewportSize(item.viewport)
      await page.evaluate(async (value) => {
        const shell = document.getElementById("portrait-shell")

        if (!shell) {
          throw new Error("Portrait fixture shell is absent")
        }

        Object.assign(
          shell.style,
          value.embedded
            ? { width: "1440px", height: "900px", transform: "scale(0.25)" }
            : { width: "100vw", height: "100vh", transform: "none" },
        )
        const show = value.reuse ? window.revealQA.patch : window.revealQA.load
        await show({
          theme: "school-files",
          version: "1.1.0",
          scene: value.scene,
          role: value.role,
          photo: value.photo,
          reduced: true,
          showPercentages: true,
        })
      }, item)
      await page.evaluate(async () => {
        await document.fonts.ready
        await window.schoolPortraitQA.frame()
      })
      activeIdentity.stage = "measurement"
      const sample = await page.evaluate(() => {
        const title = document.querySelector(".sf-original .og-question-text")
        const frame = title?.closest(".og-question")
        const paper = frame?.closest(".bms-question-paper")

        if (!title || !frame || !paper) {
          throw new Error("Native School question nodes missing")
        }

        const rgb = (value) => {
          const match = value.match(
            /^(rgb|rgba)\(\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*(\d+(?:\.\d+)?))?\s*\)$/,
          )

          if (!match || (match[1] === "rgb") !== (match[5] === undefined)) {
            throw new Error(`Unsupported computed RGB color ${value}`)
          }

          const channels = match.slice(2, 5).map(Number)

          if (
            !channels.every(
              (channel) =>
                Number.isFinite(channel) && channel >= 0 && channel <= 255,
            )
          ) {
            throw new Error(`Invalid computed RGB channel ${value}`)
          }

          if (match[5] === undefined) {
            return channels
          }

          const alpha = Number(match[5])

          if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
            throw new Error(`Invalid computed RGB alpha ${value}`)
          }

          return [...channels, alpha]
        }
        const luminance = (values) =>
          values
            .slice(0, 3)
            .map((channel) => {
              const s = channel / 255

              return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
            })
            .reduce(
              (sum, channel, index) =>
                sum + channel * [0.2126, 0.7152, 0.0722][index],
              0,
            )
        const rect = (node) => {
          const r = node.getBoundingClientRect()

          return { x: r.x, y: r.y, width: r.width, height: r.height }
        }
        const titleStyle = getComputedStyle(title)
        const composedAncestors = []
        for (let node = title; node;) {
          const style = getComputedStyle(node)
          const opacity = Number(style.opacity)
          composedAncestors.push({
            tag: node.tagName,
            className: node.className,
            display: style.display,
            opacity: style.opacity,
            visibility: style.visibility,
          })

          if (
            !Number.isFinite(opacity) ||
            opacity !== 1 ||
            style.visibility !== "visible" ||
            style.display === "none"
          ) {
            throw new Error(
              "Question is not fully visible through its composed ancestry",
            )
          }

          const root = node.getRootNode()
          node =
            node.parentElement ??
            (root instanceof ShadowRoot ? root.host : null)
        }
        let background = undefined
        let backgroundNode = undefined
        const ancestors = []
        for (let node = title; node; node = node.parentElement) {
          const style = getComputedStyle(node)
          ancestors.push({
            tag: node.tagName,
            className: node.className,
            color: style.color,
            background: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            opacity: style.opacity,
            visibility: style.visibility,
          })

          if (style.opacity !== "1" || style.visibility !== "visible") {
            throw new Error("Question is not fully visible")
          }

          const color = rgb(style.backgroundColor)

          if (color.length === 3 || color[3] === 1) {
            if (style.backgroundImage !== "none") {
              throw new Error(
                "Opaque gradient cannot be treated as flat background",
              )
            }

            background = color
            backgroundNode = node.className

            break
          }

          if (color[3] !== 0) {
            throw new Error("Partial alpha needs explicit compositing")
          }
        }

        if (!background) {
          throw new Error("Opaque question backdrop unavailable")
        }

        const foreground = rgb(titleStyle.color)
        let foregroundAlpha = NaN

        if (foreground.length === 3) {
          foregroundAlpha = 1
        } else if (foreground.length === 4) {
          ;[, , , foregroundAlpha] = foreground
        }

        if (foregroundAlpha !== 1) {
          throw new Error(
            "Non-opaque question foreground needs explicit compositing",
          )
        }

        const a = luminance(foreground)
        const b = luminance(background)

        return {
          text: title.textContent,
          color: titleStyle.color,
          foregroundAlpha,
          fontSize: titleStyle.fontSize,
          contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          frameBackground: getComputedStyle(frame).backgroundColor,
          frameBackgroundImage: getComputedStyle(frame).backgroundImage,
          paperBackground: getComputedStyle(paper).backgroundColor,
          backgroundNode,
          title: rect(title),
          frame: rect(frame),
          paper: rect(paper),
          ancestors,
          composedAncestors,
        }
      })
      const geometry = await page.evaluate(observeSchoolGeometry)
      const geometryIssues = schoolGeometryIssues(geometry, item.portrait)
      report.geometryObservations.push({
        engine,
        name: item.name,
        role: item.role,
        scene: item.scene,
        viewport: item.viewport,
        theme: schoolIdentity,
        geometry,
        issues: geometryIssues,
      })
      const artwork = await page.evaluate(observeSchoolArtwork)
      const artworkIssues = schoolArtworkIssues(artwork, "normal")
      report.artworkObservations.push({
        engine,
        name: item.name,
        checkpoint: "normal",
        role: item.role,
        viewport: item.viewport,
        artwork,
        issues: artworkIssues,
      })
      const observation = {
        engine,
        name: item.name,
        role: item.role,
        scene: item.scene,
        viewport: item.viewport,
        theme: schoolIdentity,
        ...sample,
      }
      report.observations.push(observation)
      const filename = `${engine}-${item.name}.png`
      await page.screenshot({
        path: path.join(output, filename),
        fullPage: true,
      })
      report.screenshotFiles.push({
        file: filename,
        sha256: hash(await readFile(path.join(output, filename))),
      })
      activeIdentity.stage = "measurement-assertions"
      assert(
        sample.title.width > 0 && sample.title.height > 0,
        "Question has no painted geometry",
      )
      assert(
        sample.contrast >= 4.5,
        "Question must meet normal-text contrast requirement",
      )
      assert.equal(sample.frameBackground, "rgba(0, 0, 0, 0)")
      assert.equal(sample.frameBackgroundImage, "none")
      assert.equal(sample.paperBackground, "rgb(255, 247, 233)")
      assert(
        sample.backgroundNode.includes("bms-question-paper"),
        "Paper must be the actual opaque backdrop",
      )
      assert(
        sample.frame.x >= sample.paper.x - 1 &&
          sample.frame.y >= sample.paper.y - 1,
        "Frame begins outside paper",
      )
      assert(
        sample.frame.x + sample.frame.width <=
          sample.paper.x + sample.paper.width + 1,
        "Frame exceeds paper width",
      )
      assert(
        sample.frame.y + sample.frame.height <=
          sample.paper.y + sample.paper.height + 1,
        "Frame exceeds paper height",
      )
      activeIdentity.stage = "native-geometry-assertions"
      assert(
        geometryIssues.length === 0,
        item.portrait
          ? "Authored School portrait surface, typography and vertical answers must be preserved"
          : "All four native School answers and fitted text must fit the stage",
      )
      assert.deepEqual(
        artworkIssues,
        [],
        "Authored School paper and ink must reach the native answer cards",
      )

      if (mode === "candidate") {
        assert.equal(
          geometry.surface.containerType,
          "size",
          "Candidate requires the named size-query surface",
        )
        assert.equal(
          geometry.surface.containerName,
          "school-surface",
          "Candidate requires the exact School query container",
        )
      }
    }

    if (mode === "candidate") {
      activeIdentity = {
        engine,
        name: "real-player-pad",
        scene: "voting-open",
        viewport: { width: 390, height: 844 },
        stage: "player-pad",
        theme: schoolIdentity,
      }
      const padRecord = {
        engine,
        scope:
          "Real native answer-pad component outside the Stage; no Game/Socket submission claim",
        observations: [],
      }
      report.playerPadObservations.push(padRecord)
      await runPlayerPadCase(page, padRecord, async (checkpoint) => {
        const filename = `${engine}-player-pad-${checkpoint}.png`
        const png = await page.screenshot({
          path: path.join(output, filename),
          fullPage: false,
        })
        report.screenshotFiles.push({
          file: filename,
          bytes: png.length,
          sha256: hash(png),
        })
      })
      // Preserve the original native-family control; also verify family-switch height cleanup.
      activeIdentity = {
        engine,
        name: "family-mixup-control",
        scene: "voting-open",
        viewport: { width: 1440, height: 900 },
        stage: "family-capture",
        theme: { id: "family-mixup", version: "1.1.0" },
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.evaluate(async () => {
        const definition = window.revealQA.catalog.find(
          (item) => item.id === "family-mixup" && item.version === "1.1.0",
        )

        if (!definition) {
          throw new Error("Family Mixup native control unavailable")
        }

        await window.revealQA.patch({
          theme: definition.id,
          version: definition.version,
          role: "spectator",
          scene: "voting-open",
          reduced: true,
        })
      })
      report.observations.push(
        await page.evaluate((engineName) => {
          const frame = document.querySelector(".fm-question")

          if (!frame) {
            throw new Error("Family Mixup question unavailable")
          }

          const style = getComputedStyle(frame)

          return {
            engine: engineName,
            name: "family-mixup-control",
            background: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            color: style.color,
          }
        }, engine),
      )
      const familyFilename = `${engine}-family-mixup-control.png`
      await page.screenshot({
        path: path.join(output, familyFilename),
        fullPage: true,
      })
      report.screenshotFiles.push({
        file: familyFilename,
        sha256: hash(await readFile(path.join(output, familyFilename))),
      })
      const familyStage = await page.evaluate(() => {
        const stage = document.querySelector(".tzv4-stage")

        return stage
          ? {
              family: stage.getAttribute("data-original-family"),
              width: stage.clientWidth,
              height: stage.clientHeight,
              schoolHeight: stage.style.getPropertyValue(
                "--school-native-height",
              ),
            }
          : null
      })
      assert.deepEqual(
        familyStage,
        { family: "family-mixup", width: 1920, height: 1080, schoolHeight: "" },
        "Leaving School must preserve the original other-family canvas",
      )
      activeIdentity = {
        engine,
        name: "saved-school-classic",
        stage: "saved-version",
        viewport: { width: 390, height: 844 },
        theme: {
          id: "school-files",
          version: "1.0.0",
          renderer: "tadazz-classic-stage",
        },
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await page.evaluate(async () => {
        const original = window.revealQA.catalog.find(
          (item) => item.id === "school-files" && item.version === "1.0.0",
        )

        if (!original || original.renderer !== "tadazz-classic-stage") {
          throw new Error(
            "Saved School1.0 classic renderer binding is unavailable",
          )
        }

        await window.revealQA.patch({
          theme: original.id,
          version: original.version,
          role: "spectator",
          scene: "voting-open",
          reduced: true,
        })
      })
      const savedStage = await page.evaluate(() => {
        const stage = document.querySelector(".tzv4-stage")

        return stage
          ? {
              family: stage.getAttribute("data-original-family"),
              width: stage.clientWidth,
              height: stage.clientHeight,
              schoolHeight: stage.style.getPropertyValue(
                "--school-native-height",
              ),
              schoolNodes: stage.querySelectorAll(".sf-original.bms-stage")
                .length,
            }
          : null
      })
      report.observations.push({
        engine,
        name: "saved-school-classic",
        ...savedStage,
      })
      assert.deepEqual(
        savedStage,
        {
          family: null,
          width: 1920,
          height: 1080,
          schoolHeight: "",
          schoolNodes: 0,
        },
        "Saved School1.0 must retain the original classic canvas",
      )
    }

    if (mode === "candidate") {
      await runAuthoredPaintCheckpoints(page, engine)
    }

    if (mode === "candidate" && engine === "chromium") {
      await runLongContentPortraitCase(page)
    }

    await context.close()
    await browser.close()
    browser = undefined
    activePage = undefined
    activeIdentity = undefined
  }
  assert.deepEqual(report.errors, [], "Uncaught browser errors")
  assert.deepEqual(report.requestsFailed, [], "Missing fixture resources")
  for (const input of sourceInputs) {
    assert.equal(
      hash(await readFile(input.path)),
      input.sha256,
      `Source changed during browser run: ${input.path}`,
    )
  }
  assert.equal(hash(await readFile(originalCssPath)), sourceCssBefore)
  assert.equal(hash(await readFile(originalStagePath)), sourceStageBefore)
  assert.equal(hash(await readFile(entry)), sourceFixtureBefore)
  report.sourceInputsUnchanged = true
  report.authoredPortraitLayoutAcceptanceClaim = true
  report.status = "PASS_AUTHORED_SCHOOL_PORTRAIT_COMPONENT_ONLY"
} catch (error) {
  report.status =
    error.name === "AssertionError"
      ? "FAIL_NATIVE_COMPONENT_GEOMETRY"
      : "INCOMPLETE"
  let failureKind = "OTHER"

  if (
    error.name === "AssertionError" &&
    error.message ===
      "Authored School portrait surface, typography and vertical answers must be preserved"
  ) {
    failureKind = "AUTHORED_PORTRAIT"
  } else if (
    error.name === "AssertionError" &&
    error.message ===
      "All four native School answers and fitted text must fit the stage"
  ) {
    failureKind = "GEOMETRY"
  } else if (
    error.name === "AssertionError" &&
    error.message === "Question must meet normal-text contrast requirement"
  ) {
    failureKind = "CONTRAST"
  }

  report.failureKind = failureKind
  report.error = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  }

  try {
    await captureFailureEvidence()
  } catch (captureError) {
    report.failureEvidenceCaptureError = {
      name: captureError.name,
      message: captureError.message,
    }
  }

  throw error
} finally {
  if (browser) {
    await browser.close()
  }

  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }

  if (sourceInputs) {
    report.sourceInputsUnchanged = true
    for (const input of sourceInputs) {
      if (hash(await readFile(input.path)) !== input.sha256) {
        report.sourceInputsUnchanged = false
      }
    }
  }

  report.originalProjectionInputsUnchanged =
    hash(await readFile(originalCssPath)) === sourceCssBefore &&
    hash(await readFile(originalStagePath)) === sourceStageBefore &&
    hash(await readFile(entry)) === sourceFixtureBefore
  report.finishedAt = new Date().toISOString()
  await save("RESULT.json", report)
  console.log(
    JSON.stringify({
      status: report.status,
      observations: report.observations.length,
      errors: report.errors.length,
      requestsFailed: report.requestsFailed.length,
    }),
  )
}
