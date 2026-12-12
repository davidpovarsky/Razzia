import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createRequire } from "node:module"
import assert from "node:assert/strict"

const qa = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(qa, "../../..")
const shared = "/mnt/development/projects/tadazz-calm-interims-20261203"
const webRequire = createRequire(path.join(shared, "packages/web/package.json"))
const extensionRequire = createRequire(
  path.join(shared, "extensions/package.json"),
)
const { createServer } = await import(
  pathToFileURL(webRequire.resolve("vite")).href
)
const { default: tailwindcss } = await import(
  pathToFileURL(webRequire.resolve("@tailwindcss/vite")).href
)
const { chromium } = extensionRequire("@playwright/test")
const evidence = path.join(root, ".mood-evidence/browser")
fs.mkdirSync(evidence, { recursive: true })
const inventory = JSON.parse(
  fs.readFileSync(
    "/mnt/development/projects/tadazz-wave6-rootfs-ops-20261204-44c78323/static-public-inventory.json",
  ),
)
const preserved = Object.values(inventory).find(
  (value) => Array.isArray(value) && value.length === 8,
)
assert(preserved, "Preserved recording inventory is missing")
const recordings = new Map()
for (const item of preserved) {
  const data = fs.readFileSync(
    path.join(shared, "packages/web/public", item.url),
  )
  assert.equal(data.length, item.bytes)
  assert.equal(
    crypto.createHash("sha256").update(data).digest("hex"),
    item.sha256,
  )
  recordings.set(item.url, { data, contentType: item.contentType })
}
const receipts = []
const errors = []
let browser = undefined
let server = undefined
let deadline = undefined
const check = async (name, run) => {
  const started = Date.now()
  await run()
  receipts.push({ name, passed: true, milliseconds: Date.now() - started })
}

