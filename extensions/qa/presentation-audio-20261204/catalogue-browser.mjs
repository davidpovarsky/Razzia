import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
const dir = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(dir, "../../..")
const webRequire = createRequire(path.join(root, "packages/web/package.json")),
  extensionRequire = createRequire(path.join(root, "extensions/package.json"))
const { createServer } = await import(
  pathToFileURL(webRequire.resolve("vite")).href
)
const { chromium, webkit } = extensionRequire("@playwright/test")
const mode = process.argv[2] ?? "catalogue-start",
  engine = process.argv[3] ?? "chromium",
  game = process.env.AUDIO_QA_GAME ?? "family-mixup"
const firstAction = process.env.AUDIO_QA_FIRST_ACTION ?? "start"
const roots = [
  path.join(root, "packages/web/public"),
  path.join(root, "extensions/site/public"),
]
const checks = [],
  errors = [],
  source = path.join(
    root,
    "extensions/src/site/web/marketing/CatalogueGameDemo.tsx",
  )
const result = {
  mode,
  engine,
  game,
  firstAction,
  sourceSha256: createHash("sha256")
    .update(fs.readFileSync(source))
    .digest("hex"),
  startedAt: new Date().toISOString(),
}
let server, browser, page
const verify = (name, ok, evidence) => {
  checks.push({ name, ok, evidence })
  if (!ok) throw new Error(name)
}
try {
  server = await createServer({
    configFile: false,
    envDir: false,
    root: dir,
    publicDir: false,
    cacheDir: path.join(dir, ".catalogue-cache"),
    plugins: [
      {
        name: "actual-public-catalogue-media",
        configureServer(app) {
          app.middlewares.use((req, res, next) => {
            const pathname = decodeURIComponent(
              new URL(req.url, "http://local").pathname,
            )
            const file = roots
              .map((base) => path.resolve(base, "." + pathname))
              .find(
                (file) =>
                  roots.some((base) => file.startsWith(base + path.sep)) &&
                  fs.existsSync(file) &&
                  fs.statSync(file).isFile(),
              )
            if (!file) return next()
            const size = fs.statSync(file).size,
              ext = path.extname(file),
              types = {
                ".mp3": "audio/mpeg",
                ".mp4": "video/mp4",
                ".webp": "image/webp",
                ".png": "image/png",
                ".jpg": "image/jpeg",
                ".svg": "image/svg+xml",
                ".woff2": "font/woff2",
              }
            res.setHeader(
              "Content-Type",
              types[ext] ?? "application/octet-stream",
            )
            res.setHeader("Accept-Ranges", "bytes")
            const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
            const start = range ? Number(range[1]) : 0,
              end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
            if (range) {
              res.statusCode = 206
              res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`)
            }
            res.setHeader("Content-Length", end - start + 1)
            fs.createReadStream(file, { start, end }).pipe(res)
          })
        },
      },
    ],
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: [
        {
          find: "zod",
          replacement: path.join(root, "extensions/node_modules/zod/index.js"),
        },
        ...["common", "web", "socket"].map((name) => ({
          find: "@razzia/" + name,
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
      port: 0,
      fs: {
        allow: [
          root,
          fs.realpathSync(path.join(root, "node_modules")),
          fs.realpathSync(path.join(root, "packages/web/node_modules")),
        ],
      },
    },
  })
  await server.listen()
  const port = server.httpServer.address().port
  browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "webkit"
      ? { headless: true }
      : {
          headless: true,
          executablePath: "/opt/credit-monitor/browser/chrome",
          args: [
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--autoplay-policy=user-gesture-required",
          ],
        },
  )
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(15000)
  page.on("pageerror", (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const audios = [],
      plays = [],
      Original = window.Audio
    window.__catalogueAudio = { audios, plays }
    window.Audio = function (src) {
      const a = new Original(src)
      audios.push(a)
      return a
    }
    window.Audio.prototype = Original.prototype
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement)
        plays.push({
          at: performance.now(),
          src: this.getAttribute("src"),
          volume: this.volume,
        })
      return play.call(this)
    }
  })
  const snap = () =>
    page.evaluate(() =>
      window.__catalogueAudio.audios.map((a) => ({
        src: a.getAttribute("src"),
        time: a.currentTime,
        volume: a.volume,
        paused: a.paused,
        ready: a.readyState,
        error: a.error?.message,
      })),
    )
  const audible = () =>
    page.waitForFunction(
      () =>
        window.__catalogueAudio.audios.some(
          (a) =>
            !a.paused &&
            a.currentTime > 0.08 &&
            a.volume > 0 &&
            a.readyState >= 2,
        ),
      null,
      { timeout: 8000, polling: 20 },
    )
  await page.goto(`http://127.0.0.1:${port}/catalogue.html?game=${game}`, {
    waitUntil: "networkidle",
    timeout: 60000,
  })
  await page.getByTestId("catalogue-next").waitFor()
  verify(
    "Mount remains silent",
    (await snap()).every((a) => a.paused || a.volume === 0),
    await snap(),
  )
  await page.getByTestId("catalogue-native-stage").hover()
  await page.waitForTimeout(250)
  verify(
    "Hover does not enable audio",
    (await page.evaluate(() => window.__catalogueAudio.plays.length)) === 0,
    await snap(),
  )
  await page
    .getByTestId(
      firstAction === "replay" ? "catalogue-replay" : "catalogue-next",
    )
    .click()
  await audible()
  verify(`Explicit ${firstAction} enables decoded music`, true, {
    audio: await snap(),
    source: await page
      .getByTestId("catalogue-game-demo")
      .getAttribute("data-audio-url"),
  })
  if (firstAction === "start") {
    await page.getByTestId("catalogue-sound").click()
    await page.waitForTimeout(100)
    verify(
      "Explicit Mute pauses all audio",
      (await snap()).every((a) => a.paused),
      await snap(),
    )
    await page.getByTestId("catalogue-replay").click()
    await page.waitForTimeout(100)
    verify(
      "Replay preserves explicit Mute",
      (await snap()).every((a) => a.paused) &&
        (await page
          .getByTestId("catalogue-game-demo")
          .getAttribute("data-audio-url")) === "",
      await snap(),
    )
    await page.getByTestId("catalogue-next").click()
    await page.waitForTimeout(150)
    verify(
      "Start after Replay preserves explicit Mute",
      (await snap()).every((a) => a.paused),
      await snap(),
    )
    await page.getByTestId("catalogue-sound").click()
    await audible()
    verify(
      "Explicit Unmute restores real media advancement",
      true,
      await snap(),
    )
    await page.getByTestId("catalogue-replay").click()
    await audible()
    verify("Replay retains enabled music", true, await snap())
  }
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await page.waitForTimeout(100)
  verify(
    "Close releases the gallery audio elements",
    (await snap()).every((a) => a.paused && !a.src),
    await snap(),
  )
  result.ok = true
} catch (error) {
  result.ok = false
  result.failure = String(error)
  if (page) {
    result.html = await page
      .locator("body")
      .innerText()
      .catch(() => "")
    result.audio = await page
      .evaluate(() =>
        window.__catalogueAudio?.audios.map((a) => ({
          src: a.getAttribute("src"),
          time: a.currentTime,
          volume: a.volume,
          paused: a.paused,
        })),
      )
      .catch(() => [])
    result.playCalls = await page
      .evaluate(() => window.__catalogueAudio?.plays)
      .catch(() => [])
  }
} finally {
  result.checks = checks
  result.errors = errors
  result.finishedAt = new Date().toISOString()
  fs.writeFileSync(
    path.join(dir, `${mode}-${engine}-${game}.json`),
    JSON.stringify(result, null, 2),
  )
  console.log(
    JSON.stringify({
      ok: result.ok,
      failure: result.failure,
      checks: checks.length,
      errors,
    }),
  )
  await browser?.close()
  await server?.close()
  if (!result.ok) process.exitCode = 1
}
