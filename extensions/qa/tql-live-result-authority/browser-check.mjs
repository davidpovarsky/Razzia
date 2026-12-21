import assert from "node:assert/strict"
import { assertResumedResult } from "./result-resume-oracle.mjs"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile, lstat, realpath } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
import { nativeThemeInlineCss } from "../native-preview-inline-css.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const out = path.resolve(process.env.QA_OUTPUT_DIR ?? "")
assert(
  out.startsWith(path.join(root, "work") + path.sep),
  "Use a fresh owned work/ output",
)
assert.equal(await realpath(root), root, "Canonical source root")
await mkdir(path.dirname(out), { recursive: true, mode: 0o700 })
assert.equal(
  await realpath(path.dirname(out)),
  path.dirname(out),
  "Canonical output parent",
)
await mkdir(out, { recursive: false, mode: 0o700 })
const engines = (process.env.QA_BROWSERS ?? "chromium,webkit").split(",")
const knownCases = [
  "fresh-quiz",
  "fresh-survey",
  "legacy-scalar",
  "imperative-preview",
  "reader-unavailable",
]
const selected = (process.env.QA_CASES ?? knownCases.join(",")).split(",")
assert(engines.length > 0 && new Set(engines).size === engines.length)
assert(engines.every((engine) => ["chromium", "webkit"].includes(engine)))
assert(selected.length > 0 && new Set(selected).size === selected.length)
assert(selected.every((name) => knownCases.includes(name)))
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const source = execFileSync(
  "git",
  [
    "-c",
    "gc.auto=0",
    "-c",
    "maintenance.auto=false",
    "-c",
    "protocol.allow=never",
    "rev-parse",
    "HEAD",
  ],
  {
    cwd: root,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" },
    encoding: "utf8",
  },
).trim()
const report = {
  source,
  startedAt: new Date().toISOString(),
  node: process.version,
  scope:
    "Original React adapter/director/native WAAPI with explicit synthetic authoritative snapshots and real elapsed time. No Game/Socket, native School journey, production, artwork or font qualification.",
  caseBoundMs: 20000,
  engines,
  selected,
  sourceInputs: [],
  bundle: [],
  staticAssets: [],
  cases: [],
  setupError: null,
  cleanup: {
    serverClosed: false,
    browsersClosed: [],
    contextsClosed: [],
    errors: [],
    forcedServerConnectionCleanup: false,
    fullProcessOwnership:
      "Requires independent outer owned-cgroup receipt; not inferred from these flags.",
  },
}
const sourceInputs = new Map()
let server = undefined
let activeBrowser = undefined

