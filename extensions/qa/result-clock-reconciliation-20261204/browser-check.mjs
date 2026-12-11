import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const colorBaseline = process.env.QA_COLOR_BASELINE === "1"
const engine = process.env.QA_BROWSER ?? "chromium",
  baseline = process.env.QA_BASELINE === "1",
  phasePrefix = baseline ? "before-" : "after-"
const out = path.join(
  root,
  ".presentation-themes-evidence",
  "result-clock-reconciliation",
  (colorBaseline ? "before-color-" : phasePrefix) + engine,
)
await mkdir(out, { recursive: true })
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
      setup(b) {
        b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
          path: path.resolve(a.resolveDir, a.path.slice(0, -7)),
          namespace: "inline-css",
        }))
        b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
          contents: await readFile(a.path, "utf8"),
          loader: "text",
        }))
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
const js = await readFile(path.join(out, "fixture.mjs")),
  css = await readFile(path.join(out, "fixture.css")),
  errors = [],
  missing = [],
  checks = [],
  observations = []
const publicRoot = path.join(root, "packages/web/public")
const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://localhost")

  if (u.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<html><head><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (u.pathname === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)

    return
  }

  if (u.pathname === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(css)

    return
  }

  if (u.pathname === "/favicon.ico") {
    res.writeHead(204)
    res.end()

    return
  }

  const f = path.resolve(publicRoot, decodeURIComponent(u.pathname).slice(1))

  if (!f.startsWith(publicRoot + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    const bytes = await readFile(f)
    res.writeHead(200, {
      "content-type":
        {
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".webp": "image/webp",
          ".woff2": "font/woff2",
        }[path.extname(f)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    missing.push(u.pathname)
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => {
  server.listen(0, "127.0.0.1", r)
})
let browser = undefined,
  failure = undefined

try {
  browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "webkit"
      ? { headless: true }
      : {
          headless: true,
          executablePath: "/opt/credit-monitor/browser/chrome",
          args: ["--no-sandbox"],
        },
  )
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  })
  page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.revealQA))
  const call = (method, ...args) =>
    page.evaluate(
      ({ method: fixtureMethod, args: fixtureArgs }) =>
        new Promise((resolve) => {
          resolve(window.revealQA[fixtureMethod](...fixtureArgs))
        }),
      { method, args },
    )
  const sample = () => call("sample")
  const hidden = (s) => {
    assert.deepEqual(s.correct, [])
    assert.notEqual(s.package, "correct")
    assert(s.badges.every((b) => b.hidden === "true" && b.visible === "hidden"))
    assert(s.labels.every((l) => !String(l).includes("Correct answer")))

    if (!colorBaseline) {
      assert.equal(
        new Set(s.cardStyles.map((card) => card.borderColor)).size,
        1,
      )
    }
  }
  await call("load", {
    theme: "family-mixup",
    version: "1.1.0",
    livePaused: false,
    resultElapsedMs: 0,
    package: true,
    elapsedMs: 0,
    paused: false,
    transportKey: "connection-a",
  })
  await page.waitForFunction(
    () =>
      window.revealQA.sample().correct.length === 1 &&
      window.revealQA.sample().package === "correct",
    {},
    { timeout: 6000 },
  )
  const locallyAhead = await sample()
  await call("patch", {
    livePaused: true,
    resultElapsedMs: 1135,
    paused: true,
    elapsedMs: 1135,
  })
  const authoritativePause = await sample()
  observations.push({
    test: "delayed authoritative pause after local reveal",
    locallyAhead,
    authoritativePause,
  })

  if (colorBaseline) {
    hidden(authoritativePause)
    assert(
      new Set(authoritativePause.cardStyles.map((s) => s.borderColor)).size > 1,
    )
    assert(
      authoritativePause.cardStyles.some((s) =>
        s.transitions.some(
          (t) =>
            t.property.startsWith("border-") &&
            t.property.endsWith("color") &&
            t.playState === "paused",
        ),
      ),
    )
    checks.push(
      "REPRODUCED: paused CSS border transition retains the old correct-answer color after semantic concealment",
    )
    await page.screenshot({
      path: path.join(out, "paused-border-transition.png"),
    })
  } else if (baseline) {
    assert.deepEqual(authoritativePause.correct, ["2"])
    assert.equal(authoritativePause.package, "correct")
    checks.push(
      "REPRODUCED: both existing clocks retain local correctness after an authoritative pause at 1135 ms",
    )
    await page.screenshot({
      path: path.join(out, "paused-with-incorrectly-visible-answer.png"),
    })
  } else {
    hidden(authoritativePause)
    assert.equal(Math.round(authoritativePause.packageElapsed), 1135)
    assert(Math.abs(authoritativePause.nativeClock.currentTime - 1135) < 2)
    const beforeCues = authoritativePause.cues.length
    await page.waitForTimeout(3200)
    const held = await sample()
    hidden(held)
    assert.equal(held.packageElapsed, 1135)
    assert(Math.abs(held.nativeClock.currentTime - 1135) < 0.01)
    assert.equal(held.cues.length, beforeCues)
    checks.push(
      "delayed authoritative pause rewinds percentages, native accent, badges and aria before paint and holds both clocks for 3.2 real seconds",
    )
    await page.screenshot({
      path: path.join(out, "paused-at-server-time.png"),
    })
    await call("patch", {
      livePaused: false,
      resultElapsedMs: 1135,
      paused: false,
      elapsedMs: 1135,
    })
    await page.waitForFunction(
      () =>
        window.revealQA.sample().correct.length === 1 &&
        window.revealQA.sample().package === "correct",
      {},
      { timeout: 3000 },
    )
    checks.push(
      "resume starts from the server's remaining interval and both clocks cross the 3000 ms milestone",
    )
    const beforeReconnect = await sample()
    await call("patch", {
      transportKey: "connection-b",
      resultElapsedMs: 600,
      elapsedMs: 600,
    })
    const reconnected = await sample()
    hidden(reconnected)
    assert(
      reconnected.packageElapsed >= 600 && reconnected.packageElapsed < 1000,
    )
    assert(
      reconnected.nativeClock.currentTime >= 600 &&
        reconnected.nativeClock.currentTime < 1000,
    )
    assert.equal(reconnected.cues.length, beforeReconnect.cues.length)
    checks.push(
      "same semantic result with a new transport connection seeks silently without replaying scene or result cues",
    )
    await call("patch", {
      livePaused: true,
      resultElapsedMs: 2999,
      paused: true,
      elapsedMs: 2999,
    })
    hidden(await sample())
    await call("patch", { resultElapsedMs: 3000, elapsedMs: 3000 })
    const milestone = await sample()
    assert.deepEqual(milestone.correct, ["2"])
    assert.equal(milestone.package, "correct")
    checks.push("later authoritative paused samples obey 2999/3000 ms exactly")
    await call("patch", { packageActive: false })
    assert.equal((await sample()).package, undefined)
    await call("patch", { packageActive: true, elapsedMs: 0, paused: true })
    assert.equal((await sample()).package, "pending")
    checks.push(
      "deactivation discards the old package stopwatch before same-identity activation",
    )
    for (const reduced of [false, true]) {
      await call("load", {
        theme: "family-mixup",
        version: "1.1.0",
        reduced,
        livePaused: true,
        resultElapsedMs: 3000,
        package: true,
        elapsedMs: 3000,
        paused: true,
        transportKey: "reconnect",
      })
      assert.deepEqual((await sample()).correct, ["2"])
      await call("patch", { resultElapsedMs: 1200, elapsedMs: 1200 })
      hidden(await sample())
      checks.push(
        `authoritative paused correction restores the embargo with reducedMotion=${
          reduced
        }`,
      )
    }
    await call("unmount")
    assert.equal(await page.locator(".tzv4-stage").count(), 0)
    assert.deepEqual(errors, [])
    assert.deepEqual(missing, [])
  }
} catch (e) {
  failure = String(e.stack ?? e)
} finally {
  await browser?.close()
  await new Promise((r) => {
    server.close(r)
  })
}

const sourcePaths = [
  "extensions/src/presentation/package-runtime/reveal-clock.ts",
  "extensions/src/presentation/package-runtime/use-package-reveal.ts",
  "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
  "extensions/src/presentation/tadazz-v4/motion.ts",
]
const sourceHashes = Object.fromEntries(
  await Promise.all(
    sourcePaths.map(async (p) => [
      p,
      createHash("sha256")
        .update(await readFile(path.join(root, p)))
        .digest("hex"),
    ]),
  ),
)
const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  engine,
  baseline,
  colorBaseline,
  head: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  sourceHashes,
  fixtureSha256: createHash("sha256").update(js).digest("hex"),
  checks,
  observations,
  errors,
  missing,
  failure,
}
await writeFile(
  path.join(out, "receipt.json"),
  JSON.stringify(receipt, null, 2),
)
console.log(
  JSON.stringify({
    engine,
    baseline,
    status: receipt.status,
    checks: checks.length,
    failure,
  }),
)

if (failure) {
  process.exitCode = 1
}