try {
  server = await createServer({
    configFile: false,
    envDir: false,
    root: qa,
    publicDir: false,
    plugins: [
      tailwindcss(),
      {
        name: "mood-loopback-fixture",
        configureServer(app) {
          app.middlewares.use((req, res, next) => {
            const [url] = (req.url || "").split("?")

            if (url === "/api/sound-packs") {
              res.setHeader("Content-Type", "application/json")
              res.end(JSON.stringify({ packs: [], digests: {} }))

              return
            }

            if (url.startsWith("/api/")) {
              res.statusCode = 404
              res.end()

              return
            }

            const recording = recordings.get(url)

            if (!recording) {
              return next()
            }

            res.setHeader("Content-Type", recording.contentType)
            res.setHeader("Accept-Ranges", "bytes")
            let start = 0,
              end = recording.data.length - 1

            if (req.headers.range) {
              const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range)

              if (!match) {
                res.statusCode = 416
                res.end()

                return
              }

              start = Number(match[1])
              end = match[2] ? Math.min(Number(match[2]), end) : end

              if (start > end) {
                res.statusCode = 416
                res.end()

                return
              }

              res.statusCode = 206
              res.setHeader(
                "Content-Range",
                `bytes ${start}-${end}/${recording.data.length}`,
              )
            }

            res.setHeader("Content-Length", end - start + 1)
            res.end(
              req.method === "HEAD"
                ? undefined
                : recording.data.subarray(start, end + 1),
            )
          })
        },
      },
    ],
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: [
        {
          find: /^@razzia\/web\/features\/quizz\/contexts\/quizz-editor-context$/,
          replacement: path.join(qa, "fixture-context.tsx"),
        },
        {
          find: /^@razzia\/web\/lib\/session$/,
          replacement: path.join(qa, "fixture-session.ts"),
        },
        {
          find: /^@razzia\/web\/features\/quizz\/components\/QuestionEditor\/MediaLibrary$/,
          replacement: path.join(qa, "fixture-media.tsx"),
        },
        ...["common", "web", "socket"].map((name) => ({
          find: `@razzia/${name}`,
          replacement: path.join(root, "packages", name, "src"),
        })),
        {
          find: "@razzia/extensions",
          replacement: path.join(root, "extensions/src"),
        },
      ],
    },
    oxc: { jsx: { runtime: "automatic" } },
    server: {
      host: "127.0.0.1",
      port: 4469,
      strictPort: true,
      fs: { allow: [root, shared] },
    },
  })
  await server.listen()
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  deadline = setTimeout(() => {
    errors.push("Browser acceptance deadline exceeded")
    void browser?.close()
    void server?.close()
  }, 60000)
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  })
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  )
  const page = await context.newPage()
  page.on("pageerror", (error) => errors.push(String(error)))
  page.setDefaultTimeout(8000)
  await page.goto("http://127.0.0.1:4469/", {
    waitUntil: "networkidle",
    timeout: 30000,
  })
  await page.locator('[data-testid="mood-presets"]').waitFor()
  const original = await page.evaluate(() => window.moodQa.snapshot())
  await check(
    "actual Studio styles expose the background swatch and readable labels",
    async () => {
      const appearance = await page
        .locator('[data-testid="mood-presets"]')
        .evaluate((fieldset) => {
          const swatch = fieldset.querySelector(
            '[data-testid="mood-background-preview"]',
          )
          const legend = fieldset.querySelector("legend")
          const rgb = (value) =>
            value
              .match(/[\d.]+/g)
              .slice(0, 3)
              .map(Number)
          const luminance = (color) =>
            rgb(color)
              .map((c) => c / 255)
              .map((c) =>
                c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
              )
              .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
          const foreground = luminance(getComputedStyle(legend).color)
          const background = luminance(
            getComputedStyle(
              fieldset.closest('[data-testid="studio-sound-packs"]')
                .firstElementChild,
            ).backgroundColor,
          )

          return {
            swatchHeight: swatch.getBoundingClientRect().height,
            swatchBackground: getComputedStyle(swatch).backgroundImage,
            contrast:
              (Math.max(foreground, background) + 0.05) /
              (Math.min(foreground, background) + 0.05),
          }
        })
      assert(appearance.swatchHeight >= 40, JSON.stringify(appearance))
      assert(
        appearance.swatchBackground.includes("linear-gradient"),
        JSON.stringify(appearance),
      )
      assert(appearance.contrast >= 4.5, JSON.stringify(appearance))
    },
  )
  const choose = async (label) => {
    await page.locator('[data-testid="mood-preset-select"]').click()
    await page.getByRole("option", { name: label, exact: true }).click()
  }
  await check(
    "mount, hover and preset selection are silent and do not edit the game",
    async () => {
      await page.locator('[data-testid="mood-presets"]').hover()
      await choose("Elegant")
      assert.deepEqual(
        await page.evaluate(() => window.moodQa.snapshot()),
        original,
      )
      assert.deepEqual(await page.evaluate(() => window.moodQa.players()), [])
    },
  )
  await check(
    "explicit audition decodes the approved recording with the existing audio owner",
    async () => {
      await page.locator('[data-testid="mood-preview-audio"]').click()
      await page.waitForFunction(() =>
        window.moodQa
          .players()
          .some((p) => !p.paused && p.readyState >= 2 && p.currentTime > 0.1),
      )
      const players = await page.evaluate(() => window.moodQa.players())
      assert.equal(players.filter((p) => !p.paused).length, 1)
      assert.equal(players.at(-1).loop, false)
      assert.equal(players.at(-1).volume, 0.182)
      assert.deepEqual(
        await page.evaluate(() => window.moodQa.snapshot()),
        original,
      )
    },
  )
  await check(
    "ordinary soundtrack preview replaces mood playback, then game change disposes playback",
    async () => {
      await page
        .locator('[data-testid="studio-sound-packs"] details')
        .first()
        .locator("summary")
        .first()
        .click()
      await page
        .locator('[data-testid="sound-pack-soundtrack-question"] button')
        .last()
        .click()
      await page.waitForFunction(
        () =>
          window.moodQa.players().length >= 2 &&
          window.moodQa.players().at(-1).currentTime > 0.1,
      )
      assert.equal(
        (await page.evaluate(() => window.moodQa.players())).filter(
          (p) => !p.paused,
        ).length,
        1,
      )
      await page.evaluate(() => window.moodQa.setGame("mood-synthetic-show-b"))
      await page.waitForFunction(() =>
        window.moodQa.players().every((p) => p.paused && p.src === null),
      )
    },
  )
  await choose("Elegant")
  await check(
    "apply music changes only inherited pack and retains explicit mute/card settings",
    async () => {
      await page.locator('[data-testid="mood-apply"]').click()
      const current = await page.evaluate(() => window.moodQa.snapshot())
      assert.equal(current.extras.audio.packId, "tadazz-mood-elegant")
      assert.deepEqual(current.extras.audio.cues, original.extras.audio.cues)
      assert.deepEqual(
        current.extras.audio.effects,
        original.extras.audio.effects,
      )
      assert.deepEqual(current.extras.perQuestion, original.extras.perQuestion)
      assert.deepEqual(current.fills, [])
    },
  )
  await check(
    "background-only apply/reset is explicit and does not change the music pack",
    async () => {
      await page.locator('[data-testid="mood-include-music"]').uncheck()
      assert(await page.locator('[data-testid="mood-apply"]').isDisabled())
      await page.locator('[data-testid="mood-include-background"]').check()
      await choose("Dramatic")
      await page.locator('[data-testid="mood-apply"]').click()
      let current = await page.evaluate(() => window.moodQa.snapshot())
      assert.equal(current.extras.audio.packId, "tadazz-mood-elegant")
      assert.equal(current.fills.at(-1).kind, "linear-gradient")
      await page.locator('[data-testid="mood-reset"]').click()
      current = await page.evaluate(() => window.moodQa.snapshot())
      assert.equal(current.fills.at(-1), null)
      assert.equal(current.extras.audio.packId, "tadazz-mood-elegant")
    },
  )
  await check(
    "reset restores default pack while retaining individual silence and card settings",
    async () => {
      await page.locator('[data-testid="mood-include-music"]').check()
      await page.locator('[data-testid="mood-reset"]').click()
      const current = await page.evaluate(() => window.moodQa.snapshot())
      assert.equal(current.extras.audio.packId, "tadazz-classic")
      assert.deepEqual(current.extras.audio.cues, original.extras.audio.cues)
      assert.deepEqual(current.extras.perQuestion, original.extras.perQuestion)
    },
  )
  for (const locale of ["de", "en", "es", "fr", "he", "it", "ja", "tr", "vi"]) {
    await check(
      `translated controls and bounded width at 390px: ${locale}`,
      async () => {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate(
          (language) => window.moodQa.language(language),
          locale,
        )
        await page.locator(`[data-mood-locale="${locale}"]`).waitFor()
        const fieldset = page.locator('[data-testid="mood-presets"]')
        const text = await fieldset.innerText()
        assert(!/extensions:|moodPresets\./.test(text), "Missing translation")
        const geometry = await fieldset.evaluate((element) => ({
          viewport: document.documentElement.clientWidth,
          right: element.getBoundingClientRect().right,
          left: element.getBoundingClientRect().left,
          overflow: element.scrollWidth - element.clientWidth,
        }))
        assert(
          geometry.left >= -1 &&
            geometry.right <= geometry.viewport + 1 &&
            geometry.overflow <= 1,
          JSON.stringify(geometry),
        )
      },
    )
  }
  await page.screenshot({
    path: path.join(evidence, "mood-mobile-vi.png"),
    fullPage: true,
  })
  await page.evaluate(() => window.moodQa.language("he"))
  await page.screenshot({
    path: path.join(evidence, "mood-mobile-he.png"),
    fullPage: true,
  })
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.evaluate(() => window.moodQa.language("en"))
  await page.screenshot({
    path: path.join(evidence, "mood-desktop-en.png"),
    fullPage: true,
  })
  assert.deepEqual(errors, [])
  fs.writeFileSync(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        success: true,
        receipts,
        errors,
        scope:
          "Actual SoundPackSettings and MoodPresetSettings with synthetic authoring/session adapters; real owned audio decode; background callback contract only, no theme renderer integration; Chromium only; no production/private writes",
      },
      null,
      2,
    ),
  )
  console.log(
    JSON.stringify({ success: true, checks: receipts.length, evidence }),
  )
} catch (error) {
  fs.writeFileSync(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        success: false,
        receipts,
        errors,
        failure: String(error.stack || error),
      },
      null,
      2,
    ),
  )
  console.error(error)
  process.exitCode = 1
} finally {
  clearTimeout(deadline)
  await browser?.close()
  await server?.close()
}
