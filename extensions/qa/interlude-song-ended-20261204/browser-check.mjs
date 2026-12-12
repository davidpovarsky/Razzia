import assert from "node:assert/strict"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile, symlink } from "node:fs/promises"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const evidence = path.join(root, ".wave-interlude-evidence/browser")
await mkdir(evidence, { recursive: true })
await symlink(
  path.join(root, "extensions/node_modules"),
  path.join(evidence, "node_modules"),
  "dir",
).catch((error) => {
  if (error.code !== "EEXIST") {
    throw error
  }
})
const alias = Object.fromEntries(
  ["extensions", "common", "socket", "web"].map((name) => [
    `@razzia/${name}`,
    path.join(
      root,
      name === "extensions" ? "extensions/src" : `packages/${name}/src`,
    ),
  ]),
)
await build({
  entryPoints: [path.join(here, "server-fixture.ts")],
  outfile: path.join(evidence, "server.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  alias,
  target: "node22",
})
await build({
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(evidence, "fixture.mjs"),
  bundle: true,
  platform: "browser",
  format: "esm",
  alias,
  jsx: "automatic",
  target: "es2022",
  loader: {
    ".css": "empty",
    ".svg": "dataurl",
    ".png": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const controller = createRequire(import.meta.url)(
  path.join(evidence, "server.cjs"),
)
const js = await readFile(path.join(evidence, "fixture.mjs"))
const rate = 22050,
  seconds = 2.4,
  samples = Math.floor(rate * seconds)
const wav = Buffer.alloc(44 + samples * 2)
wav.write("RIFF", 0)
wav.writeUInt32LE(36 + samples * 2, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(samples * 2, 40)
for (let n = 0; n < samples; n += 1) {
  wav.writeInt16LE(
    Math.round(Math.sin((n * 2 * Math.PI * 440) / rate) * 900),
    44 + n * 2,
  )
}
const server = createServer(async (req, res) => {
  if (req.url === "/media/missing.wav") {
    res.writeHead(404)
    res.end()

    return
  }

  if (
    req.url === "/media/song.wav" ||
    req.url === "/media/delayed.wav" ||
    req.url === "/media/override.wav" ||
    req.url.startsWith("/sounds/") ||
    req.url.startsWith("/tadazz-show/music/")
  ) {
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "")
    const start = range ? Number(range[1]) : 0
    const end = range?.[2]
      ? Math.min(Number(range[2]), wav.length - 1)
      : wav.length - 1

    if (start > end || start >= wav.length) {
      res.writeHead(416, { "Content-Range": `bytes */${wav.length}` })
      res.end()

      return
    }

    const chunk = wav.subarray(start, end + 1)
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "audio/wav",
      "Content-Length": chunk.length,
      "Accept-Ranges": "bytes",
      ...(range
        ? { "Content-Range": `bytes ${start}-${end}/${wav.length}` }
        : {}),
    })

    if (req.url === "/media/delayed.wav") {
      setTimeout(() => res.end(chunk), 1200)
    } else {
      res.end(chunk)
    }

    return
  }

  if (req.url === "/fixture.mjs") {
    res.writeHead(200, { "Content-Type": "text/javascript" })
    res.end(js)

    return
  }

  if (["/reset", "/snapshot", "/command"].includes(req.url)) {
    const chunks = []
    for await (const chunk of req) {
      chunks.push(chunk)
    }
    const body = chunks.length
      ? JSON.parse(Buffer.concat(chunks).toString())
      : {}
    const data = (() => {
      if (req.url === "/reset") {
        return controller.reset(body)
      }

      if (req.url === "/command") {
        return controller.command(body)
      }

      return controller.snapshot()
    })()
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify(data))

    return
  }

  if (req.url !== "/") {
    res.writeHead(204)
    res.end()

    return
  }

  res.writeHead(200, { "Content-Type": "text/html" })
  res.end(
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>',
  )
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } })
page.setDefaultTimeout(6000)
const errors = [],
  checks = [],
  captures = []
