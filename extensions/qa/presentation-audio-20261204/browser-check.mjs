import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import http from "node:http"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
const dir = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(dir, "../../..")
const mode = process.argv[2] ?? "baseline",
  browserName = process.argv[3] ?? "chromium"
const sections = new Set(
  (
    process.env.AUDIO_QA_SECTIONS ??
    "effects,scopes,music,cues,controls,duration"
  ).split(","),
)
const hash = (p) =>
  createHash("sha256").update(fs.readFileSync(p)).digest("hex")
const bundle = path.join(dir, "fixture.js")
await build({
  absWorkingDir: root,
  entryPoints: [path.join(dir, process.env.AUDIO_QA_FIXTURE ?? "fixture.tsx")],
  outfile: bundle,
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  tsconfig: path.join(root, "extensions/tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "dataurl", ".css": "text" },
  alias: {
    zod: path.join(root, "extensions/node_modules/zod/index.js"),
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
  },
})
const roots = [
  path.join(root, "packages/web/public"),
  path.join(root, "extensions/site/public"),
  path.join(root, "extensions/src/site/public"),
]
const serve = (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://local").pathname)

  if (pathname === "/") {
    res.setHeader("Content-Type", "text/html")
    res.end(
      '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
    )

    return
  }

  const file =
    pathname === "/fixture.js"
      ? bundle
      : roots
          .map((p) => path.resolve(p, `.${pathname}`))
          .find(
            (p) =>
              roots.some((r) => p.startsWith(r + path.sep)) &&
              fs.existsSync(p) &&
              fs.statSync(p).isFile(),
          )

  if (!file) {
    res.statusCode = 404
    res.end()

    return
  }

  const { size } = fs.statSync(file),
    ext = path.extname(file)
  let contentType = "application/octet-stream"

  if (ext === ".js") {
    contentType = "text/javascript"
  } else if (ext === ".mp3") {
    contentType = "audio/mpeg"
  } else if (ext === ".wav") {
    contentType = "audio/wav"
  }

  res.setHeader("Content-Type", contentType)
  res.setHeader("Accept-Ranges", "bytes")
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")

  if (range) {
    const start = Number(range[1]),
      end = Math.min(size - 1, range[2] ? Number(range[2]) : size - 1)
    res.statusCode = 206
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`)
    res.setHeader("Content-Length", end - start + 1)
    fs.createReadStream(file, { start, end }).pipe(res)
  } else {
    res.setHeader("Content-Length", size)
    fs.createReadStream(file).pipe(res)
  }
}
const server = http.createServer((req, res) => {
  const requestUrl = new URL(req.url, "http://local")
  const cataloguePendingDelay =
    mode.includes("catalogue-transport-pending") &&
    requestUrl.pathname.endsWith("/cutie-patootie.mp3")
      ? 900
      : 0
  const latency = Math.max(
    cataloguePendingDelay,
    0,
    Math.min(
      2000,
      Number(
        new URL(req.url, "http://local").searchParams.get("qaDelayMs") ?? 0,
      ),
    ),
  )

  if (latency) {
    setTimeout(() => serve(req, res), latency)
  } else {
    serve(req, res)
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const origin = `http://127.0.0.1:${server.address().port}`
const browser = await (browserName === "webkit" ? webkit : chromium).launch(
  browserName === "webkit"
    ? { headless: true }
    : {
        headless: true,
        executablePath:
          process.env.TADAZZ_QA_CHROMIUM ??
          "/opt/credit-monitor/browser/chrome",
        args: [
          "--no-sandbox",
          "--disable-dev-shm-usage",
          mode.startsWith("autoplay-scope")
            ? "--autoplay-policy=user-gesture-required"
            : "--autoplay-policy=no-user-gesture-required",
        ],
      },
)
const page = await browser.newPage(),
  errors = [],
  checks = []
page.setDefaultTimeout(12000)
page.on("pageerror", (e) => errors.push(e.message))
await page.addInitScript(() => {
  const audios = [],
    plays = [],
    Original = window.Audio,
    latest = new WeakMap()
  window.__audioEvidence = { audios, plays }
  window.Audio = function Audio(src) {
    const a = new Original(src)
    audios.push(a)
    for (const event of ["playing", "timeupdate", "ended", "pause", "error"]) {
      a.addEventListener(event, () => {
        const attempt = latest.get(a)

        if (attempt && attempt.src === a.getAttribute("src")) {
          attempt.samples.push({
            event,
            at: performance.now(),
            time: a.currentTime,
            ready: a.readyState,
            paused: a.paused,
            ended: a.ended,
            volume: a.volume,
          })
        }
      })
    }

    return a
  }
  window.Audio.prototype = Original.prototype
  const { play } = HTMLMediaElement.prototype
  HTMLMediaElement.prototype.play = function recordMediaPlay() {
    if (this instanceof HTMLAudioElement) {
      const attempt = {
        at: performance.now(),
        src: this.getAttribute("src"),
        volume: this.volume,
        timeAtPlay: this.currentTime,
        samples: [],
      }
      plays.push(attempt)
      latest.set(this, attempt)
    }

    const pending = play.call(this)
    const attempt = latest.get(this)

    if (attempt) {
      pending.then(
        () => {
          attempt.resolvedAt = performance.now()
        },
        (error) => {
          attempt.rejectedAt = performance.now()
          attempt.errorName = error?.name
        },
      )
    }

    return pending
  }
})
const snap = () =>
  page.evaluate(() =>
    window.__audioEvidence.audios.map((a, i) => ({
      i,
      src: a.getAttribute("src"),
      time: a.currentTime,
      duration: a.duration,
      paused: a.paused,
      ended: a.ended,
      volume: a.volume,
      ready: a.readyState,
      error: a.error?.message,
    })),
  )
const delay = (ms) => page.waitForTimeout(ms)
const verify = (name, ok, evidence) => {
  checks.push({ name, ok, evidence })

  if (!ok) {
    throw new Error(name)
  }
}
const result = {
  mode,
  browserName,
  sections: [...sections],
  effectStart: Number(process.env.AUDIO_QA_EFFECT_START ?? 0),
  sourceSha256: hash(
    path.join(root, "extensions/src/presentation/audio-cue-player.tsx"),
  ),
  startedAt: new Date().toISOString(),
}

try {
  if (mode.startsWith("catalogue-transport")) {
    result.catalogueSources = {
      hook: hash(
        path.join(
          root,
          "extensions/src/site/web/marketing/use-catalogue-audio.ts",
        ),
      ),
      resolver: hash(
        path.join(
          root,
          "extensions/src/site/web/marketing/catalogue-audio-policy.ts",
        ),
      ),
    }
    let catalogueQuery = ""

    if (mode.includes("pending")) {
      catalogueQuery = "?slow=1"
    } else if (mode.includes("fade")) {
      catalogueQuery = "?fade=1"
    }

    await page.goto(`${origin}${catalogueQuery}`)
    await page.waitForFunction(() => window.catalogueTransport?.ready)
    verify(
      "Authored gallery transport mounts silently",
      (await snap()).every((a) => a.paused),
      await snap(),
    )

    if (mode.includes("fade")) {
      const isScene = mode.includes("scene")
      await page.getByTestId(isScene ? "start-scene" : "start-stage").click()
      await page.waitForFunction(
        (offset) =>
          window.__audioEvidence.audios.some(
            (a) =>
              !a.paused && a.currentTime > offset + 0.04 && a.readyState >= 2,
          ),
        isScene ? 3.5 : 2,
        { polling: 10 },
      )
      const initial = (await snap()).find((a) => !a.paused && a.time > 0)
      const target = isScene ? 0.875 : 1
      verify(
        "Authored fade begins below final gain",
        initial && initial.volume < target * 0.6,
        { initial, target },
      )
      await delay(400)
      const middle = (await snap()).find((a) => !a.paused && a.time > 0)
      verify(
        "Authored fade gain rises while media advances",
        middle.volume > initial.volume &&
          middle.volume < target &&
          middle.time > initial.time,
        { initial, middle, target },
      )
      await delay(1000)
      const settled = (await snap()).find((a) => !a.paused && a.time > 0)
      verify(
        "Authored fade reaches calibrated target",
        Math.abs(settled.volume - target) < 0.02,
        { settled, target },
      )
    } else if (mode.includes("mute")) {
      await page.getByTestId("start-stage").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) => !a.paused && a.currentTime > 2.35 && a.readyState >= 2,
          ),
        null,
        { polling: 20 },
      )
      const before = (await snap()).find((a) => !a.paused)
      const count = await page.evaluate(
        () => window.__audioEvidence.plays.length,
      )
      await page.getByTestId("transport-mute").click()
      await delay(mode.includes("expiry") ? 1550 : 200)
      verify(
        "Mute silences the active excerpt",
        (await snap()).every((a) => a.paused || a.volume === 0),
        await snap(),
      )
      await page.getByTestId("transport-mute").click()
      await delay(120)

      if (mode.includes("expiry")) {
        verify(
          "Unmute does not revive an excerpt completed while muted",
          (await snap()).every((a) => a.paused),
          await snap(),
        )
      } else {
        const after = (await snap()).find((a) => !a.paused)
        verify(
          "Unmute preserves media position and play attempt",
          after &&
            after.time >= before.time &&
            (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
              count,
          { before, after },
        )
        await delay(850)
        verify(
          "Mute does not restart the authored duration limit",
          (await snap()).every((a) => a.paused),
          await snap(),
        )
      }
    } else if (mode.includes("pending")) {
      const first = await page.evaluate(
        () => window.__audioEvidence.plays.length,
      )
      await page.getByTestId("start-stage").click()
      await page.waitForFunction(
        (index) => window.__audioEvidence.plays.length > index,
        first,
        { timeout: 600, polling: 10 },
      )
      const pending = await page.evaluate(() =>
        window.__audioEvidence.plays.at(-1),
      )
      verify(
        "Authored gallery excerpt waits for actual delayed loading",
        pending.src.endsWith("/cutie-patootie.mp3") &&
          !pending.resolvedAt &&
          !pending.rejectedAt,
        pending,
      )
      await page.getByTestId("start-scene").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) => !a.paused && a.currentTime > 3.6 && a.readyState >= 2,
          ),
        null,
        { polling: 20 },
      )
      await delay(1650)
      const abandoned = await page.evaluate(
        (i) => window.__audioEvidence.plays[i],
        first,
      )
      verify(
        "Abandoned pending play cannot close the next scene",
        abandoned.errorName === "AbortError" &&
          (await snap()).some((a) => !a.paused && a.time > 5 && a.volume > 0),
        { abandoned, current: await snap() },
      )
    } else if (mode.includes("offset")) {
      await page.getByTestId("start-stage").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) => !a.paused && a.currentTime > 2.1 && a.readyState >= 2,
          ),
        null,
        { polling: 20 },
      )
      await page.getByTestId("start-scene").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) => !a.paused && a.currentTime > 0.1 && a.readyState >= 2,
          ),
        null,
        { polling: 20 },
      )
      await delay(150)
      const entry = (await snap()).find((a) => !a.paused)
      verify(
        "Custom scene starts at the authored offset",
        entry && entry.time >= 3.5 && entry.time < 4.2,
        { entry, expectedOffset: 3.5 },
      )
      await delay(1550)
      verify(
        "Previous stage deadline cannot stop a new scene",
        (await snap()).some((a) => !a.paused && a.time > 4.7 && a.volume > 0),
        await snap(),
      )
    } else {
      await page.getByTestId("start-stage").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) => !a.paused && a.currentTime > 2.1 && a.readyState >= 2,
          ),
        null,
        { polling: 20 },
      )
      verify(
        "Explicit Start decodes at authored stage offset",
        true,
        await snap(),
      )
      await delay(1750)
      verify(
        "Authored maximum duration stops looping gallery music",
        (await snap()).every((a) => a.paused),
        await snap(),
      )
      await page.getByTestId("transport-mute").click()
      await page.getByTestId("transport-mute").click()
      await delay(150)
      verify(
        "Unmute does not restart a completed authored excerpt",
        (await snap()).every((a) => a.paused),
        await snap(),
      )
    }

    await page.getByTestId("transport-close").click()
    await delay(100)
    verify(
      "Authored gallery transport releases audio on close",
      (await snap()).every((a) => a.paused && !a.src),
      await snap(),
    )
  } else if (mode.startsWith("autoplay-scope")) {
    const boundary = process.env.AUDIO_QA_BOUNDARY ?? "screen"
    result.boundary = boundary
    const patch = (n) => {
      if (boundary === "epoch") {
        return { epoch: n + 1 }
      }

      if (boundary === "context") {
        return { audioContext: n === 1 ? "gallery-preview" : "gameplay" }
      }

      return { screenKey: `scope-${n}` }
    }
    await page.goto(`${origin}?autoplayProbe=1`, { waitUntil: "networkidle" })
    await page.getByTestId("host-enable-audio").waitFor({ state: "visible" })
    const blocked = await page.evaluate(() => window.__audioEvidence.plays)
    verify(
      "Browser actually rejects autoplay before consent",
      blocked.some((p) => p.errorName === "NotAllowedError") &&
        (await snap()).every((a) => a.paused),
      { blocked, audio: await snap() },
    )
    await page.evaluate((p) => window.audioQa.configure(p), patch(1))
    const count = await page.evaluate(() => window.__audioEvidence.plays.length)
    await page.getByTestId("host-enable-audio").click()
    await delay(180)
    verify(
      `Unlock never resurrects the abandoned ${boundary} effect`,
      (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
        count && (await snap()).every((a) => a.paused),
      await snap(),
    )
    await page.evaluate(() =>
      window.audioQa.emit("round-launch", "after-real-gesture"),
    )
    await page.waitForFunction(
      () =>
        window.__audioEvidence.audios.some(
          (a) =>
            a.getAttribute("src") === "/tadazz-show/music/cutie-patootie.mp3" &&
            !a.paused &&
            a.currentTime > 0.1 &&
            a.volume > 0,
        ),
      null,
      { polling: 20 },
    )
    verify("A new effect decodes after explicit unlock", true, await snap())
    await page.evaluate(() =>
      window.audioQa.configure({ paused: true, autoPlay: false }),
    )
    const beforeSilent = await page.evaluate(
      () => window.__audioEvidence.plays.length,
    )
    await page.evaluate(() =>
      window.audioQa.emit("round-launch", "silent-preview"),
    )
    await delay(120)
    verify(
      "Silent paused preview emits no playback request",
      (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
        beforeSilent && (await snap()).every((a) => a.paused),
      await snap(),
    )
    const delayed = "/tadazz-show/music/cutie-patootie.mp3?qaDelayMs=900"
    await page.evaluate((url) => {
      const audio = window.audioQa.audio()
      audio.effects = { "round-launch": { mode: "custom", url, volume: 0.4 } }
      window.audioQa.configure({
        paused: false,
        autoPlay: true,
        audioExtras: audio,
      })
    }, delayed)
    await page.getByTestId("request-effect").click()
    const pending = await page.evaluate(() =>
      window.__audioEvidence.plays.at(-1),
    )
    verify(
      "Real delayed media leaves a pending play promise",
      pending.src === delayed && !pending.resolvedAt && !pending.rejectedAt,
      pending,
    )
    await page.evaluate((p) => window.audioQa.configure(p), patch(2))
    await delay(1150)
    const settled = await page.evaluate(() =>
      window.__audioEvidence.plays.at(-1),
    )
    verify(
      "Late play cancellation cannot restart audio or report blocked",
      settled.errorName === "AbortError" &&
        (await snap()).every((a) => a.paused) &&
        !(await page.getByTestId("host-enable-audio").isVisible()),
      { settled, audio: await snap() },
    )
    await page.evaluate(() => window.audioQa.unmount())
    await delay(100)
    verify(
      "Unmount pauses and releases all media sources",
      (await snap()).every((a) => a.paused && !a.src),
      await snap(),
    )
  } else if (mode.startsWith("native-transition")) {
    if (mode.includes("catalogue")) {
      result.catalogueHookSha256 = hash(
        path.join(
          root,
          "extensions/src/site/web/marketing/use-catalogue-audio.ts",
        ),
      )
    }

    await page.goto(origin)
    await page.waitForFunction(() => window.nativeQa?.ready)
    await page.getByTestId("old-screen-cue").click()
    await page.waitForFunction(
      () =>
        window.__audioEvidence.audios.some(
          (a) =>
            a.getAttribute("src") === "/tadazz-show/music/cutie-patootie.mp3" &&
            !a.paused &&
            a.currentTime > 0.1,
        ),
      null,
      { polling: 20 },
    )
    verify("Native previous-screen effect advances", true, await snap())
    await page.getByTestId("native-transition").click()
    await page.waitForFunction(
      () =>
        window.__audioEvidence.audios.some(
          (a) =>
            a.getAttribute("src") === "/tadazz-show/music/epic-main-menu.mp3" &&
            !a.paused &&
            a.currentTime > 0.1 &&
            a.volume > 0,
        ),
      null,
      { polling: 20, timeout: 3000 },
    )
    verify(
      "Native layout entrance cue survives screen boundary",
      true,
      await snap(),
    )
    verify(
      "Native transition cancels the old screen effect",
      (await snap())
        .filter((a) => a.src === "/tadazz-show/music/cutie-patootie.mp3")
        .every((a) => a.paused),
      await snap(),
    )

    if (mode.includes("catalogue-shared")) {
      await page.getByTestId("participant-cue").click()
      await page.waitForFunction(
        () =>
          window.__audioEvidence.audios.some(
            (a) =>
              a.getAttribute("src") === "/sounds/tadazz-confirm-20261108.mp3" &&
              !a.paused &&
              a.currentTime > 0.025 &&
              a.volume > 0,
          ),
        null,
        { polling: 10 },
      )
      verify(
        "Shared gallery owner preserves participant effects",
        true,
        await snap(),
      )
      const count = await page.evaluate(
        () => window.__audioEvidence.plays.length,
      )
      await page.getByTestId("foreign-cue").click()
      await delay(100)
      verify(
        "Foreign surface events cannot trigger gallery audio",
        (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
          count,
        await snap(),
      )
      await page.getByTestId("gallery-timer").click()
      await delay(100)
      verify(
        "Shared gallery owner still suppresses timer completion",
        (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
          count,
        await snap(),
      )
      await page.getByTestId("native-close").click()
      await delay(100)
      verify(
        "Shared gallery owner releases all channels",
        (await snap()).every((a) => a.paused && !a.src),
        await snap(),
      )
      const closedCount = await page.evaluate(
        () => window.__audioEvidence.plays.length,
      )
      await page.evaluate(() => window.nativeQa.emit("answer-submitted"))
      await delay(120)
      verify(
        "A late callback from a closed preview cannot restart audio",
        (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
          closedCount && (await snap()).every((a) => a.paused && !a.src),
        await snap(),
      )
    }
  } else {
    await page.goto(origin)
    await page.waitForFunction(() => window.audioQa?.ready)
    await page.evaluate(() => {
      const a = window.audioQa.audio()
      a.effects = {
        "round-launch": {
          mode: "custom",
          url: "/tadazz-show/music/cutie-patootie.mp3",
          volume: 0.4,
        },
      }
      window.audioQa.configure({ audioExtras: a })
    })
    await delay(40)
    await page.evaluate(() => window.audioQa.emit("round-launch", "leak-probe"))
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="host-enable-audio"]') ||
        window.__audioEvidence.audios.some(
          (a) => !a.paused && a.currentTime > 0.1 && a.volume > 0,
        ),
      null,
      { timeout: 15000 },
    )

    if (await page.getByTestId("host-enable-audio").isVisible()) {
      await page.getByTestId("host-enable-audio").click()
    }

    await page.waitForFunction(
      () =>
        window.__audioEvidence.audios.some(
          (a) => !a.paused && a.currentTime > 0.1 && a.volume > 0,
        ),
      null,
      { timeout: 15000 },
    )
    const beforeScreenChange = await snap()
    verify(
      "Effect decodes and advances before screen change",
      beforeScreenChange.some(
        (a) =>
          a.src === "/tadazz-show/music/cutie-patootie.mp3" &&
          !a.paused &&
          a.time > 0.1 &&
          a.volume > 0,
      ),
      beforeScreenChange,
    )
    await page.evaluate(() =>
      window.audioQa.configure({ screenKey: "screen-2" }),
    )
    await delay(150)
    const afterScreenChange = await snap()
    verify(
      "Changing screen cancels previous one-shots",
      afterScreenChange.every((a) => a.paused || a.volume === 0),
      afterScreenChange,
    )

    if (mode.includes("matrix")) {
      const configure = async (patch) => {
        await page.evaluate((p) => window.audioQa.configure(p), patch)
        await delay(60)
      }
      const waitPlaying = async (playbackUrl, afterPlayIndex) => {
        const args = { url: playbackUrl, after: afterPlayIndex }
        const observed = ({ url, after }) => {
          if (after !== undefined) {
            return window.__audioEvidence.plays
              .slice(after)
              .some(
                (p) =>
                  p.src === url &&
                  p.samples.some(
                    (s) =>
                      s.time - p.timeAtPlay > 0.025 &&
                      s.ready >= 2 &&
                      s.at - p.at >= 25,
                  ),
              )
          }

          return window.__audioEvidence.audios.some(
            (a) =>
              a.getAttribute("src") === url &&
              !a.paused &&
              a.currentTime > 0.025 &&
              a.readyState >= 2,
          )
        }
        await page.waitForFunction(
          ({ url, after }) =>
            document.querySelector('[data-testid="host-enable-audio"]') ||
            (after !== undefined
              ? window.__audioEvidence.plays
                  .slice(after)
                  .some(
                    (p) =>
                      p.src === url &&
                      p.samples.some(
                        (s) =>
                          s.time - p.timeAtPlay > 0.025 &&
                          s.ready >= 2 &&
                          s.at - p.at >= 25,
                      ),
                  )
              : window.__audioEvidence.audios.some(
                  (a) =>
                    a.getAttribute("src") === url &&
                    !a.paused &&
                    a.currentTime > 0.025 &&
                    a.readyState >= 2,
                )),
          args,
          { timeout: 12000, polling: 20 },
        )

        if (await page.getByTestId("host-enable-audio").isVisible()) {
          await page.getByTestId("host-enable-audio").click()
        }

        await page.waitForFunction(observed, args, {
          timeout: 12000,
          polling: 20,
        })
        const current = (await snap()).find((a) => a.src === playbackUrl)
        const attempt =
          afterPlayIndex === undefined
            ? undefined
            : await page.evaluate(
                ({ url, after }) =>
                  window.__audioEvidence.plays
                    .slice(after)
                    .find(
                      (p) =>
                        p.src === url &&
                        p.samples.some(
                          (s) =>
                            s.time - p.timeAtPlay > 0.025 &&
                            s.ready >= 2 &&
                            s.at - p.at >= 25,
                        ),
                    ),
                args,
              )

        return { ...current, attempt }
      }
      let epoch = 2
      const inventory = await page.evaluate(() => window.audioQa.inventory())
      result.inventory = inventory
      verify(
        "Catalog covers nine music roles, nine cues and32 semantic effects",
        inventory.music.length === 9 &&
          inventory.cues.length === 9 &&
          inventory.effects.length === 32,
        {
          music: inventory.music.length,
          cues: inventory.cues.length,
          effects: inventory.effects.length,
        },
      )
      await page.evaluate(() =>
        window.audioQa.configure({ audioExtras: window.audioQa.audio() }),
      )
      await delay(60)

      if (sections.has("effects")) {
        for (const { id, setting } of inventory.effects.slice(
          Number(process.env.AUDIO_QA_EFFECT_START ?? 0),
        )) {
          await configure({ epoch: (epoch += 1), screenKey: `effect-${id}` })
          const beforePlays = await page.evaluate(
            () => window.__audioEvidence.plays.length,
          )
          await page.evaluate(
            (n) => window.audioQa.emit(n, `matrix-effect-${n}`),
            id,
          )

          if (!setting?.url || setting.volume === 0) {
            await delay(100)
            verify(
              `Explicit silence for effect ${id}`,
              (await page.evaluate(
                () => window.__audioEvidence.plays.length,
              )) === beforePlays,
              setting,
            )
          } else {
            const active = await waitPlaying(setting.url, beforePlays)
            verify(
              `Decoded semantic effect ${id}`,
              Boolean(active) && active.volume > 0,
              { ...active, expected: setting.url },
            )
          }
        }
      }

      if (sections.has("scopes")) {
        for (const transition of [
          { screenKey: "next-screen" },
          { activeCardKey: "next-question" },
          { epoch: (epoch += 1) },
          { gameId: "next-game" },
          {
            scenePlayback: {
              completionScope: "new-authored-scene",
              startedAt: Date.now(),
              elapsedMs: 0,
            },
          },
        ]) {
          await configure({
            audioExtras: await page.evaluate(() => {
              const a = window.audioQa.audio()
              a.effects = {
                "round-launch": {
                  mode: "custom",
                  url: "/tadazz-show/music/cutie-patootie.mp3",
                  volume: 0.4,
                },
              }

              return a
            }),
            epoch: (epoch += 1),
          })
          await page.evaluate(
            (i) => window.audioQa.emit("round-launch", `scope-${i}`),
            epoch,
          )
          await waitPlaying("/tadazz-show/music/cutie-patootie.mp3")
          await configure(transition)
          verify(
            `Cancel stale effect on ${Object.keys(transition)[0]}`,
            (await snap()).every((a) => a.paused || a.volume === 0),
            await snap(),
          )
        }
      }

      await page.evaluate(() =>
        window.audioQa.configure({
          audioExtras: window.audioQa.audio(),
          scenePlayback: undefined,
          showTrack: undefined,
          cueId: undefined,
          phase: "scene",
          paused: false,
          autoPlay: true,
          audioContext: "gameplay",
        }),
      )
      await delay(60)

      if (sections.has("music")) {
        for (const { id } of inventory.music) {
          await configure({
            soundtrackSlot: id,
            continuityKey: `music-${id}`,
            screenKey: `music-${id}`,
            epoch: (epoch += 1),
          })
          const url = await page
            .getByTestId("audio-cue-player-state")
            .getAttribute("data-audio-url")
          const active = await waitPlaying(url)
          await delay(750)
          const state = await snap(),
            playing = state.filter((a) => !a.paused && a.volume > 0)
          verify(
            `Music ${id} decodes with one settled background owner`,
            playing.length === 1 && playing[0].src === url,
            { url, active, settled: playing },
          )
        }
      }

      await configure({
        soundtrackSlot: undefined,
        continuityKey: undefined,
        stageOwnsReveal: false,
      })

      if (sections.has("cues")) {
        for (const { id, setting } of inventory.cues) {
          const beforePlays = await page.evaluate(
            () => window.__audioEvidence.plays.length,
          )
          await configure({
            cueId: id,
            screenKey: `cue-${id}`,
            epoch: (epoch += 1),
          })
          const url = await page
            .getByTestId("audio-cue-player-state")
            .getAttribute("data-audio-url")
          const active = await waitPlaying(url, beforePlays)
          verify(
            `Decoded legacy cue ${id}`,
            active.volume > 0 && url === setting.url,
            { active, url, expected: setting.url },
          )
        }
      }

      await configure({ cueId: undefined })

      if (sections.has("controls")) {
        await configure({
          soundtrackSlot: "lobby",
          continuityKey: "control-lobby",
          screenKey: "control-lobby",
          epoch: (epoch += 1),
        })
        const url = await page
          .getByTestId("audio-cue-player-state")
          .getAttribute("data-audio-url")
        await waitPlaying(url)
        await delay(800)
        const normal = (await snap()).find((a) => a.src === url && !a.paused)
        await configure({ hasCompetingMedia: true })
        const ducked = (await snap()).find((a) => a.src === url && !a.paused)
        verify(
          "Foreground media ducks continuing background",
          Boolean(normal) &&
            Boolean(ducked) &&
            Math.abs(ducked.volume / normal.volume - 0.22) < 0.02,
          { normal, ducked },
        )
        await configure({ hasCompetingMedia: false })
        const restored = (await snap()).find((a) => a.src === url && !a.paused)
        verify(
          "Background restores after foreground media",
          Math.abs(restored.volume - normal.volume) < 0.01 &&
            restored.time >= normal.time,
          { normal, restored },
        )
        await page.getByTestId("host-toggle-audio-pause").click()
        await delay(100)
        const paused = (await snap()).find((a) => a.src === url)
        await delay(300)
        const held = (await snap()).find((a) => a.src === url)
        verify(
          "Host pause retains actual media position",
          paused.paused &&
            held.paused &&
            Math.abs(held.time - paused.time) < 0.025,
          { paused, held },
        )
        await page.getByTestId("host-toggle-audio-pause").click()
        await waitPlaying(url)
        await delay(200)
        const resumed = (await snap()).find((a) => a.src === url && !a.paused)
        verify(
          "Host resume advances existing position",
          resumed.time > held.time + 0.04,
          { held, resumed },
        )
        await page.getByTestId("host-toggle-audio-mute").click()
        await delay(80)
        verify(
          "Mute silences all active channels",
          (await snap()).every((a) => a.paused || a.volume === 0),
          await snap(),
        )
        await page.getByTestId("host-toggle-audio-mute").click()
        await delay(100)
        await page.getByTestId("host-audio-volume").fill("0.4")
        await delay(80)
        const volume = (await snap()).find((a) => a.src === url && !a.paused)
        verify(
          "Master volume affects actual background gain",
          Math.abs(volume.volume - normal.volume * 0.4) < 0.015,
          { normal, volume },
        )
        await page.getByTestId("host-audio-track-select").selectOption("finale")
        await delay(850)
        const picked = await page
          .getByTestId("audio-cue-player-state")
          .getAttribute("data-audio-url")
        await waitPlaying(picked)
        verify(
          "Host live selection changes recording without persistence",
          picked !== url,
          { before: url, picked },
        )
        await configure({ screenKey: "after-manual", epoch: (epoch += 1) })
        await delay(850)
        verify(
          "Next screen resumes automatic soundtrack",
          (await page
            .getByTestId("audio-cue-player-state")
            .getAttribute("data-audio-url")) === url,
          {
            expected: url,
            actual: await page
              .getByTestId("audio-cue-player-state")
              .getAttribute("data-audio-url"),
          },
        )
        await page.evaluate(() =>
          window.audioQa.configure({
            showTrack: null,
            soundtrackSlot: undefined,
            cueId: undefined,
            phase: "scene",
            audioContext: "gallery-preview",
            audioExtras: window.audioQa.audio(),
          }),
        )
        await delay(80)
        for (const event of ["timer-ended", "vote-locked"]) {
          const before = await page.evaluate(
            () => window.__audioEvidence.plays.length,
          )
          await page.evaluate(
            (n) => window.audioQa.emit(n, `gallery-suppressed-${n}`),
            event,
          )
          await delay(100)
          verify(
            `Gallery suppresses ${event} before defaults/overrides`,
            (await page.evaluate(() => window.__audioEvidence.plays.length)) ===
              before,
            {
              event,
              before,
              after: await page.evaluate(
                () => window.__audioEvidence.plays.length,
              ),
            },
          )
        }
        await configure({ audioContext: "gameplay", epoch: (epoch += 1) })
        await page.evaluate(() =>
          window.audioQa.emit("timer-ended", "gameplay-positive"),
        )
        await waitPlaying("/sounds/tadazz-timer-end-368edc1d9522.mp3")
        verify(
          "Editor/live keep decoded timer completion cue",
          true,
          await snap(),
        )
        await configure({ screenKey: "stop-timer-effect", epoch: (epoch += 1) })
        verify(
          "Skipping cancels timer end and clears ducking",
          (await snap()).every((a) => a.paused || a.volume === 0) &&
            (await page
              .getByTestId("audio-cue-player-state")
              .getAttribute("data-sfx-ducked")) === "false",
          await snap(),
        )
      }

      if (sections.has("duration")) {
        await page.evaluate(() => {
          const audio = window.audioQa.audio()
          audio.soundtrack.voting = {
            mode: "media",
            url: "/tadazz-show/music/cutie-patootie.mp3",
            volume: 0.35,
            loop: true,
            fadeMs: 0,
            startOffsetSeconds: 0,
            maxDurationMs: 1400,
          }
          window.audioQa.configure({
            showTrack: undefined,
            soundtrackSlot: "voting",
            screenKey: "duration-check",
            audioExtras: audio,
          })
        })
        await waitPlaying("/tadazz-show/music/cutie-patootie.mp3")
        await delay(1700)
        const limited = (await snap()).filter(
          (a) =>
            a.src === "/tadazz-show/music/cutie-patootie.mp3" && a.time > 1,
        )
        verify(
          "Authored voting duration stops actual looping media",
          limited.length > 0 && limited.every((a) => a.paused && a.time < 1.7),
          limited,
        )
      }

      await page.goto("about:blank")
      verify("Page teardown completes", true, { pageErrors: errors })
    }
  }

  result.ok = true
} catch (e) {
  result.ok = false
  result.failure = String(e)
  result.failureAudio = await snap()
  result.playCalls = await page.evaluate(() => window.__audioEvidence?.plays)
} finally {
  result.checks = checks
  result.errors = errors
  result.finishedAt = new Date().toISOString()
  fs.writeFileSync(
    path.join(dir, `${mode}-${browserName}.json`),
    JSON.stringify(result, null, 2),
  )
  console.log(JSON.stringify(result))
  await browser.close()
  server.close()

  if (!result.ok) {
    process.exitCode = 1
  }
}
