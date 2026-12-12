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
const baseline = process.env.QA_BASELINE === "1",
  engine = process.env.QA_BROWSER ?? "chromium",
  label = process.env.QA_LABEL ?? `${baseline ? "before" : "after"}-${engine}`
const out = path.join(root, ".presentation-themes-evidence", label)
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
  minify: false,
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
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
  missing = [],
  errors = [],
  observations = [],
  checks = []
const publicRoot = path.join(root, "packages/web/public")
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://localhost")

  if (u.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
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
    res.writeHead(200, {
      "content-type": mime[path.extname(f)] ?? "application/octet-stream",
    })
    res.end(await readFile(f))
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
          executablePath:
            process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
          args: ["--no-sandbox"],
        },
  )
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    reducedMotion: "no-preference",
  })
  page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.revealQA))
  const call = async (method, ...args) => {
    console.log(
      JSON.stringify({
        checkpoint: method,
        args,
        at: new Date().toISOString(),
      }),
    )
    let timeout = undefined

    try {
      return await Promise.race([
        page.evaluate(
          ({ method: fixtureMethod, args: fixtureArgs }) =>
            new Promise((resolve) => {
              resolve(window.revealQA[fixtureMethod](...fixtureArgs))
            }),
          { method, args },
        ),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () =>
              reject(
                new Error(
                  `QA operation timed out: ${method} ${JSON.stringify(args)}`,
                ),
              ),
            20000,
          )
        }),
      ])
    } finally {
      clearTimeout(timeout)
    }
  }
  const sample = () => call("sample")
  const catalog = await page.evaluate(() => window.revealQA.catalog)
  await writeFile(
    path.join(out, "catalog.json"),
    JSON.stringify(catalog, null, 2),
  )
  await call("load", {
    theme: "family-mixup",
    version: "1.1.0",
    reduced: true,
    package: true,
    startedAt: Date.now(),
    ...(baseline
      ? {}
      : { livePaused: true, resultElapsedMs: 0, paused: true, elapsedMs: 0 }),
  })
  const initial = await sample()
  observations.push({ test: "reduced-motion initial", initial })

  if (baseline) {
    assert(
      initial.correct.length > 0,
      "expected early correctness reproduction",
    )
    assert.equal(initial.package, "correct")
    checks.push(
      "REPRODUCED: native and package reduced-motion reveal correctness immediately",
    )
    await page.screenshot({ path: path.join(out, "early-correctness.png") })
  } else {
    assert.deepEqual(initial.correct, [])
    assert.notEqual(initial.package, "correct")
    assert.equal(
      initial.cues.some((x) => x.name === "top-pick-reveal"),
      false,
    )
    checks.push(
      "reduced motion keeps initial correctness, badge, aria and cue embargo",
    )
    const hidden = (s) => {
      assert.deepEqual(s.correct, [])
      assert(
        s.badges.every((b) => b.hidden === "true" && b.visible === "hidden"),
      )
      assert(s.labels.every((l) => !String(l).includes("Correct answer")))
      assert(!s.cues.some((c) => c.name === "top-pick-reveal"))
    }
    hidden(initial)
    await call("patch", { livePaused: false, paused: false })
    await page.waitForFunction(
      () => window.revealQA.sample().correct.length === 1,
      {},
      { timeout: 4500 },
    )
    const reducedDone = await sample()
    assert.equal(reducedDone.package, "correct")
    assert.equal(reducedDone.completed.length, 0)
    checks.push(
      "reduced native and package clocks advance to correctness after three real seconds without premature completion",
    )
    await page.waitForFunction(
      () => window.revealQA.sample().completed.length === 1,
      {},
      { timeout: 3000 },
    )
    checks.push("reduced-motion quiz keeps the full five-second scene duration")
    const nativeThemes = catalog.filter(
      (t) =>
        ["tadazz-original-stage", "tadazz-classic-stage"].includes(
          t.renderer,
        ) &&
        (!process.env.QA_THEME || t.id === process.env.QA_THEME),
    )
    for (const theme of nativeThemes) {
      for (const reduced of [false, true]) {
        await call("load", {
          theme: theme.id,
          version: theme.version,
          reduced,
          livePaused: true,
          resultElapsedMs: 0,
        })
        await call("seek", 1500)
        const middle = await sample()
        hidden(middle)

        if (!reduced) {
          assert.deepEqual(middle.percentages, ["10%", "5%", "30%", "5%"])
        }

        await call("seek", 2999)
        hidden(await sample())
        await call("seek", 3000)
        const correct = await sample()
        assert.deepEqual(correct.correct, ["2"])
        assert.equal(
          correct.badges.filter((b) => b.hidden === "false").length,
          1,
        )
        assert.equal(
          correct.cues.filter((c) => c.name === "top-pick-reveal").length,
          1,
        )
        await call("seek", 5000)
        assert.deepEqual((await sample()).percentages, [
          "20%",
          "10%",
          "60%",
          "10%",
        ])
        observations.push({
          test: "theme-milestones",
          theme,
          reduced,
          middle,
          correct,
        })
        checks.push(
          `${theme.id}@${theme.version} / reduced=${
            reduced
          }: 1500,2999,3000,5000 ms, correct badge, aria and cue`,
        )
      }
    }
    for (const reduced of [false, true]) {
      await call("load", {
        theme: "family-mixup",
        version: "1.1.0",
        reduced,
        livePaused: true,
        resultElapsedMs: 0,
        survey: true,
      })
      await call("seek", 3000)
      const s = await sample()
      assert.deepEqual(s.correct, [])
      assert(s.badges.filter((b) => b.hidden === "false").length === 1)
      assert(!s.cues.some((c) => c.name === "top-pick-reveal"))
      checks.push(
        `survey percentages and favourite without correctness, reduced=${
          reduced
        }`,
      )
    }
    await call("load", {
      theme: "family-mixup",
      version: "1.1.0",
      resultElapsedMs: 1500,
      livePaused: true,
      package: true,
      elapsedMs: 1500,
      paused: true,
    })
    hidden(await sample())
    await page.waitForTimeout(1700)
    const pausedStart = await sample()
    hidden(pausedStart)
    assert.deepEqual(pausedStart.percentages, ["10%", "5%", "30%", "5%"])
    assert.equal(pausedStart.package, "audience")
    await call("patch", { livePaused: false, paused: false })
    await page.waitForFunction(
      () => window.revealQA.sample().correct.length === 1,
      {},
      { timeout: 2500 },
    )
    assert.equal((await sample()).package, "correct")
    checks.push(
      "paused reconnect at 1500 ms freezes all information; resume reveals at the remaining milestone",
    )
    await call("load", {
      theme: "family-mixup",
      version: "1.1.0",
      resultElapsedMs: 4200,
      livePaused: true,
    })
    const late = await sample()
    assert.deepEqual(late.correct, ["2"])
    assert(!late.cues.some((c) => c.name === "top-pick-reveal"))
    assert.deepEqual(late.percentages, ["20%", "10%", "60%", "10%"])
    checks.push(
      "late paused reconstruction seeks directly without replaying a verdict sound",
    )
    await call("load", { theme: "family-mixup", version: "1.1.0" })
    await page.waitForTimeout(900)
    await call("pause")
    const held = await sample()
    hidden(held)
    await page.waitForTimeout(2200)
    hidden(await sample())
    await call("resume")
    await page.waitForFunction(
      () => window.revealQA.sample().correct.length === 1,
      {},
      { timeout: 3000 },
    )
    await page.waitForTimeout(600)
    const accent = await page.locator('[data-v4-choice="2"]').evaluate((n) => ({
      transform: getComputedStyle(n).transform,
      z: getComputedStyle(n).zIndex,
    }))
    assert.equal(accent.z, "40")
    assert.match(accent.transform, /1\.14/)
    observations.push({
      test: "real-time Family after pause",
      accent,
      sample: await sample(),
    })
    await page.screenshot({ path: path.join(out, "family-reveal-active.png") })
    await page.waitForFunction(
      () => window.revealQA.sample().completed.length === 1,
      {},
      { timeout: 2500 },
    )
    assert.equal(
      await page
        .locator('[data-v4-choice="2"]')
        .evaluate((n) => getComputedStyle(n).transform),
      "none",
    )
    checks.push(
      "Family real-time accent grows above neighbours for two seconds, paused time excluded, then returns to baseline",
    )
    await call("load", { theme: "family-mixup", version: "1.1.0" })
    await call("skip")
    assert.deepEqual((await sample()).correct, ["2"])
    await call("load", { theme: "family-mixup", version: "1.1.0" })
    hidden(await sample())
    await call("unmount")
    await page.waitForTimeout(400)
    assert.equal(await page.locator(".tzv4-stage").count(), 0)
    assert.equal(
      (await sample()).cues.some((c) => c.name === "top-pick-reveal"),
      false,
    )
    checks.push(
      "skip settles, replay resets the embargo, and unmount cancels all old effects",
    )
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

const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  baseline,
  engine,
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  jsSha256: createHash("sha256").update(js).digest("hex"),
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
console.log(JSON.stringify(receipt))

if (failure) {
  process.exitCode = 1
}