page.on("pageerror", (error) => errors.push(String(error)))
const record = (message) => checks.push(message)
const step = (index) =>
  page.waitForFunction(
    (expected) =>
      document.querySelector("#state")?.getAttribute("data-step") ===
      String(expected),
    index,
  )
const reset = async (options) => {
  await page.evaluate((value) => window.fixtureReset(value), options)
  await step(0)
}
const playing = () =>
  page.waitForFunction(() =>
    window.observedAudio.some(
      (audio) =>
        audio.src.endsWith("/media/song.wav") &&
        !audio.paused &&
        !audio.seeking &&
        audio.readyState >= 2 &&
        audio.currentTime > 0.08,
    ),
  )
const activeCount = () =>
  page.evaluate(
    () =>
      window.observedAudio.filter(
        (a) =>
          !a.paused &&
          (a.src.endsWith("/media/song.wav") ||
            a.src.endsWith("/media/delayed.wav") ||
            a.src.endsWith("/media/override.wav")),
      ).length,
  )
const capture = async (name) => {
  const target = path.join(evidence, `${name}.png`)
  await page.screenshot({ path: target })
  const bytes = await readFile(target)
  captures.push({
    name,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  })
}
let failure = undefined

try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.click("#start")
  await playing()
  assert.equal(await activeCount(), 1)
  record("one real decoded background song in the shared engine")
  await page.waitForTimeout(1100)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "0")
  record("onMediaEnd outlives the one-second visual duration")
  await step(1)
  assert.equal(
    await page.evaluate(
      () =>
        window.audioCommands.filter((c) => c.payload.reason === "mediaEnded")
          .length,
    ),
    1,
  )
  record(
    "natural WAV ended advances the production session/coordinator exactly once",
  )
  assert.equal(await activeCount(), 0)
  record("next silent scene disposes the outgoing song")
  await capture("natural-song-ended")

  await reset({ mode: "manual" })
  await playing()
  await page.locator('[data-testid="host-audio-volume"]').evaluate((input) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, "0.4")
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await page.waitForTimeout(150)
  assert.equal(
    await page.evaluate(
      () =>
        window.observedAudio.find(
          (a) => a.src.endsWith("/media/song.wav") && !a.paused,
        )?.volume,
    ),
    0.2,
  )
  await page.click('[data-testid="host-toggle-audio-mute"]')
  assert.equal(
    await page.evaluate(
      () =>
        window.observedAudio.find(
          (a) => a.src.endsWith("/media/song.wav") && !a.paused,
        )?.volume,
    ),
    0,
  )
  await page.click('[data-testid="host-toggle-audio-mute"]')
  await page.click('[data-testid="host-toggle-audio-pause"]')
  assert.equal(await activeCount(), 0)
  await page.click('[data-testid="host-toggle-audio-pause"]')
  await playing()
  record(
    "actual host volume, mute and audio pause/resume control the one engine",
  )
  await page.selectOption(
    '[data-testid="host-audio-track-select"]',
    "media:override.wav",
  )
  await page.waitForFunction(() =>
    window.observedAudio.some(
      (a) =>
        a.src.endsWith("/media/override.wav") &&
        !a.paused &&
        a.currentTime > 0.08,
    ),
  )
  assert.equal(await activeCount(), 1)
  record(
    "authorized saved upload can be selected without a second playback owner",
  )
  await page.waitForTimeout(2600)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "0")
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record("manual/live music choice ending does not advance or persist the show")
  await page.selectOption('[data-testid="host-audio-track-select"]', "")
  assert.equal(
    await page.locator('[data-testid="host-audio-track-select"]').inputValue(),
    "",
  )
  record("Automatic restores the saved setting")
  await page.waitForTimeout(200)
  assert.equal(await activeCount(), 0)
  record(
    "Automatic does not restart an authored one-shot whose scene clock already elapsed",
  )
  await capture("host-song-controls")

  await reset({ repeat: true })
  await playing()
  await page.evaluate(() => {
    const audio = window.observedAudio.find(
      (a) => a.src.endsWith("/media/song.wav") && !a.paused,
    )
    window.staleEnded = audio?.onended?.bind(audio)
  })
  await page.click("#next")
  await step(1)
  await playing()
  await page.evaluate(() => window.staleEnded?.())
  await page.waitForTimeout(150)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "1")
  assert.equal(await activeCount(), 1)
  record(
    "skip cancels the old song; its queued ended cannot advance a new scene using the same URL",
  )
  await page.click("#pause")
  await page.waitForFunction(
    () =>
      document.querySelector("#state")?.getAttribute("data-paused") === "true",
  )
  assert.equal(await activeCount(), 0)
  await page.waitForTimeout(900)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "1")
  await page.click("#resume")
  await playing()
  record("authoritative show pause freezes song and scene progression")

  await reset({})
  await playing()
  await page.waitForTimeout(350)
  await page.click("#pause")
  await page.waitForFunction(
    () =>
      document.querySelector("#state")?.getAttribute("data-paused") === "true",
  )
  const pausedPosition = await page.evaluate(
    () =>
      window.observedAudio
        .filter((a) => a.src.endsWith("/media/song.wav"))
        .at(-1).currentTime,
  )
  await page.waitForTimeout(1200)
  const beforePausedReconnect = await page.evaluate(
    () => window.observedAudio.length,
  )
  await page.click("#reconnect")
  await page.waitForFunction(
    ({ minimum, position }) =>
      window.observedAudio
        .slice(minimum)
        .some(
          (a) =>
            a.src.endsWith("/media/song.wav") &&
            a.readyState >= 2 &&
            !a.seeking &&
            Math.abs(a.currentTime - position) < 0.35,
        ),
    { minimum: beforePausedReconnect, position: pausedPosition },
  )
  assert.equal(await activeCount(), 0)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "0")
  record(
    "reconnect during show pause retains frozen song position without playing",
  )
  await capture("paused-song-reconnect")
  await page.click("#resume")
  await playing()
  await step(1)
  assert.equal(
    await page.evaluate(
      () =>
        window.audioCommands.filter((c) => c.payload.reason === "mediaEnded")
          .length,
    ),
    1,
  )
  record(
    "resuming the reconnected paused song advances exactly once at its natural end",
  )

  await reset({ delayed: true, fallback: 7000 })
  await page.waitForFunction(() =>
    window.observedAudio.some((a) => a.src.endsWith("/media/delayed.wav")),
  )
  await page.click("#pause")
  await page.waitForFunction(
    () =>
      document.querySelector("#state")?.getAttribute("data-paused") === "true",
  )
  const delayedFrozenSeconds = await page.evaluate(() =>
    fetch("/snapshot")
      .then((r) => r.json())
      .then((s) => s.extras.sceneElapsedMs / 1000),
  )
  await page.waitForFunction(() =>
    window.observedAudio.some(
      (a) =>
        a.src.endsWith("/media/delayed.wav") && a.readyState >= 2 && !a.seeking,
    ),
  )
  const delayedPosition = await page.evaluate(
    () =>
      window.observedAudio
        .filter((a) => a.src.endsWith("/media/delayed.wav"))
        .at(-1).currentTime,
  )
  assert.ok(Math.abs(delayedPosition - delayedFrozenSeconds) < 0.2)
  assert.equal(await activeCount(), 0)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "0")
  record("late media metadata after Pause uses the current frozen server clock")
  await page.click("#resume")
  await page.waitForFunction(() =>
    window.observedAudio.some(
      (a) =>
        a.src.endsWith("/media/delayed.wav") &&
        !a.paused &&
        a.currentTime > 0.1,
    ),
  )
  await step(1)
  assert.equal(
    await page.evaluate(
      () =>
        window.audioCommands.filter((c) => c.payload.reason === "mediaEnded")
          .length,
    ),
    1,
  )
  record(
    "late-loaded paused song resumes and completes through the same one owner",
  )

  await reset({})
  await playing()
  await page.waitForTimeout(850)
  const beforeReconnect = await page.evaluate(() => window.observedAudio.length)
  await page.click("#reconnect")
  await page.waitForFunction(
    (minimum) =>
      window.observedAudio
        .slice(minimum)
        .some(
          (a) =>
            a.src.endsWith("/media/song.wav") &&
            !a.paused &&
            a.currentTime > 0.75,
        ),
    beforeReconnect,
  )
  assert.equal(await activeCount(), 1)
  record(
    "reconnected presenter resumes the authoritative elapsed song with one owner",
  )
  await page.click("#close")
  assert.equal(await activeCount(), 0)
  record("closing the presenter releases every media element")

  await reset({ role: "player", fallback: 7000 })
  await page.waitForTimeout(500)
  assert.equal(await activeCount(), 0)
  assert.equal(
    await page.locator('[data-testid="host-audio-controls"]').count(),
    0,
  )
  record("player phone has no background music or host controls")
  await reset({ role: "display", fallback: 7000 })
  await playing()
  await page.waitForTimeout(2600)
  assert.equal(await page.locator("#state").getAttribute("data-step"), "0")
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record("display playback has no authority to advance on ended")
  const beforeFinishedReconnect = await page.evaluate(
    () => window.observedAudio.length,
  )
  await page.click("#reconnect")
  await page.waitForFunction(
    (minimum) =>
      window.observedAudio
        .slice(minimum)
        .some(
          (a) =>
            a.src.endsWith("/media/song.wav") &&
            a.readyState >= 2 &&
            !a.seeking,
        ),
    beforeFinishedReconnect,
  )
  await page.waitForTimeout(200)
  assert.equal(await activeCount(), 0)
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record(
    "late reconnect does not restart a completed one-shot or fabricate a natural-ended command",
  )

  await reset({ missing: true, fallback: 1600 })
  await step(1)
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record(
    "missing uploaded file reaches the bounded server fallback without a fake ended",
  )
  await page.evaluate(() => {
    window.blockPlayback = true
  })
  await reset({ fallback: 1600 })
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="audio-cue-player-state"]')
        ?.getAttribute("data-audio-blocked") === "true",
  )
  await capture("autoplay-blocked")
  await step(1)
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record(
    "autoplay denial offers activation and reaches the same bounded fallback",
  )
  await page.evaluate(() => {
    window.blockPlayback = false
  })
  await reset({ loop: true, fallback: 7000 })
  await playing()
  await step(1)
  assert.equal(await page.evaluate(() => window.audioCommands.length), 0)
  record(
    "loop plus onMediaEnd uses fixed-duration semantics; it cannot wait forever",
  )
  assert.deepEqual(errors, [])
  record("no browser runtime errors")
} catch (error) {
  failure = String(error)
} finally {
  const diagnostics = await page
    .evaluate(async () => ({
      state: document.querySelector("#state")?.outerHTML,
      audioState: document.querySelector(
        '[data-testid="audio-cue-player-state"]',
      )?.outerHTML,
      snapshot: await fetch("/snapshot").then((r) => r.json()),
      commands: window.audioCommands,
      audioEvents: window.audioEvents,
      media: window.observedAudio.map((a) => ({
        src: a.getAttribute("src"),
        time: a.currentTime,
        paused: a.paused,
        volume: a.volume,
        error: a.error?.message,
      })),
    }))
    .catch(() => null)
  await writeFile(
    path.join(here, "browser-results.json"),
    `${JSON.stringify(
      {
        at: new Date().toISOString(),
        status: failure ? "failed" : "passed",
        browser: await browser.version(),
        checks,
        captures,
        errors,
        failure,
        diagnostics,
        fixtureSha256: createHash("sha256").update(js).digest("hex"),
        scope:
          "Actual Chromium audio/host controls plus production session/coordinator over loopback; synthetic WAV assets, no production writes; WebKit not installed.",
      },
      null,
      2,
    )}\n`,
  )
  await browser.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

console.log(
  JSON.stringify({
    status: failure ? "failed" : "passed",
    checks: checks.length,
    failure,
    captures,
  }),
)

if (failure) {
  process.exitCode = 1
}
