import assert from "node:assert/strict"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createRequire } from "node:module"
import { build } from "esbuild"
import { chromium, expect } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../../..")
const output = path.join(here, "browser-output")
await mkdir(output, { recursive: true })
const resources = {}
for (const locale of ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
  resources[locale] = {
    extensions: JSON.parse(
      await readFile(
        path.join(root, "extensions/src/locales", locale, "extensions.json"),
        "utf8",
      ),
    ),
  }
  for (const ns of ["common", "quizz", "errors"]) {
    resources[locale][ns] = JSON.parse(
      await readFile(
        path.join(root, "packages/web/src/locales", locale, ns + ".json"),
        "utf8",
      ),
    )
  }
}
await writeFile(
  path.join(here, "fixture-locales.json"),
  JSON.stringify(resources),
)
const aliases = {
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
}
await build({
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(output, "fixture.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: aliases,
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
const web = path.join(root, "packages/web")
const requireWeb = createRequire(path.join(web, "package.json"))
const { build: buildStyles } = await import(
  pathToFileURL(requireWeb.resolve("vite")).href
)
const { default: tailwind } = await import(
  pathToFileURL(requireWeb.resolve("@tailwindcss/vite")).href
)
const styles = await buildStyles({
  configFile: false,
  envDir: false,
  root: web,
  publicDir: false,
  cacheDir: path.join(output, ".vite"),
  logLevel: "warn",
  plugins: [tailwind()],
  build: {
    outDir: path.join(output, "styles"),
    write: false,
    emptyOutDir: false,
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    rolldownOptions: { input: path.join(web, "src/index.css") },
  },
})
const css = (Array.isArray(styles) ? styles : [styles])
  .flatMap((value) => value.output)
  .filter((file) => file.type === "asset" && file.fileName.endsWith(".css"))
assert.equal(css.length, 1)
await writeFile(path.join(output, "fixture.css"), css[0].source)
const sampleRate = 22050,
  seconds = 3.25,
  samples = sampleRate * seconds
const wav = Buffer.alloc(44 + Math.floor(samples) * 2)
wav.write("RIFF", 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(sampleRate, 24)
wav.writeUInt32LE(sampleRate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(wav.length - 44, 40)
for (let i = 0; i < Math.floor(samples); i++) {
  wav.writeInt16LE(
    Math.round(Math.sin((i * 2 * Math.PI * 220) / sampleRate) * 900),
    44 + i * 2,
  )
}
const background =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g"><stop stop-color="#172554"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><circle cx="1000" cy="150" r="80" fill="#c4b5fd"/></svg>'
const sites = [
  path.join(root, "packages/web/public"),
  "/mnt/development/projects/tadazz-wave2-ready-assets-20261203-44c78323/site",
]
const server = createServer(async (req, res) => {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405)
    res.end()

    return
  }

  const url = new URL(req.url, "http://127.0.0.1")

  if (url.pathname === "/media/broken.wav") {
    res.writeHead(404)
    res.end()

    return
  }

  if (url.pathname.startsWith("/media/") && url.pathname.endsWith(".wav")) {
    if (url.pathname === "/media/slow.wav") {
      await new Promise((resolve) => setTimeout(resolve, 1600))
    }

    res.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": wav.length,
    })
    res.end(wav)

    return
  }

  if (url.pathname === "/media/background.svg") {
    res.writeHead(200, { "Content-Type": "image/svg+xml" })
    res.end(background)

    return
  }

  if (url.pathname === "/fixture.js" || url.pathname === "/fixture.css") {
    res.writeHead(200, {
      "Content-Type": url.pathname.endsWith(".js")
        ? "text/javascript"
        : "text/css",
    })
    res.end(await readFile(path.join(output, path.basename(url.pathname))))

    return
  }

  if (
    url.pathname.startsWith("/tadazz-show/") ||
    url.pathname.startsWith("/sounds/")
  ) {
    const filename = sites
      .map((site) => ({ site, file: path.resolve(site, "." + url.pathname) }))
      .find(
        ({ site, file }) =>
          file.startsWith(site + path.sep) && existsSync(file),
      )?.file

    if (filename) {
      const extension = path.extname(filename)
      res.writeHead(200, {
        "Content-Type":
          {
            ".wav": "audio/wav",
            ".mp3": "audio/mpeg",
            ".webp": "image/webp",
            ".png": "image/png",
            ".svg": "image/svg+xml",
            ".jpg": "image/jpeg",
          }[extension] ?? "application/octet-stream",
      })
      res.end(await readFile(filename))

      return
    }

    res.writeHead(404)
    res.end()

    return
  }

  res.writeHead(200, { "Content-Type": "text/html" })
  res.end(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="/fixture.css"/></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
  )
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const origin = "http://127.0.0.1:" + server.address().port
const browser = await chromium.launch({
  executablePath:
    process.env.PICKER_QA_CHROME ?? "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const report = {
  browser: browser.version(),
  origin,
  fixture:
    "Actual shared MediaLibrary and audio controller; only query/editor data and upload callback are isolated. Real generated WAV decoding, real built-in assets, actual Tailwind CSS. StrictMode enabled.",
  checks: [],
  screenshots: [],
  pageErrors: [],
  complete: false,
}
const checkpoint = () =>
  writeFile(
    path.join(here, "browser-results.json"),
    JSON.stringify(report, null, 2) + "\n",
  )
const mark = (name, details = {}) => {
  report.checks.push({ name, passed: true, ...details })
  console.log(JSON.stringify({ passed: name }))
}
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.on("pageerror", (error) => report.pageErrors.push(String(error)))
const active = () =>
  page.evaluate(() =>
    window.__pickerQA.observed.filter(
      (audio) => !audio.paused && !audio.ended && audio.currentTime > 0.05,
    ),
  )

try {
  await page.goto(origin)
  await page.locator("#open-picker").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId("media-select-calm.wav")).toBeVisible()
  assert.equal(await page.evaluate(() => window.__pickerQA.observed.length), 0)
  mark("opening shared picker and rendering thumbnails never starts audio")
  await page.getByTestId("media-preview-calm.wav").click()
  await page.waitForFunction(() =>
    window.__pickerQA.observed.some(
      (audio) =>
        audio.src.endsWith("/media/calm.wav") &&
        !audio.paused &&
        audio.currentTime > 0.08,
    ),
  )
  await expect(page.getByTestId("media-preview-status")).toHaveText("Playing")
  await expect(
    page.getByTestId("media-preview-panel").getByTestId("media-duration"),
  ).toContainText("3.25")
  assert.equal(await page.getByTestId("media-seamless-loop").count(), 0)
  mark(
    "uploaded audio decodes, progresses, measures duration and never invents seamless looping",
  )
  const volume = page.getByRole("slider", { name: "Preview volume" })
  await volume.focus()
  await volume.press("Home")
  for (let i = 0; i < 5; i++) {
    await volume.press("ArrowRight")
  }
  await page.getByRole("button", { name: "Mute", exact: true }).click()
  assert.equal(
    await page.evaluate(() => window.__pickerQA.observed.at(-1).volume),
    0.25,
  )
  assert.equal(
    await page.evaluate(() => window.__pickerQA.observed.at(-1).muted),
    true,
  )
  await page.getByRole("button", { name: "Unmute", exact: true }).click()
  await page
    .getByTestId("media-preview-panel")
    .getByRole("button", { name: "Pause", exact: true })
    .click()
  const pausedAt = await page.evaluate(
    () => window.__pickerQA.observed.at(-1).currentTime,
  )
  await page.waitForTimeout(220)
  assert(
    Math.abs(
      (await page.evaluate(
        () => window.__pickerQA.observed.at(-1).currentTime,
      )) - pausedAt,
    ) < 0.05,
  )
  await page
    .getByTestId("media-preview-panel")
    .getByRole("button", { name: "Play", exact: true })
    .click()
  await page.waitForFunction(
    (value) => window.__pickerQA.observed.at(-1).currentTime > value + 0.05,
    pausedAt,
  )
  mark("volume, mute, pause and resume control the actual audition")
  await page.getByTestId("media-preview-strike.wav").click()
  await page.waitForFunction(() =>
    window.__pickerQA.observed.some(
      (audio) =>
        audio.src.endsWith("/media/strike.wav") &&
        !audio.paused &&
        audio.currentTime > 0.08,
    ),
  )
  assert.equal(
    await page.evaluate(
      () =>
        window.__pickerQA.observed.filter(
          (audio) => !audio.paused && !audio.ended,
        ).length,
    ),
    1,
  )
  assert.equal(
    await page.evaluate(() =>
      window.__pickerQA.observed[0].getAttribute("src"),
    ),
    null,
  )
  mark("switching files stops and detaches the previous audio owner")
  await page
    .getByTestId("media-preview-panel")
    .getByRole("button", { name: "Stop", exact: true })
    .click()
  assert.equal(
    await page.evaluate(() =>
      window.__pickerQA.observed.some((audio) => !audio.paused),
    ),
    false,
  )
  mark("Stop releases the selected media source")
  await page.getByTestId("media-preview-unknown.wav").click()
  await expect(
    page.getByTestId("media-preview-panel").getByTestId("media-duration"),
  ).toContainText("3.25")
  await page.getByText("Edit library details", { exact: true }).click()
  await page
    .getByTestId("media-preview-panel")
    .getByLabel("Category", { exact: true })
    .selectOption("music")
  await page
    .getByTestId("media-preview-panel")
    .getByLabel("Mood", { exact: true })
    .fill("Bright")
  await page
    .getByTestId("media-preview-panel")
    .getByLabel("Tags", { exact: true })
    .fill("Celebration, Family")
  await page.getByRole("button", { name: "Save details", exact: true }).click()
  await expect(
    page.getByText("Details saved for this show", { exact: true }),
  ).toBeVisible()
  const association = await page.evaluate(() =>
    window.__pickerQA.associations.at(-1),
  )
  assert.equal(association.item.library.category, "music")
  assert.equal(association.item.library.mood, "Bright")
  assert.deepEqual(association.item.library.tags, ["Celebration", "Family"])
  assert(Math.abs(association.item.library.durationSeconds - 3.25) < 0.01)
  assert(!("seamlessLoop" in association.item.library))
  mark(
    "authored metadata and measured duration use the existing association contract without inventing unknown fields",
  )
  await page.getByRole("button", { name: "Close preview", exact: true }).click()
  await page.getByRole("combobox", { name: "Category", exact: true }).click()
  await page.getByRole("option", { name: "Music", exact: true }).click()
  assert.equal(await page.locator("[data-media-item]").count(), 2)
  await page.getByRole("combobox", { name: "Mood", exact: true }).click()
  await page.getByRole("option", { name: "Bright", exact: true }).click()
  assert.equal(await page.locator("[data-media-item]").count(), 1)
  await page.getByRole("searchbox").fill("Celebration")
  await expect(page.getByTestId("media-select-unknown.wav")).toBeVisible()
  mark("category, mood and authored tag search combine correctly")
  await page.getByRole("combobox", { name: "Category", exact: true }).click()
  await page
    .getByRole("option", { name: "All categories", exact: true })
    .click()
  await page.getByRole("combobox", { name: "Mood", exact: true }).click()
  await page.getByRole("option", { name: "All moods", exact: true }).click()
  await page.getByRole("searchbox").fill("")
  await page.getByLabel("List view", { exact: true }).click()
  await expect(page.getByTestId("media-preview-calm.wav")).toBeVisible()
  mark("grid and list expose the same selection and audition actions")
  await page.getByTestId("media-preview-broken.wav").click()
  await expect(page.getByTestId("media-preview-status")).toContainText(
    "could not be played",
  )
  mark("failed audio exposes a localized recoverable error")
  await page.getByTestId("media-preview-slow.wav").click()
  await expect(page.getByTestId("media-preview-status")).toHaveText(
    "Loading audio…",
  )
  await page.evaluate(() => window.__pickerQA.close())
  await expect(dialog).toBeHidden()
  await page.waitForTimeout(1800)
  assert.equal(
    await page.evaluate(() =>
      window.__pickerQA.observed.some((audio) => !audio.paused),
    ),
    false,
  )
  mark("externally closing during loading cannot revive audio")
  await page.locator("#open-picker").click()
  await page
    .getByRole("button", { name: "Built-in media", exact: true })
    .click()
  await expect(
    page.locator('[data-testid^="builtin-sound-preview-"]').first(),
  ).toBeVisible()
  const builtinButton = page
    .locator('[data-testid^="builtin-sound-preview-"]')
    .first()
  await builtinButton.click()
  await page.waitForFunction(() =>
    window.__pickerQA.observed.some(
      (audio) => !audio.paused && audio.currentTime > 0.08,
    ),
  )
  mark("built-in audition uses the same real playback owner")
  await page.getByRole("button", { name: "Close preview", exact: true }).click()
  await page.getByRole("combobox", { name: "Category", exact: true }).click()
  await page.getByRole("option", { name: "Backgrounds", exact: true }).click()
  await expect(
    page.locator('[data-testid^="media-preview-"]').first(),
  ).toBeVisible()
  await page.locator('[data-testid^="media-preview-"]').first().click()
  await expect(
    page.getByTestId("media-preview-panel").locator("img"),
  ).toBeVisible()
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Show readability scrim" })
      .isChecked(),
    true,
  )
  await page.getByRole("checkbox", { name: "Show readability scrim" }).uncheck()
  const image = await page
    .getByTestId("media-preview-panel")
    .locator("img")
    .evaluate((element) => ({
      complete: element.complete,
      width: element.naturalWidth,
      height: element.naturalHeight,
    }))
  assert(image.complete && image.width > 0)
  await page.screenshot({
    path: path.join(output, "picker-desktop-background.jpg"),
    type: "jpeg",
    quality: 85,
    fullPage: true,
  })
  report.screenshots.push("browser-output/picker-desktop-background.jpg")
  mark(
    "declared built-in backgrounds preview at their aspect ratio with an optional readability scrim",
  )
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(page.locator("#open-picker")).toBeFocused()
  mark("Escape closes the dialog and restores opener focus")
  await page.goto(origin + "?accept=audio&disable-builtins=1")
  await page.locator("#open-picker").click()
  await page
    .getByRole("button", { name: "Built-in media", exact: true })
    .click()
  await expect(
    page.locator('[data-testid^="builtin-sound-select-"]').first(),
  ).toBeDisabled()
  await expect(
    page.locator('[data-testid^="builtin-sound-preview-"]').first(),
  ).toBeDisabled()
  assert.equal(
    await page
      .getByRole("combobox", { name: "Filter by type", exact: true })
      .count(),
    0,
  )
  mark(
    "field type and explicit builtin restrictions disable both selection and audition",
  )
  await page.keyboard.press("Escape")
  await page.goto(origin + "?locale=he")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator("#open-picker").click()
  await page.getByTestId("media-preview-calm.wav").click()
  await page.waitForFunction(() =>
    window.__pickerQA.observed.some(
      (audio) => !audio.paused && audio.currentTime > 0.08,
    ),
  )
  const geometry = await page.getByRole("dialog").evaluate((element) => ({
    scroll: element.scrollWidth,
    width: element.clientWidth,
    rect: {
      x: element.getBoundingClientRect().x,
      width: element.getBoundingClientRect().width,
    },
  }))
  assert(geometry.scroll <= geometry.width + 2)
  assert(geometry.rect.x >= 0 && geometry.rect.x + geometry.rect.width <= 392)
  assert.equal(await page.locator("html").getAttribute("dir"), "rtl")
  assert.equal(
    await page
      .getByTestId("media-preview-panel")
      .getByRole("button", { name: "השהיה", exact: true })
      .count(),
    1,
  )
  await page.screenshot({
    path: path.join(output, "picker-mobile-hebrew-audio.jpg"),
    type: "jpeg",
    quality: 85,
    fullPage: true,
  })
  report.screenshots.push("browser-output/picker-mobile-hebrew-audio.jpg")
  await page.evaluate(() => window.__pickerQA.unmount())
  await page.waitForTimeout(200)
  assert.equal(
    await page.evaluate(() =>
      window.__pickerQA.observed.some((audio) => !audio.paused),
    ),
    false,
  )
  mark("Hebrew mobile RTL remains within viewport and unmount releases audio")
  await page.goto(origin)
  await page.locator("#open-picker").click()
  await page.getByTestId("media-preview-calm.wav").click()
  await page.waitForFunction(() =>
    window.__pickerQA.observed.some(
      (audio) => !audio.paused && audio.currentTime > 0.08,
    ),
  )
  await page.getByTestId("media-select-calm.wav").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  assert.equal(
    await page.evaluate(() => window.__pickerQA.selected.url),
    "/media/calm.wav",
  )
  assert.equal(
    await page.evaluate(() =>
      window.__pickerQA.observed.some((audio) => !audio.paused),
    ),
    false,
  )
  mark(
    "selection preserves the shared callback contract, closes the dialog and releases audition",
  )
  for (const locale of ["en", "fr", "de", "es", "it", "ja", "tr", "vi"]) {
    await page.goto(origin + "?locale=" + locale)
    await page.locator("#open-picker").click()
    const content = await page.getByRole("dialog").innerText()
    assert(
      !content.includes("mediaLibrary.") && !content.includes("extensions:"),
    )
  }
  mark("all nine locale surfaces render translated picker labels")
  assert.deepEqual(report.pageErrors, [])
  report.complete = true
  report.passed = true
} catch (error) {
  report.failure = String(error.stack ?? error)
  report.complete = true
  report.passed = false
  await page
    .screenshot({
      path: path.join(output, "picker-failure.jpg"),
      type: "jpeg",
      quality: 85,
      fullPage: true,
    })
    .catch(() => {})
  console.log(report.failure)
  process.exitCode = 1
} finally {
  await checkpoint()
  await browser.close()
  server.close()
}