async function bounded(promise, milliseconds, label) {
  let timer = undefined

  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), milliseconds)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function runCase(browser, engine, { name, origin }) {
  const caseName = `${engine}-${name}`
  const directory = path.join(out, caseName)
  await mkdir(directory, { mode: 0o700 })
  const row = {
    engine,
    name,
    startedAt: new Date().toISOString(),
    status: "INCOMPLETE",
    errors: [],
    requests: [],
    evidence: {},
    cleanupErrors: [],
    traceStopped: false,
    contextClosed: false,
    taskSettled: false,
  }
  report.cases.push(row)
  let context = undefined
  let page = undefined
  let task = undefined
  let assertionsCompleted = false

  try {
    task = (async () => {
      context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
      })
      context.setDefaultTimeout(20000)
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url())

        if (
          url.origin === origin ||
          ["data:", "blob:"].includes(url.protocol)
        ) {
          await route.continue()
        } else {
          row.requests.push({
            url: url.origin + url.pathname,
            action: "blocked-external",
          })
          await route.abort()
        }
      })
      await context.tracing.start({
        screenshots: true,
        snapshots: true,
        sources: true,
      })
      page = await context.newPage()
      page.on("pageerror", (error) => row.errors.push(error.message))
      page.on("response", (response) => {
        if (response.status() >= 400) {
          const url = new URL(response.url())
          row.requests.push({ path: url.pathname, status: response.status() })
        }
      })

      await page.goto(origin)
      await page.waitForFunction(
        () => typeof window.nativeResultClockQA?.start === "function",
      )
      row.evidence.started = await page.evaluate(
        (value) => window.nativeResultClockQA.start(value),
        name,
      )
      await page.waitForFunction(() => {
        const value = window.nativeResultClockQA.snapshot()

        if (value.current.errors.length) {
          throw new Error(value.current.errors.join("; "))
        }

        return Boolean(value.firstResult)
      })
      const value = await page.evaluate(() =>
        window.nativeResultClockQA.snapshot(),
      )
      row.evidence.first = value.firstResult
      const first = value.firstResult
      assert(first, "First original native result frame")
      assert.deepEqual(
        first.plan,
        ["presentOptions", "lockVoting", "revealResults"],
        "Original awaited lock choreography",
      )
      assert.equal(first.nativeScene, "survey-results")
      assert.equal(first.originalFamily, "school-files")
      assert.equal(first.questionKey, "Independent School clock question#1")
      assert.equal(first.stagePaint.presented, true)
      assert.equal(first.headingPaint.presented, true)
      assert.equal(first.cards.length, 4)
      assert(
        first.cards.every(
          (card) =>
            card.paint.presented &&
            card.layerPaint.presented &&
            card.labelPaint.presented,
        ),
        "All original card surfaces painted",
      )
      assert.equal(first.clocks.length, 1)
      const [clock] = first.clocks
      assert(Number.isFinite(clock.currentTime))
      assert.equal(
        clock.duration,
        name === "fresh-survey" ? 3000 : 5000,
        "Original 3000/2000 timing",
      )
      const locked = first.cues.find((cue) => cue.name === "scene:vote-locked")
      const results = first.cues.find(
        (cue) => cue.name === "scene:survey-results",
      )
      assert(
        locked && results && results.at > locked.at,
        "Actual awaited native lock before results",
      )

      if (name.startsWith("fresh")) {
        assert(
          Number.isFinite(first.expectedElapsedMs) &&
            first.expectedElapsedMs >= 300,
          "Meaningful real awaited interval",
        )
        assert(
          Math.abs(clock.currentTime - first.expectedElapsedMs) <= 150,
          "fresh-live-result-clock must include the awaited lock interval",
        )
        assert(first.reads.length > 0, "Fresh authority actually read")
        const beforePresence = await page.evaluate(
          () => window.nativeResultClockQA.snapshot().current,
        )
        const presence = await page.evaluate(() =>
          window.nativeResultClockQA.presence(),
        )
        row.evidence.presence = { before: beforePresence, after: presence }
        assert.equal(
          presence.clocks[0].identity,
          beforePresence.clocks[0].identity,
        )
        assert.equal(
          presence.reads.length,
          beforePresence.reads.length,
          "Presence must not restart or resample",
        )
        assert(
          presence.clocks[0].currentTime >=
            beforePresence.clocks[0].currentTime,
        )
        const paused = await page.evaluate(() =>
          window.nativeResultClockQA.pause(),
        )
        row.evidence.paused = paused
        assert.equal(
          paused.schoolPaused,
          "true",
          "Actual School scene inherits authoritative pause",
        )
        assert.equal(paused.clocks[0].playState, "paused")
        assert(
          Math.abs(paused.clocks[0].currentTime - paused.expectedElapsedMs) <=
            1,
        )
        await page.waitForTimeout(120)
        const held = await page.evaluate(
          () => window.nativeResultClockQA.snapshot().current,
        )
        row.evidence.held = held
        assert.equal(held.clocks[0].currentTime, paused.clocks[0].currentTime)
        const resumed = await page.evaluate(() =>
          window.nativeResultClockQA.resume(),
        )
        row.evidence.resumed = resumed
        assert.equal(resumed.schoolPaused, "false")
        assertResumedResult(name, paused, resumed)
      } else {
        const sinceCommit = first.at - results.at
        assert(
          clock.currentTime <= sinceCommit + 150,
          "Legacy/imperative/unavailable authority retains conservative native start",
        )

        if (name === "reader-unavailable") {
          assert(first.reads.length > 0)
        } else {
          assert.equal(first.reads.length, 0)
        }
      }

      assert.deepEqual(first.errors, [])
      assert.deepEqual(row.errors, [])
      await page.screenshot({
        path: path.join(directory, "original.png"),
        timeout: 3000,
      })
      assertionsCompleted = true
    })()
    void task.then(
      () => {
        row.taskSettled = true
      },
      () => {
        row.taskSettled = true
      },
    )
    await bounded(task, 20000, "component-case-20000ms-bound")

    if (!assertionsCompleted) {
      throw new Error("Original component assertions did not complete")
    }

    row.status = "PASS"
  } catch (error) {
    row.status = "FAIL"
    row.error = { name: error.name, message: error.message, stack: error.stack }

    if (page && !page.isClosed()) {
      try {
        row.evidence.last = await bounded(
          page.evaluate(() => window.nativeResultClockQA?.snapshot()),
          1000,
          "failure-observation-1000ms",
        )
      } catch (captureError) {
        row.captureError = String(captureError)
      }

      try {
        await page.screenshot({
          path: path.join(directory, "original-failure.png"),
          timeout: 3000,
        })
      } catch (captureError) {
        row.screenshotError = String(captureError)
      }
    }
  } finally {
    if (context) {
      try {
        await bounded(
          context.tracing.stop({ path: path.join(directory, "trace.zip") }),
          4000,
          "trace-stop-4000ms",
        )
        row.traceStopped = true
      } catch (error) {
        row.cleanupErrors.push({ action: "trace-stop", error: String(error) })
      }

      try {
        await bounded(context.close(), 4000, "context-close-4000ms")
        row.contextClosed = true
        report.cleanup.contextsClosed.push(caseName)
      } catch (error) {
        row.cleanupErrors.push({
          action: "context-close",
          error: String(error),
        })
      }
    } else {
      row.cleanupErrors.push({
        action: "context-acquisition",
        error: "No complete owned context",
      })
    }

    if (task) {
      try {
        await bounded(
          task.catch(() => undefined),
          1000,
          "case-task-settlement-1000ms",
        )
      } catch (error) {
        row.cleanupErrors.push({
          action: "task-settlement",
          error: String(error),
        })
      }
    }

    if (
      !row.traceStopped ||
      !row.contextClosed ||
      !row.taskSettled ||
      row.cleanupErrors.length
    ) {
      row.evidenceComplete = false

      if (row.status === "PASS") {
        row.status = "INCOMPLETE"
      }
    } else {
      row.evidenceComplete = true
    }

    row.finishedAt = new Date().toISOString()
    await writeFile(
      path.join(directory, "case.json"),
      `${JSON.stringify(row, null, 2)}\n`,
      { mode: 0o600 },
    )
  }

  return row
}

