import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile, stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const evidence = path.join(root, ".wave-preview-evidence/browser")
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
  const file = path.resolve(base, "." + decodeURIComponent(url.pathname))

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
const url = "http://127.0.0.1:" + server.address().port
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
  await page.waitForFunction(() => Boolean(window.nativeParity))
  const load = (args) =>
    page.evaluate((qaLoadArgs) => window.nativeParity.load(qaLoadArgs), args)
  const seek = (phase) =>
    page.evaluate((qaPhase) => window.nativeParity.seek(qaPhase), phase)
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
  for (const theme of ["tadazz-classic", "razzia-original"]) {
    await load({ theme, kind: "choice" })
    await seek("voting")
    for (let i = 1; i <= 5; i += 1) {
      await page
        .getByText("Choice " + i, { exact: true })
        .first()
        .waitFor({ state: "visible" })
    }
    record(theme + ": all five actual choice cards render")
    await seek("results")
    await page
      .getByText("Choice 4", { exact: true })
      .first()
      .waitFor({ state: "visible" })
    record(theme + ": standard result remains on the native engine")

    const numeric = await load({ theme })
    assert.deepEqual(numeric.question.solutions, [-12.5])
    assert.equal(numeric.plan.capabilities.questions[0].answerCount, null)
    await seek("question")
    assert.equal(await page.getByText("-12.5", { exact: true }).count(), 0)
    record(
      theme +
        ": raw numeric target is retained and is not shown in the question",
    )
    await seek("voting")
    const timer =
      theme === "tadazz-classic"
        ? page.locator('[data-testid="tadazz-timer"]:visible').first()
        : page.getByTestId("audience-cooldown")
    assert.match(await timer.innerText(), /20/)
    const held = await timer.innerText()
    await page.waitForTimeout(1100)
    assert.equal(await timer.innerText(), held)
    await capture(theme + "-estimation-voting")
    record(
      theme +
        ": zero-choice estimation voting commits and its real 20-second display stays paused",
    )
    await seek("voteLocked")
    await seek("results")

    if (theme === "tadazz-classic") {
      await page
        .getByTestId("tadazz-screen-estimation")
        .waitFor({ state: "visible" })
      assert.match(
        await page.getByTestId("tadazz-screen-estimation").innerText(),
        /-12\.5/,
      )
    } else {
      await page
        .getByText("-12.5", { exact: true })
        .waitFor({ state: "visible" })
    }

    await capture(theme + "-estimation-results")
    record(
      theme +
        ": exact shared live estimation result shows -12.5, without an off-by-one shift",
    )

    await load({ theme, survey: true })
    await seek("results")
    assert.equal(await page.getByText("-12.5", { exact: true }).count(), 0)

    if (theme === "tadazz-classic") {
      assert.match(
        await page.getByTestId("tadazz-screen-estimation").innerText(),
        /No responses recorded yet/,
      )
    }

    record(theme + ": survey estimate has no invented correct target")

    await load({ theme, role: "player", inputMode: "input" })
    await seek("voting")
    const input = page.locator("#surface input[inputmode=decimal]").first()
    await input.waitFor({ state: "visible" })
    assert.equal(await input.isDisabled(), true)
    const hint = await input.getAttribute("placeholder")

    if (theme === "tadazz-classic") {
      assert.match(hint, /-100.*100/)
    } else {
      assert.equal(await input.getAttribute("min"), "-100")
      assert.equal(await input.getAttribute("max"), "100")
      assert.equal(await input.getAttribute("step"), "0.25")
    }

    await capture(theme + "-player-numeric-input")
    record(
      theme +
        ": actual native numeric player input is visible and cannot submit a live vote",
    )

    await load({ theme, role: "player", inputMode: "slider" })
    await seek("voting")
    const slider = page.locator("#surface input[type=range]").first()
    await slider.waitFor({ state: "visible" })
    assert.equal(await slider.isDisabled(), true)
    assert.equal(await slider.getAttribute("min"), "-100")
    assert.equal(await slider.getAttribute("max"), "100")
    assert.equal(await slider.getAttribute("step"), "0.25")
    record(
      theme +
        ": actual native slider preserves its range and step without live authority",
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await load({ theme, role: "player", inputMode: "input", survey: true })
    await seek("voting")
    const portraitInput = page
      .locator("#surface input[inputmode=decimal]")
      .first()
    await portraitInput.waitFor({ state: "visible" })
    assert.equal(await portraitInput.isDisabled(), true)
    const bounds = await portraitInput.boundingBox()
    assert.ok(
      bounds &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= 391 &&
        bounds.y + bounds.height <= 845,
    )
    await capture(theme + "-portrait-survey-input")
    record(
      theme +
        ": portrait survey uses the real numeric input entirely inside the 390×844 viewport",
    )
    await page.setViewportSize({ width: 1280, height: 720 })
  }
  for (const count of [6, 64]) {
    const rejected = await page.evaluate(
      (qaAnswerCount) => window.nativeParity.rejectChoices(qaAnswerCount),
      count,
    )
    assert.equal(rejected.converted.ok, false)
    assert.match(rejected.admission, /errors:quizz.tooManyAnswers/)
    assert.match(rejected.renderer, /errors:quizz.tooManyAnswers/)
    assert.equal(rejected.editorFallback, true)
    record(
      count +
        " choices: native conversion, application admission, runtime frame and editor fallback consistently reject unsupported capacity",
    )
  }
  assert.deepEqual(await page.evaluate(() => window.nativeParity.status()), {
    unavailable: 0,
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(
    requests.filter((r) => r.path !== "/favicon.ico"),
    [],
  )
  record(
    "no native runtime failures, browser exceptions, or missing preview assets",
  )
  await page.evaluate(() => window.nativeParity.dispose())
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
    "Built first-party application preview runtime with actual native authoring, editor snapshot, admission and live shared renderer components. Synthetic local account data; no production, room transport, phone or server scoring acceptance.",
  baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  renderer: pin.files,
  browser: "/opt/credit-monitor/browser/chrome",
  checks,
  errors,
  missingAssets: requests,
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
