import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
// BEGIN additive full-card paint import
import {
  FULL_CARD_PAINT_SCHEMA,
  fullCardPaintIsPresented,
} from "./paint-observation.ts"
// END additive full-card paint import
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const baseline = process.env.QA_BASELINE === "1",
  engine = process.env.QA_BROWSER ?? "chromium",
  label = process.env.QA_LABEL ?? `${baseline ? "before" : "after"}-${engine}`
const out = path.join(root, ".full-card-result-evidence", label)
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

let browser = undefined

try {
  browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "webkit"
      ? { headless: true }
      : {
          executablePath:
            process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
          headless: true,
          args: ["--no-sandbox"],
        },
  )
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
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
  const catalog = await page.evaluate(() => window.revealQA.catalog)
  const native = catalog.filter((t) =>
    ["tadazz-original-stage", "tadazz-classic-stage"].includes(t.renderer),
  )
  const themes = process.env.QA_THEME
    ? native.filter((t) => t.id === process.env.QA_THEME)
    : native
  assert(themes.length)
  const near = (a, b, margin = 0.015) => Math.abs(a - b) <= margin
  async function sampleAt(theme, ms, opts = {}) {
    await call("load", {
      theme: theme.id,
      version: theme.version,
      livePaused: true,
      resultElapsedMs: ms,
      ...opts,
    })

    return await call("sample")
  }
  function verify(theme, sample, { ms, opts = {} }) {
    // BEGIN additive full-card paint admission
    observations.push({
      theme: theme.id,
      version: theme.version,
      ms,
      options: opts,
      sampledAt: sample.at,
      stagePaint: sample.stagePaint,
      cards: sample.cards.map((card) => ({
        index: card.index,
        width: card.width,
        height: card.height,
        containerWidth: card.containerWidth,
        containerHeight: card.containerHeight,
        paint: card.paint,
      })),
    })
    assert(
      fullCardPaintIsPresented(sample, opts.showPercentages !== false),
      JSON.stringify({
        test: "positive composed full-card paint",
        theme,
        ms,
        opts,
        sample,
      }),
    )
    // END additive full-card paint admission
    const counts = opts.counts ?? [20, 10, 60, 10]
    const solutions = opts.survey ? [] : (opts.solutions ?? [2])
    const { cards } = sample
    assert.equal(
      cards.length,
      counts.length,
      JSON.stringify({ theme, ms, opts, cards }),
    )
    const p = Math.min(1, ms / 3000)
    cards.forEach((c, i) => {
      assert(
        c.height >= c.containerHeight * 0.93 &&
          c.width >= c.containerWidth * 0.93,
        JSON.stringify({ test: "full-card geometry", theme, ms, c }),
      )
      assert.equal(c.stacking, "-1")
      assert(
        near(c.progress, (counts[i] * p) / 100),
        JSON.stringify({
          test: "fill progress",
          theme,
          ms,
          c,
          expected: (counts[i] * p) / 100,
        }),
      )

      if (opts.showPercentages !== false) {
        assert.equal(c.labelVisible, true)
        assert(
          Math.abs(parseInt(c.percentage, 10) - Math.round(counts[i] * p)) <= 1,
          JSON.stringify({ test: "digits", theme, ms, c }),
        )
      } else {
        assert(
          !c.labelVisible,
          JSON.stringify({ test: "hidden digits", theme, c }),
        )
      }

      assert.equal(
        c.correct,
        !opts.survey && ms >= 3000 && solutions.includes(i),
      )
      assert.equal(
        c.incorrect,
        !opts.survey && ms >= 3000 && !solutions.includes(i),
      )

      if (c.correct) {
        assert.equal(c.accent, "#168442")
      } else if (c.incorrect) {
        assert.equal(c.accent, "#cb303a")
      } else {
        assert(!["#168442", "#cb303a"].includes(c.accent))
      }
    })

    if (ms < 3000) {
      assert(
        sample.badges.every(
          (b) => b.hidden === "true" && b.visible === "hidden",
        ),
      )
    }
  }
  for (const theme of themes) {
    for (const ms of [0, 1500, 2999, 3000, 5000]) {
      const result = await sampleAt(theme, ms)
      verify(theme, result, { ms })
      checks.push({ theme: theme.id, version: theme.version, ms, case: "quiz" })
    }
    for (const [ms, opts] of [
      [1500, { imageAnswers: true }],
      [5000, { imageAnswers: true }],
      [1500, { photo: true }],
      [5000, { photo: true }],
    ]) {
      verify(theme, await sampleAt(theme, ms, opts), { ms, opts })
      checks.push({
        theme: theme.id,
        version: theme.version,
        ms,
        case: JSON.stringify(opts),
      })
    }
    console.log("PASS native", theme.id, theme.version)
  }
  const selected = themes.filter((t) =>
    ["tadazz-classic", "family-mixup", "royal-quiz", "the-big-12"].includes(
      t.id,
    ),
  )
  for (const theme of selected) {
    for (const [ms, opts] of [
      [1500, { photo: true }],
      [3000, { photo: true }],
      [5000, { counts: [0, 100, 0, 0], solutions: [1, 2] }],
      [1500, { showPercentages: false }],
      [5000, { survey: true }],
    ]) {
      const result = await sampleAt(theme, ms, opts)
      verify(theme, result, { ms, opts })
      checks.push({
        theme: theme.id,
        version: theme.version,
        ms,
        case: JSON.stringify(opts),
      })
    }
    for (const [ms, opts] of [
      [5000, { counts: [0, 100], solutions: [0] }],
      [
        5000,
        { counts: [5, 15, 25, 30, 25], solutions: [2, 4], imageAnswers: true },
      ],
    ]) {
      verify(theme, await sampleAt(theme, ms, opts), { ms, opts })
      checks.push({
        theme: theme.id,
        version: theme.version,
        ms,
        case: JSON.stringify(opts),
      })
    }
    await sampleAt(theme, 5000)
    await page.screenshot({
      path: path.join(out, `${theme.id}-${theme.version}.png`),
    })
    await sampleAt(theme, 5000, { photo: true })
    await page.screenshot({
      path: path.join(out, `${theme.id}-${theme.version}-photo.png`),
    })
    await sampleAt(theme, 5000, { imageAnswers: true })
    await page.screenshot({
      path: path.join(out, `${theme.id}-${theme.version}-images.png`),
    })
    console.log("PASS edges", theme.id, theme.version)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(
    JSON.stringify({
      status: "PASS",
      themes: themes.length,
      checks: checks.length,
      errors: errors.length,
      missing: missing.length,
    }),
  )
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  // BEGIN additive full-card paint receipt
  try {
    await writeFile(
      path.join(out, "paint-observations.json"),
      JSON.stringify(
        { schema: FULL_CARD_PAINT_SCHEMA, engine, observations },
        null,
        2,
      ),
    )
  } catch (error) {
    console.error("Full-card paint evidence could not be retained", error)
    process.exitCode = 1
  }

  // END additive full-card paint receipt
  await writeFile(
    path.join(out, "receipt.json"),
    JSON.stringify(
      { checks, errors, missing, status: process.exitCode ? "FAIL" : "PASS" },
      null,
      2,
    ),
  )
  await browser?.close()
  server.close()
}