try {
  const built = await build({
    absWorkingDir: root,
    nodePaths: [path.join(root, "extensions/node_modules")],
    entryPoints: [path.join(here, "fixture.tsx")],
    outfile: path.join(out, "fixture.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    metafile: true,
    alias: {
      "@razzia/extensions": path.join(root, "extensions/src"),
      "@razzia/common": path.join(root, "packages/common/src"),
      "@razzia/web": path.join(root, "packages/web/src"),
      zod: path.join(root, "extensions/node_modules/zod/index.js"),
    },
    plugins: [nativeThemeInlineCss(root)],
    external: ["/tadazz-show/*", "/fonts/*", "/sounds/*"],
    loader: {
      ".svg": "dataurl",
      ".png": "dataurl",
      ".webp": "dataurl",
      ".woff": "dataurl",
      ".woff2": "dataurl",
    },
    define: { "process.env.NODE_ENV": '"production"' },
  })
  assert(built.metafile, "Actual bundle input inventory")
  for (const name of Object.keys(built.metafile.inputs)) {
    if (name.includes("node_modules")) {
      continue
    }

    const filename = path.resolve(root, name)

    if (!filename.startsWith(root + path.sep)) {
      continue
    }

    const relative = path.relative(root, filename)
    assert(
      !relative.startsWith("packages/socket/") &&
        !relative.startsWith("extensions/src/server/"),
      "Component fixture must not import Game or server code",
    )
    const info = await lstat(filename)
    assert(info.isFile() && !info.isSymbolicLink(), "Ordinary source input")
    sourceInputs.set(filename, hash(await readFile(filename)))
  }
  for (const relative of [
    "extensions/qa/native-preview-inline-css.mjs",
    "extensions/qa/tql-live-result-authority/browser-check.mjs",
    "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
    "extensions/src/presentation/tadazz-v4/live-playback.ts",
    "extensions/src/presentation/tadazz-v4/types.ts",
    "extensions/src/presentation/tadazz-show/TadazzV4StageAdapter.tsx",
    "extensions/src/presentation/tadazz-show/show-director.ts",
    "packages/web/src/features/game/components/tadazz-show/result-playback-clock.ts",
    "packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx",
  ]) {
    const filename = path.join(root, relative)
    sourceInputs.set(filename, hash(await readFile(filename)))
  }
  const backdropUrl = "/tadazz-show/school-files/archive-backdrop.png"
  const backdropSource =
    "packages/web/public/tadazz-show/school-files/archive-backdrop.png"
  const backdropPath = path.join(root, backdropSource)
  assert.equal(await realpath(backdropPath), backdropPath, "Canonical backdrop")
  const backdropInfo = await lstat(backdropPath)
  assert(
    backdropInfo.isFile() &&
      !backdropInfo.isSymbolicLink() &&
      backdropInfo.nlink === 1,
    "Ordinary isolated backdrop",
  )
  assert.equal(backdropInfo.size, 5007, "Original backdrop byte length")
  const backdropBytes = await readFile(backdropPath)
  const backdropHash = hash(backdropBytes)
  assert.equal(
    backdropHash,
    "0a8f09d3db4843b73d5410ef7c515011953d041212a70b118f9fdb5aa07334e6",
    "Original backdrop bytes",
  )
  sourceInputs.set(backdropPath, backdropHash)
  report.staticAssets.push({
    url: backdropUrl,
    sourcePath: backdropSource,
    gitBlob: "a97bc61d7e45d1e740d9195a1fdd3a83853d026f",
    mime: "image/png",
    bytes: backdropBytes.length,
    sha256: backdropHash,
  })
  report.sourceInputs = [...sourceInputs].map(([filename, sha256]) => ({
    path: path.relative(root, filename),
    sha256,
  }))
  const assets = new Map()
  for (const name of ["fixture.mjs", "fixture.css"]) {
    const bytes = await readFile(path.join(out, name))
    assert(
      bytes.length > 0 && bytes.length <= 32 * 1024 * 1024,
      "Bounded component bundle",
    )
    assets.set(`/${name}`, bytes)
    report.bundle.push({ path: name, bytes: bytes.length, sha256: hash(bytes) })
  }
  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>'
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1")

    if (url.pathname === "/") {
      response.writeHead(200, { "content-type": "text/html" })
      response.end(html)
    } else if (url.pathname === "/favicon.ico") {
      response.writeHead(204)
      response.end()
    } else if (request.method === "GET" && request.url === backdropUrl) {
      response.writeHead(200, { "content-type": "image/png" })
      response.end(backdropBytes)
    } else if (assets.has(url.pathname)) {
      response.writeHead(200, {
        "content-type": url.pathname.endsWith(".css")
          ? "text/css"
          : "text/javascript",
      })
      response.end(assets.get(url.pathname))
    } else {
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address()
  assert(address && typeof address !== "string")
  assert(![3010, 3011].includes(address.port))
  const origin = `http://127.0.0.1:${address.port}`
  report.listener = { host: "127.0.0.1", port: address.port }

  for (const engine of engines) {
    activeBrowser = await { chromium, webkit }[engine].launch({
      headless: true,
      timeout: 20000,
    })

    try {
      for (const name of selected) {
        const row = await runCase(activeBrowser, engine, { name, origin })

        if (row.status !== "PASS") {
          break
        }
      }
    } finally {
      try {
        await bounded(activeBrowser.close(), 4000, "browser-close-4000ms")
        report.cleanup.browsersClosed.push(engine)
        activeBrowser = undefined
      } catch (error) {
        report.cleanup.errors.push({
          action: "browser-close",
          engine,
          error: String(error),
        })
      }
    }

    if (activeBrowser || report.cases.some((row) => row.status !== "PASS")) {
      break
    }
  }
} catch (error) {
  report.setupError = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  }
} finally {
  if (activeBrowser) {
    try {
      await bounded(activeBrowser.close(), 4000, "last-browser-close-4000ms")
    } catch (error) {
      report.cleanup.errors.push({
        action: "last-browser-close",
        error: String(error),
      })
    }
  }

  if (server) {
    try {
      await bounded(
        new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()))
        }),
        4000,
        "server-close-4000ms",
      )
      report.cleanup.serverClosed = server.address() === null
    } catch (error) {
      report.cleanup.errors.push({
        action: "server-close",
        error: String(error),
      })
      server.closeAllConnections()
      report.cleanup.forcedServerConnectionCleanup = true
    }
  }

  report.sourceUnchanged = true
  for (const [filename, expected] of sourceInputs) {
    try {
      if (hash(await readFile(filename)) !== expected) {
        report.sourceUnchanged = false
        report.cleanup.errors.push({
          action: "source-recheck",
          path: path.relative(root, filename),
          error: "Changed bytes",
        })
      }
    } catch (error) {
      report.sourceUnchanged = false
      report.cleanup.errors.push({
        action: "source-recheck",
        path: path.relative(root, filename),
        error: String(error),
      })
    }
  }
  report.finishedAt = new Date().toISOString()
  report.pass =
    !report.setupError &&
    report.sourceUnchanged &&
    report.cleanup.serverClosed &&
    report.cleanup.errors.length === 0 &&
    !report.cleanup.forcedServerConnectionCleanup &&
    report.cases.length === engines.length * selected.length &&
    report.cases.every(
      (row) => row.status === "PASS" && row.evidenceComplete,
    ) &&
    report.cleanup.browsersClosed.length === engines.length &&
    report.cleanup.contextsClosed.length === report.cases.length
  await writeFile(
    path.join(out, "report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    { mode: 0o600 },
  )
}

console.log(
  JSON.stringify({
    output: out,
    pass: report.pass,
    cases: report.cases.map(({ engine, name, status }) => ({
      engine,
      name,
      status,
    })),
    setupError: report.setupError,
  }),
)
process.exitCode = report.pass ? 0 : 1
