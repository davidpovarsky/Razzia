import { writeFixtureLocales } from "../fixture-locales.mjs"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import { build } from "esbuild"
import { chromium, expect } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const catalog = JSON.parse(
  await readFile(
    path.join(root, "extensions/src/core/media-library-catalog.json"),
    "utf8",
  ),
)
const music = catalog.items.find(
  (item) => item.category === "music" && item.url.includes("/library/"),
)
const effect = catalog.items.find((item) => item.category === "sfx")
const background = catalog.items.find((item) => item.category === "background")
const resources = await writeFixtureLocales(root, here)
await build({
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(here, "fixture.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: {
    "@razzia/web/features/quizz/contexts/quizz-editor-context": path.join(
      here,
      "mock-editor-context.tsx",
    ),
    "@razzia/web/features/quizz/queries": path.join(here, "mock-queries.ts"),
    "@razzia/web/features/quizz/hooks/useUploadMedia": path.join(
      here,
      "mock-upload.ts",
    ),
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
  },
  loader: {
    ".css": "empty",
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
  },
  define: {
    "process.env.NODE_ENV": '"development"',
    "import.meta.env": '{"DEV":true,"PROD":false}',
  },
})
const roots = [
  path.join(root, "packages/web/public"),
  "/mnt/development/projects/tadazz-wave2-ready-assets-20261203-44c78323/site",
]
const requests = []
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1")
    requests.push({ method: req.method, path: url.pathname, status: null })

    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405)
      res.end()

      return
    }

    let file = undefined

    if (["/fixture.js", "/fixture.css"].includes(url.pathname)) {
      file = path.join(here, path.basename(url.pathname))
    } else if (
      url.pathname.startsWith("/tadazz-show/") ||
      url.pathname.startsWith("/sounds/")
    ) {
      file = roots
        .map((base) => ({ base, file: path.resolve(base, `.${url.pathname}`) }))
        .find(
          (value) =>
            value.file.startsWith(value.base + path.sep) &&
            existsSync(value.file),
        )?.file
    } else if (url.pathname !== "/") {
      res.writeHead(404)
      res.end()

      return
    }

    if (file) {
      const bytes = await readFile(file),
        type =
          {
            ".js": "text/javascript",
            ".css": "text/css",
            ".mp3": "audio/mpeg",
            ".wav": "audio/wav",
            ".webp": "image/webp",
            ".svg": "image/svg+xml",
            ".png": "image/png",
          }[path.extname(file)] ?? "application/octet-stream"
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "")

      if (range) {
        const start = Number(range[1]),
          end = Math.min(
            range[2] ? Number(range[2]) : bytes.length - 1,
            bytes.length - 1,
          )

        if (start > end) {
          res.writeHead(416, { "Content-Range": `bytes */${bytes.length}` })
          res.end()

          return
        }

        res.writeHead(206, {
          "Content-Type": type,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
          "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
        })
        res.end(
          req.method === "HEAD" ? undefined : bytes.subarray(start, end + 1),
        )

        return
      }

      res.writeHead(200, {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": bytes.length,
      })
      res.end(req.method === "HEAD" ? undefined : bytes)

      return
    }

    if (url.pathname !== "/") {
      res.writeHead(404)
      res.end()

      return
    }

    res.writeHead(200, { "Content-Type": "text/html" })
    res.end(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="/fixture.css"/></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
    )
  } catch (error) {
    res.writeHead(500)
    res.end(String(error))
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const origin = `http://127.0.0.1:${server.address().port}`
const report = {
  at: new Date().toISOString(),
  scope:
    "Actual ThemeAudioOptions + shared MediaLibrary selection + real theme resolver + unsaved draft normalizer + existing AudioCuePlayer. Local synthetic account/query context only; no live room or private data. Not a full-stage visual or human listening claim.",
  checks: [],
  pageErrors: [],
  blockedRequests: [],
  complete: false,
}
const browser = await chromium.launch({
  headless: true,
  executablePath: "/opt/credit-monitor/browser/chrome",
  args: ["--no-sandbox"],
})
report.browser = browser.version()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.setDefaultTimeout(30000)
page.on("pageerror", (error) => report.pageErrors.push(String(error)))
await page.route("**/*", (route) => {
  const request = route.request()

  if (
    new URL(request.url()).origin !== origin ||
    !["GET", "HEAD"].includes(request.method())
  ) {
    report.blockedRequests.push({
      method: request.method(),
      url: request.url(),
    })

    return route.abort()
  }

  return route.continue()
})
const mark = (name, details = {}) => {
  report.checks.push({ name, passed: true, ...details })
  console.log(JSON.stringify({ passed: name }))
}
const compareUrls = (left, right) => {
  if (left === right) {
    return 0
  }

  return left < right ? -1 : 1
}
const pick = async (entry, event) => {
  await page
    .getByTestId(`theme-audio-${event}`)
    .getByRole("button", {
      name: resources.en.extensions.themes.customMedia,
      exact: true,
    })
    .click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page
    .getByRole("button", { name: "Built-in media", exact: true })
    .click()
  await page.getByRole("searchbox").fill(entry.title)
  const button = page.getByTestId(
    `builtin-sound-select-${path.basename(entry.url)}`,
  )
  await expect(button).toBeEnabled()
  await button.click()
  await expect(page.getByRole("dialog")).toBeHidden()
}

try {
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 60000 })
  await page.waitForFunction(() => Boolean(window.__catalogQA?.theme))
  assert.equal(await page.evaluate(() => window.__catalogQA.plays.length), 0)
  mark("initial editor controls and catalogue do not autoplay")
  await pick(music, "answersMusic")
  assert.equal(
    await page.evaluate(
      () => window.__catalogQA.selection.overrides.audio.answersMusic.mediaUrl,
    ),
    music.url,
  )
  await pick(effect, "revealResults")
  assert.equal(
    await page.evaluate(
      () => window.__catalogQA.selection.overrides.audio.revealResults.mediaUrl,
    ),
    effect.url,
  )
  await expect(page.locator("#diagnostics")).toHaveText("[]")
  assert.equal(
    await page.evaluate(() => "error" in window.__catalogQA.normalized),
    false,
  )
  mark(
    "actual permitted theme controls select catalogue music and SFX and normalize the unsaved draft",
  )
  await page.locator("#choose-background").click()
  await page
    .getByRole("button", { name: "Built-in media", exact: true })
    .click()
  await page.getByRole("searchbox").fill(background.title)
  await page
    .getByTestId(`media-select-${path.basename(background.url)}`)
    .click()
  await page.waitForFunction(() => {
    const image = document.querySelector("#selected-backdrop")

    return image?.complete && image.naturalWidth === 1600
  })
  assert.equal(
    await page.evaluate(
      () => window.__catalogQA.selection.overrides.slots.question.mediaUrl,
    ),
    background.url,
  )
  await expect(page.locator("#diagnostics")).toHaveText("[]")
  mark(
    "selected catalogue background resolves and decodes at the measured1600x900",
  )
  await page.locator("#play-selected").click()
  await page.waitForFunction(
    (url) =>
      window.__catalogQA.progress.some(
        (entry) => entry.url.endsWith(url) && entry.time > 0.05,
      ),
    music.url,
  )
  assert.equal(
    await page.evaluate(
      (url) =>
        window.__catalogQA.observed.findLast((element) =>
          element.src.endsWith(url),
        ).loop,
      music.url,
    ),
    false,
  )
  mark(
    "shared runtime plays the selected real MP3 without inheriting looping music",
  )
  await page.locator("#emit-reveal").click()
  await page.waitForFunction(
    (url) =>
      window.__catalogQA.progress.some(
        (entry) => entry.url.endsWith(url) && entry.event === "ended",
      ),
    effect.url,
  )
  assert.equal(
    await page.evaluate(
      (url) =>
        window.__catalogQA.plays.filter((entry) => entry.url.endsWith(url))
          .length,
      effect.url,
    ),
    1,
  )
  mark(
    "shared runtime plays the selected real Kenney effect once to natural completion",
  )
  const count = await page.evaluate(() => window.__catalogQA.plays.length)
  await page.locator("#emit-expiry").click()
  await page.waitForTimeout(180)
  assert.equal(
    await page.evaluate(() => window.__catalogQA.plays.length),
    count,
  )
  mark("gallery expiry stays suppressed while catalogue music continues")
  await page.locator("#pause-selected").click()
  await page.waitForFunction(() =>
    window.__catalogQA.observed.every(
      (element) => element.paused || element.ended,
    ),
  )
  mark("shared Pause stops all actual playback")
  await page.locator("#play-selected").click()
  await page.waitForFunction(
    (url) =>
      window.__catalogQA.observed.some(
        (element) =>
          element.src.endsWith(url) &&
          !element.paused &&
          element.currentTime > 0.05,
      ),
    music.url,
  )
  await page.locator("#close-stage").click()
  await page.waitForFunction(() =>
    window.__catalogQA.observed.every(
      (element) => element.paused || element.ended,
    ),
  )
  mark("shared owner resumes and releases every player on unmount")
  await page.screenshot({
    path: path.join(here, "actual-consumer-desktop.jpg"),
    type: "jpeg",
    quality: 82,
    fullPage: true,
  })
  report.associations = await page.evaluate(
    () => window.__catalogQA.associations,
  )
  assert.equal(report.associations.length, 3)
  assert.deepEqual(
    report.associations.map((value) => value.item.url).sort(compareUrls),
    [music.url, effect.url, background.url].sort(compareUrls),
  )
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.blockedRequests, [])
  mark(
    "no runtime errors;3 exact selection associations handled by isolated fixture with no mutating network calls",
  )
  report.complete = true
} catch (error) {
  report.error = String(error)
  report.state = await page
    .evaluate(() => ({
      selection: window.__catalogQA?.selection,
      diagnostics: window.__catalogQA?.theme?.diagnostics,
      plays: window.__catalogQA?.plays,
      progress: window.__catalogQA?.progress?.slice(-12),
      text: document.body.innerText.slice(-5000),
    }))
    .catch(() => null)
  await page
    .screenshot({
      path: path.join(here, "failure.jpg"),
      type: "jpeg",
      quality: 80,
    })
    .catch(() => undefined)
} finally {
  await browser.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

report.requests = requests
report.fixtureCssSha256 = createHash("sha256")
  .update(await readFile(path.join(here, "fixture.css")))
  .digest("hex")
await writeFile(
  path.join(here, "browser-results.json"),
  `${JSON.stringify(report, null, 2)}\n`,
)
console.log(JSON.stringify(report))

if (!report.complete) {
  process.exitCode = 1
}
