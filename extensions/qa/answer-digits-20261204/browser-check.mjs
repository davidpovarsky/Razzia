import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const evidence = path.join(root, ".wave-digits-evidence/browser")
await mkdir(evidence, { recursive: true })
const sha = (value) => createHash("sha256").update(value).digest("hex")
const inlineCss = {
  name: "inline-source-css",
  setup(b) {
    b.onLoad({ filter: /\.css\?inline$/ }, async ({ path: filename }) => ({
      contents: await readFile(filename.slice(0, -7), "utf8"),
      loader: "text",
    }))
  },
}
await build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.tsx")],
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
  plugins: [inlineCss],
  external: ["/tadazz-show/*", "/fonts/*"],
  loader: {
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const builtJs = await readFile(path.join(evidence, "fixture.mjs"))
const builtCss = await readFile(path.join(evidence, "fixture.css"))
const publicRoot =
  "/mnt/development/projects/tadazz-calm-interims-20261203/packages/web/public"
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const missing = []
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")

  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111;color:white"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (url.pathname === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(builtJs)

    return
  }

  if (url.pathname === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(builtCss)

    return
  }

  const filename = path.resolve(
    publicRoot,
    "." + decodeURIComponent(url.pathname),
  )

  if (!filename.startsWith(publicRoot + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    const bytes = await readFile(filename)
    res.writeHead(200, {
      "content-type":
        mime[path.extname(filename)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    missing.push(url.pathname)
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
let browser = undefined,
  failure = undefined
const checks = [],
  screenshots = [],
  errors = []
const record = (text) => checks.push(text)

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
  page.setDefaultTimeout(10000)
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto("http://127.0.0.1:" + server.address().port)
  await page.waitForFunction(() => Boolean(window.answerDigits))
  const load = (mode, result = false, count = 4) =>
    page.evaluate(
      ([qaMode, qaResult, qaCount]) =>
        window.answerDigits.load(qaMode, qaResult, qaCount),
      [mode, result, count],
    )
  const capture = async (name) => {
    const filename = name + ".png"
    await page.screenshot({ path: path.join(evidence, filename) })
    const bytes = await readFile(path.join(evidence, filename))
    screenshots.push({
      name: filename,
      bytes: bytes.length,
      sha256: sha(bytes),
    })
  }
  for (const mode of [
    "v4-photo",
    "v4-cards",
    "motion",
    "razzia",
    "razzia-photo",
  ]) {
    const { answers } = await load(mode)
    const cards = mode.startsWith("razzia")
      ? page.locator("#root button")
      : page.locator("#root [data-index]")
    assert.equal(await cards.count(), 4)
    for (let i = 0; i < 4; i += 1) {
      const card = cards.nth(i)
      await card.waitFor({ state: "visible" })

      if (mode !== "razzia") {
        assert.match(
          await card.getAttribute("aria-label"),
          new RegExp("^" + (i + 1) + "(?: |:)"),
        )
      } else {
        assert.match(await card.innerText(), new RegExp(String(i + 1)))
      }

      if (mode === "v4-photo") {
        assert.equal(
          await card.locator(".photo-choice-label").innerText(),
          String(i + 1),
        )
      }

      await card.click()
      const sent = await page.evaluate(() =>
        window.answerDigits.selections().at(-1),
      )
      assert.deepEqual(sent, { mode, indices: [i] })
    }
    record(
      mode +
        ": four numeric answer controls retain zero-based click payloads 0–3",
    )
    await capture(mode + "-voting")
    await load(mode, true)
    const resultCards = mode.startsWith("razzia")
      ? page.locator("#root button")
      : page.locator("#root [data-index]")
    for (let i = 0; i < 4; i += 1) {
      assert.equal(await resultCards.nth(i).isDisabled(), true)
    }

    if (mode === "v4-photo") {
      for (let i = 0; i < 4; i += 1) {
        assert.equal(
          await resultCards.nth(i).locator(".photo-choice-label").innerText(),
          String(i + 1),
        )
      }
    }

    record(
      mode +
        ": locked/result view does not gain voting authority; photo labels remain numeric",
    )
  }
  await load("razzia-prepared")
  assert.deepEqual(
    (await page.locator("#root span").allTextContents()).map((x) => x.trim()),
    ["1", "2", "3", "4"],
  )
  const expectedColors = [1, 2, 3, 4, 5].map(
    (n) =>
      "bg-[var(--color-answer-" + n + ")] text-answer-" + n + "-foreground",
  )
  assert.deepEqual(await page.evaluate(() => window.answerDigits.styles()), {
    colors: expectedColors,
    labels: ["1", "2", "3", "4", "5"],
  })
  for (let i = 0; i < 4; i += 1) {
    assert.equal(
      await page
        .locator("#root span")
        .nth(i)
        .evaluate(
          (el, n) =>
            el.parentElement.classList.contains(
              "bg-[var(--color-answer-" + n + ")]",
            ),
          i + 1,
        ),
      true,
    )
  }
  record(
    "original Razzia prepared view retains digits 1–4 and every original color class",
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await load("v4-photo", false, 5)
  assert.deepEqual(
    await page.locator(".photo-choice-label").allTextContents(),
    ["1", "2", "3", "4", "5"],
  )
  for (let i = 0; i < 5; i += 1) {
    const card = page.locator("#root [data-index]").nth(i)
    const box = await card.boundingBox()
    assert.ok(
      box &&
        box.width > 0 &&
        box.height > 0 &&
        box.x >= -1 &&
        box.x + box.width <= 391,
    )
  }
  await capture("v4-photo-portrait-five")
  record(
    "portrait photo question preserves numeric labels for the current five-answer engine capacity",
  )
  assert.deepEqual(errors, [])
  record("no browser runtime exceptions")
} catch (error) {
  failure = String(error?.stack ?? error)
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

const sourcePaths = [
  "extensions/src/presentation/tadazz-v4/components.tsx",
  "extensions/src/presentation/tadazz-show/TadazzStage.tsx",
  "packages/web/src/features/game/utils/answer-style.ts",
  "packages/web/src/features/game/components/PhotoCardGrid.tsx",
  "packages/web/src/features/questions/single/components/SingleAnswers.tsx",
  "packages/web/src/features/game/components/PreparedAnswers.tsx",
]
const files = []
for (const filename of sourcePaths) {
  const bytes = await readFile(path.join(root, filename))
  files.push({ path: filename, bytes: bytes.length, sha256: sha(bytes) })
}
const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  sourceBase: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  scope:
    "Actual first-party V4 photo/card stage, legacy motion stage, original Razzia answer/prepared components, and shared PhotoCardGrid. Local synthetic data; not production, server scoring or PSTN acceptance. Original style classes are asserted unchanged; no claim of complete Razzia visual styling from this isolated harness.",
  browser: "/opt/credit-monitor/browser/chrome",
  bundles: [
    { name: "fixture.mjs", sha256: sha(builtJs) },
    { name: "fixture.css", sha256: sha(builtCss) },
  ],
  files,
  checks,
  errors,
  missingAssets: missing,
  screenshots,
  ...(failure ? { failure } : {}),
}
await writeFile(
  path.join(here, "browser-results.json"),
  JSON.stringify(receipt, null, 2) + "\n",
)
console.log(JSON.stringify(receipt, null, 2))

if (failure) {
  process.exitCode = 1
}
