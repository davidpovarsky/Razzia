import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile, stat } from "node:fs/promises"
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
  label = process.env.QA_LABEL ?? (baseline ? "before" : "after") + "-" + engine
const out = path.join(root, ".answer-entrance-evidence", label)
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
  await page.goto("http://127.0.0.1:" + server.address().port)
  await page.waitForFunction(() => !!window.entranceQA)
  const call = (method, ...args) =>
    page.evaluate(
      async ({ method: qaMethod, args: qaArgs }) =>
        window.entranceQA[qaMethod](...qaArgs),
      { method, args },
    )
  const catalog = await page.evaluate(() => window.entranceQA.catalog)
  const themes = catalog.filter(
    (t) =>
      t.renderer !== "tadazz-sandbox-stage" &&
      (!process.env.QA_THEME || t.id === process.env.QA_THEME),
  )
  const specs = {
    "cascade-drop": [1000, 620],
    "magnetic-flip": [840, 380],
    "snap-build": [1100, 460],
  }
  async function verify(theme, config) {
    const result = await call("load", { ...theme, ...config })
    const preset = config.preset ?? "cascade-drop"
    assert.equal(result.preset, preset)
    assert.equal(
      result.cards.length,
      config.count,
      JSON.stringify({ theme, config, result }),
    )
    const tracks = result.tracks.filter((t) => t.card)
    assert.equal(
      tracks.length,
      config.reduced ? 0 : config.count,
      JSON.stringify({ theme, config, tracks }),
    )

    if (!config.reduced) {
      const [duration, stagger] = specs[preset]
      assert.deepEqual(
        tracks.map((t) => t.delay - tracks[0].delay),
        Array.from({ length: config.count }, (_, i) => i * stagger),
      )
      assert(
        tracks.every(
          (t) => t.duration === duration && Number(t.frames[0].opacity) === 0,
        ),
      )
      assert(
        result.cards.every((c) => c.opacity < 0.01),
        JSON.stringify({ theme, config, result }),
      )
      const intermediate = await call(
        "seek",
        tracks[0].delay + Math.min(stagger - 30, 250),
      )
      assert(
        intermediate[0].opacity > 0.01 && intermediate.at(-1).opacity < 0.01,
        JSON.stringify({ theme, config, intermediate }),
      )
    }

    const final = await call("seek", 10000)
    assert(
      final.every(
        (c) => c.opacity > 0.9 && c.geometry[0] > 0 && c.geometry[1] > 0,
      ),
      JSON.stringify({ theme, config, final }),
    )
    assert.deepEqual(
      final.map((c) => c.geometry),
      result.cards.map((c) => c.geometry),
    )

    if (theme.id !== "razzia-original") {
      assert.equal(await call("continue"), 0)
    }

    checks.push({ theme: theme.id, version: theme.version, ...config, preset })
  }
  for (const theme of themes) {
    for (const preset of Object.keys(specs)) {
      await verify(theme, { preset, count: 4 })
    }
    console.log("PASS", theme.id, theme.version)
  }
  for (const theme of themes.filter((t) =>
    [
      "family-mixup",
      "royal-quiz",
      "tadazz-classic",
      "school-files",
      "razzia-original",
    ].includes(t.id),
  )) {
    for (const preset of Object.keys(specs)) {
      for (const count of [2, 3, 5]) {
        await verify(theme, {
          preset,
          count,
          images: true,
          photo: theme.id !== "razzia-original" && count === 3,
        })
      }
      await verify(theme, { preset, count: 4, reduced: true })
    }

    if (theme.id === "family-mixup") {
      await verify(theme, { count: 4 })
    }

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
