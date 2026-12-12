import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile, stat } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const out = path.resolve(process.env.QA_OUTPUT_DIR ?? "")
assert(
  out.startsWith(path.join(root, "work") + path.sep),
  "Use an owned private output under work/",
)
await mkdir(out, { recursive: false })
const engines = (process.env.QA_BROWSERS ?? "chromium,webkit").split(",")
assert(engines.every((name) => ["chromium", "webkit"].includes(name)))
const selected = (
  process.env.QA_CASES ??
  "survey,quiz,zero,missing,negative,nan,infinite,preview,countdown"
).split(",")
const known = [
  "survey",
  "quiz",
  "zero",
  "missing",
  "negative",
  "nan",
  "infinite",
  "preview",
  "countdown",
]
assert(selected.every((name) => known.includes(name)))
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const files = [
  "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
  "extensions/src/presentation/tadazz-v4/live-playback.ts",
  "extensions/src/presentation/tadazz-v4/motion.ts",
  "extensions/src/presentation/tadazz-show/TadazzV4StageAdapter.tsx",
  "extensions/src/presentation/tadazz-show/show-director.ts",
  "extensions/qa/tql-paused-lock-transition/fixture.tsx",
  "extensions/qa/tql-paused-lock-transition/browser-check.mjs",
]
const source = execFileSync(
  "git",
  ["-c", "gc.auto=0", "-c", "maintenance.auto=false", "rev-parse", "HEAD"],
  {
    cwd: root,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    encoding: "utf8",
  },
).trim()
const sourceHashes = Object.fromEntries(
  await Promise.all(
    files.map(async (file) => [
      file,
      hash(await readFile(path.join(root, file))),
    ]),
  ),
)
const receipt = {
  source,
  sourceHashes,
  startedAt: new Date().toISOString(),
  node: process.version,
  arch: process.arch,
  engines,
  selected,
  scope:
    "Original React adapter, planTransition, runSteps and native WAAPI with explicit synthetic authority snapshots. No real Game/Socket.IO, PSTN, PSP or production claim. Original long-case deadlines unchanged.",
  cases: [],
}
await build({
  absWorkingDir: root,
  nodePaths: [path.join(root, "extensions/node_modules")],
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(out, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    zod: path.join(root, "extensions/node_modules/zod/index.js"),
  },
  plugins: [
    {
      name: "inline-css",
      setup(builder) {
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
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const publicRoot = path.join(root, "packages/web/public")
const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1")

  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html" })
    response.end(
      '<!doctype html><html><head><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (url.pathname === "/favicon.ico") {
    response.writeHead(204)
    response.end()

    return
  }

  const target = ["/fixture.mjs", "/fixture.css"].includes(url.pathname)
    ? path.join(out, path.basename(url.pathname))
    : path.resolve(publicRoot, decodeURIComponent(url.pathname).slice(1))

  if (
    !target.startsWith(out + path.sep) &&
    !target.startsWith(publicRoot + path.sep)
  ) {
    response.writeHead(403)
    response.end()

    return
  }

  try {
    const body = await readFile(target)
    response.writeHead(200, {
      "content-type":
        {
          ".mjs": "text/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml",
          ".webp": "image/webp",
          ".png": "image/png",
          ".woff2": "font/woff2",
        }[path.extname(target)] ?? "application/octet-stream",
    })
    response.end(body)
  } catch {
    response.writeHead(404)
    response.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
receipt.port = server.address().port
const clock = (snapshot) =>
  snapshot.animations.filter(
    (animation) => animation.id === "tadazz-result-clock",
  )
const visibleVerdicts = (snapshot) =>
  snapshot.cards.filter(
    (card) =>
      card.badgeVisible ||
      /\bis-(?:correct|incorrect|favourite)\b/.test(card.classes),
  )
let currentBrowser = undefined

try {
  for (const engine of engines) {
    currentBrowser = await { chromium, webkit }[engine].launch({
      headless: true,
    })
    const context = await currentBrowser.newContext({
      viewport: { width: 1280, height: 720 },
      reducedMotion: "no-preference",
    })
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())

      return url.hostname === "127.0.0.1" ? route.continue() : route.abort()
    })
    for (const name of selected) {
      const page = await context.newPage()
      const row = {
        engine,
        name,
        startedAt: new Date().toISOString(),
        snapshots: [],
        pageErrors: [],
        failedRequests: [],
        httpFailures: [],
      }
      receipt.cases.push(row)
      page.on("pageerror", (error) => row.pageErrors.push(String(error)))
      page.on("requestfailed", (request) =>
        row.failedRequests.push({
          url: new URL(request.url()).pathname,
          error: request.failure()?.errorText,
        }),
      )
      page.on("response", (response) => {
        if (response.status() >= 400) {
          row.httpFailures.push({
            url: new URL(response.url()).pathname,
            status: response.status(),
          })
        }
      })
      const call = (method, arg) =>
        page.evaluate(
          ({ method: qaMethod, arg: qaArg }) =>
            window.pausedLockQA[qaMethod](qaArg),
          {
            method,
            arg,
          },
        )

      try {
        await page.goto(`http://127.0.0.1:${receipt.port}`)
        await page.waitForFunction(
          () => Boolean(window.pausedLockQA),
          undefined,
          {
            timeout: 10000,
          },
        )

        if (name === "countdown") {
          const first = await call("countdown")
          row.snapshots.push({ kind: "paused-countdown", value: first })
          assert.equal(first.nativeScene, "countdown")
          assert.equal(clock(first).length, 0)
          await page.waitForTimeout(400)
          const later = (await call("snapshot")).current
          row.snapshots.push({ kind: "still-paused-countdown", value: later })
          assert.equal(later.nativeScene, "countdown")
          assert.equal(clock(later).length, 0)
          assert(
            later.animations.some(
              (animation) => animation.playState === "paused",
            ),
          )
        } else {
          const boundary = [
            "missing",
            "negative",
            "nan",
            "infinite",
            "preview",
          ].includes(name)
          await call("start", {
            quiz: name === "quiz",
            elapsedMs: name === "zero" ? 0 : 1125,
            authority: ["missing", "negative", "nan", "infinite"].includes(name)
              ? name
              : undefined,
            preview: name === "preview",
          })
          await page.waitForFunction(
            () => window.pausedLockQA.snapshot().current.pauseApplied,
            undefined,
            { timeout: 5000 },
          )
          const initial = await call("snapshot")
          row.snapshots.push({
            kind: "after-real-native-pause",
            value: initial,
          })
          assert.equal(initial.beforePause.nativeScene, "vote-locked")
          assert(
            initial.beforePause.animations.some(
              (animation) => animation.playState !== "finished",
            ),
            "Pause must intercept a genuine unfinished native lock effect",
          )
          assert(
            initial.current.plan.includes("lockVoting") &&
              initial.current.plan.includes("revealResults"),
          )

          if (boundary) {
            await page.waitForTimeout(400)
            const held = (await call("snapshot")).current
            row.snapshots.push({ kind: "unqualified-edge-held", value: held })
            assert.equal(held.nativeScene, "vote-locked")
            assert.equal(clock(held).length, 0)
            assert.equal(held.transitionSettled, false)
            assert(
              held.animations.some(
                (animation) => animation.playState === "paused",
              ),
            )
          } else {
            await page.waitForFunction(
              () => {
                const { current } = window.pausedLockQA.snapshot()
                const clocks = current.animations.filter(
                  (animation) => animation.id === "tadazz-result-clock",
                )

                return (
                  current.nativeScene === "survey-results" &&
                  clocks.length === 1 &&
                  clocks[0].playState === "paused"
                )
              },
              undefined,
              { timeout: 3000 },
            )
            const held = (await call("snapshot")).current
            row.snapshots.push({
              kind: "authoritative-results-held",
              value: held,
            })
            const expected = name === "zero" ? 0 : 1125
            assert(Math.abs(clock(held)[0].currentTime - expected) < 1)
            assert.equal(
              visibleVerdicts(held).length,
              0,
              "No early correct/favourite verdict",
            )
            assert.equal(
              held.cues.filter((cue) => cue.name === "scene:survey-results")
                .length,
              1,
            )
            assert.equal(
              held.cues.filter((cue) => cue.name === "top-pick-reveal").length,
              0,
            )
            await page.waitForTimeout(400)
            const frozen = (await call("snapshot")).current
            row.snapshots.push({ kind: "same-clock-after400ms", value: frozen })
            assert(Math.abs(clock(frozen)[0].currentTime - expected) < 1)
            assert.equal(visibleVerdicts(frozen).length, 0)
            await call("update", {
              paused: true,
              resultElapsedMs: expected,
              transportKey: "reconnected-synthetic-transport",
            })
            const repeated = (await call("snapshot")).current
            row.snapshots.push({
              kind: "repeated-paused-authority",
              value: repeated,
            })
            assert.equal(clock(repeated).length, 1)
            assert.equal(
              repeated.cues.filter((cue) => cue.name === "scene:survey-results")
                .length,
              1,
            )
            await call("resume")
            await page.waitForFunction(
              () =>
                window.pausedLockQA
                  .snapshot()
                  .current.cards.some((card) => card.badgeVisible),
              undefined,
              { timeout: 6000 },
            )
            const resumed = (await call("snapshot")).current
            row.snapshots.push({
              kind: "normal-resume-verdict",
              value: resumed,
            })
            assert.equal(
              resumed.cues.filter((cue) => cue.name === "scene:survey-results")
                .length,
              1,
            )
            assert.equal(
              resumed.cues.filter((cue) => cue.name === "top-pick-reveal")
                .length,
              name === "quiz" ? 1 : 0,
            )
            assert.equal(
              resumed.cards.filter((card) => card.badgeVisible).length,
              1,
            )
          }
        }

        assert.deepEqual(row.pageErrors, [])
        assert.deepEqual(row.failedRequests, [])
        row.status = "PASS"
      } catch (error) {
        row.status = "FAIL"
        row.error = String(error.stack ?? error)

        try {
          row.snapshots.push({ kind: "failure", value: await call("snapshot") })
        } catch {
          /* A missing failure snapshot must not replace the primary assertion error. */
        }

        await page
          .screenshot({
            path: path.join(out, `${engine}-${name}-failure.png`),
            fullPage: true,
          })
          .catch(() => undefined)
      } finally {
        row.completedAt = new Date().toISOString()
        await page.close()
        await writeFile(
          path.join(out, "receipt.json"),
          `${JSON.stringify(receipt, null, 2)}\n`,
        )
      }
    }
    await context.close()
    await currentBrowser.close()
    currentBrowser = undefined
  }
} finally {
  await currentBrowser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
  receipt.completedAt = new Date().toISOString()
  const after = Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        file,
        hash(await readFile(path.join(root, file))),
      ]),
    ),
  )
  receipt.sourceUnchanged =
    JSON.stringify(after) === JSON.stringify(sourceHashes)
  receipt.sourceHashesAfter = after
  receipt.build = await Promise.all(
    ["fixture.mjs", "fixture.css"].map(async (file) => ({
      file,
      bytes: (await stat(path.join(out, file))).size,
      sha256: hash(await readFile(path.join(out, file))),
    })),
  )
  receipt.counts = {
    passed: receipt.cases.filter((row) => row.status === "PASS").length,
    failed: receipt.cases.filter((row) => row.status === "FAIL").length,
  }
  await writeFile(
    path.join(out, "receipt.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  )
  console.log(
    JSON.stringify({
      out,
      source,
      counts: receipt.counts,
      sourceUnchanged: receipt.sourceUnchanged,
    }),
  )
}

if (receipt.counts.failed || !receipt.sourceUnchanged) {
  process.exitCode = 1
}
