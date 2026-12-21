import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const evidence = path.join(root, ".multi-theme-evidence/browser")
await mkdir(evidence, { recursive: true })
const runtimeDir = path.join(root, "extensions/dist/application-preview")
const pin = JSON.parse(
  await readFile(
    path.join(
      root,
      "extensions/src/core/show-library/application-preview-build.json",
    ),
    "utf8",
  ),
)
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
for (const item of pin.files) {
  assert.equal(
    sha(await readFile(path.join(runtimeDir, item.name))),
    item.sha256,
  )
}
await build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.ts")],
  outfile: path.join(evidence, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
  },
  external: ["/renderer.mjs"],
  define: { "process.env.NODE_ENV": '"production"' },
})
const js = await readFile(path.join(evidence, "fixture.mjs"))
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const requests = []
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")

  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#111"><div id="surface" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (url.pathname === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)

    return
  }

  const allowedRuntime = ["/renderer.mjs", "/renderer.css"].includes(
    url.pathname,
  )
  const base = allowedRuntime
    ? runtimeDir
    : path.join(root, "packages/web/public")
  const file = path.resolve(base, `.${decodeURIComponent(url.pathname)}`)

  if (!file.startsWith(base + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    const bytes = await readFile(file)
    res.writeHead(200, {
      "content-type": mime[path.extname(file)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    requests.push({ path: url.pathname, status: 404 })
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const url = `http://127.0.0.1:${server.address().port}`
let browser = undefined
const errors = [],
  checks = [],
  screenshots = []
const record = (text) => checks.push(text)
let failure = undefined

try {
  browser = await chromium.launch({
    executablePath:
      process.env.TADAZZ_QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    reducedMotion: "reduce",
  })
  page.setDefaultTimeout(15000)
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto(url)
  await page.waitForFunction(() => Boolean(window.mixedQA))
  const cases = [
    ["Q0", "voting", "tadazz-classic"],
    ["ROUND2", "transition", "family-mixup"],
    ["Q1", "voting", "family-mixup"],
    ["Q2", "voting", "royal-quiz"],
    ["Q3", "results", "family-mixup"],
    ["Q4", "voting", "tadazz-classic"],
    ["Q1", "voting", "family-mixup"],
    ["Q0", "voting", "tadazz-classic"],
  ]
  for (const role of ["manager", "player"]) {
    if (role === "player") {
      await page.setViewportSize({ width: 390, height: 844 })
    }

    for (const [key, phase, theme] of cases) {
      const result = await page.evaluate(
        ({ key: authoredKey, phase: chapterPhase, role: previewRole }) =>
          window.mixedQA.seek(
            authoredKey,
            chapterPhase,
            previewRole,
            previewRole === "player" ? "he" : "en",
          ),
        { key, phase, role },
      )
      assert.equal(result.unavailable, 0)
      const surface = page.locator("[data-preview-theme]").first()
      await surface.waitFor({ state: "visible" })
      assert.equal(await surface.getAttribute("data-preview-theme"), theme)
      await page
        .locator('[data-preview-ready="true"]')
        .first()
        .waitFor({ state: "visible" })

      if (phase === "voting") {
        await page
          .getByText("First answer", { exact: true })
          .first()
          .waitFor({ state: "visible" })
      }

      const file = `${role}-${checks.length}-${theme}.png`
      await page.screenshot({ path: path.join(evidence, file) })
      screenshots.push({
        name: file,
        sha256: sha(await readFile(path.join(evidence, file))),
      })
      record(`${role}: ${key} / ${phase} -> ${theme}`)
    }
  }
  assert.deepEqual(await page.evaluate(() => window.mixedQA.status()), {
    unavailable: 0,
  })
  assert.deepEqual(errors, [])
  await page.evaluate(() => window.mixedQA.dispose())
} catch (e) {
  failure = String(e?.stack ?? e)
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  scope:
    "Isolated compiled native preview, manager desktop and player portrait; one mounted show; not a live production room.",
  renderer: pin.files,
  checks,
  errors,
  missingAssets: requests,
  screenshots,
  ...(failure ? { failure } : {}),
}
await writeFile(
  path.join(evidence, "browser-results.json"),
  `${JSON.stringify(receipt, null, 2)}\n`,
)
console.log(JSON.stringify(receipt, null, 2))

if (failure) {
  process.exitCode = 1
}
