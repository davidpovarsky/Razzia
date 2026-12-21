import assert from "node:assert/strict"
import { createServer } from "node:http"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const scratch = await mkdtemp(path.join(tmpdir(), "tadazz-audio-browser-"))
const bundle = path.join(scratch, "fixture.js")
await build({
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: bundle,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
  },
  loader: {
    ".css": "empty",
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const sampleRate = 22050,
  seconds = 3,
  samples = sampleRate * seconds
const wav = Buffer.alloc(44 + samples * 2)
wav.write("RIFF", 0)
wav.writeUInt32LE(36 + samples * 2, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(sampleRate, 24)
wav.writeUInt32LE(sampleRate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(samples * 2, 40)
for (let n = 0; n < samples; n += 1) {
  wav.writeInt16LE(
    Math.round(Math.sin((n * 2 * Math.PI * 440) / sampleRate) * 1200),
    44 + n * 2,
  )
}
const js = await readFile(bundle)
const server = createServer((req, res) => {
  if (req.url?.startsWith("/qa/")) {
    res.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": wav.length,
    })
    res.end(wav)

    return
  }

  if (req.url === "/fixture.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" })
    res.end(js)

    return
  }

  res.writeHead(200, { "Content-Type": "text/html" })
  res.end(
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
  )
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const address = server.address()
const url = `http://127.0.0.1:${address.port}/`
const results = []

try {
  for (const [name, type] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    let browser = undefined,
      page = undefined
    const errors = []
    const checks = []
    const record = (check) => checks.push(check)

    try {
      browser = await type.launch({
        headless: true,
        ...(name === "chromium"
          ? {
              args: ["--no-sandbox"],
              ...(process.env.TADAZZ_QA_CHROMIUM
                ? { executablePath: process.env.TADAZZ_QA_CHROMIUM }
                : {}),
            }
          : {}),
      })
      page = await browser.newPage()
      page.setDefaultTimeout(5000)
      page.on("pageerror", (error) => errors.push(String(error)))
      await page.goto(url)
      const played = () =>
        new Promise((resolve) => {
          resolve(page.evaluate(() => [...window.audioPlays]))
        })
      const active = (ending) =>
        new Promise((resolve) => {
          resolve(
            page.evaluate(
              (suffix) =>
                window.observedAudio.some(
                  (a) =>
                    a.src.endsWith(suffix) &&
                    !a.paused &&
                    a.currentTime > 0.05 &&
                    a.volume > 0,
                ),
              ending,
            ),
          )
        })
      await page.click("#shared-reveal")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/reveal.wav") &&
            a.currentTime > 0.05 &&
            !a.paused,
        ),
      )
      record("shared gallery preserves custom reveal with decoded playback")
      const before = (await played()).length
      await page.click("#shared-end")
      await page.click("#shared-lock")
      await page.waitForTimeout(150)
      assert.equal((await played()).length, before)
      record(
        "shared gallery suppresses custom timer expiry and lock including supplied fallback",
      )
      await page.click("#context-gameplay")
      await page.click("#shared-end")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/end.wav") && a.currentTime > 0.05 && !a.paused,
        ),
      )
      record("live/editor custom timer expiry remains audible")
      await page.click("#disable")
      assert.equal(
        await page.evaluate(() =>
          window.observedAudio.some((a) => !a.paused && a.currentTime > 0),
        ),
        false,
      )
      record("shared pause cancels all playback")
      await page.click("#enable")
      await page.click("#mode-catalogue")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/music.wav") &&
            a.currentTime > 0.05 &&
            !a.paused,
        ),
      )
      record("catalogue preserves configured game music with decoded playback")
      const beforeSolo = (await played()).length
      await page.click("#catalogue-end")
      await page.click("#catalogue-lock")
      await page.waitForTimeout(150)
      assert.equal((await played()).length, beforeSolo)
      record("catalogue suppresses timer expiry despite custom card override")
      assert.equal(await active("/qa/music.wav"), true)
      record("timer suppression leaves music playing")
      await page.click("#catalogue-reveal")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/reveal.wav") &&
            a.currentTime > 0.05 &&
            !a.paused,
        ),
      )
      record("catalogue resolves custom game effect through shared engine")
      await page.click("#screen-next")
      assert.equal(await active("/qa/reveal.wav"), false)
      record("screen change stops outgoing effect")
      await page.click("#catalogue-confirm")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/confirm.wav") &&
            a.currentTime > 0.05 &&
            !a.paused,
        ),
      )
      record("player-owned submission confirmation remains playable")
      await page.click("#disable")
      assert.equal(
        await page.evaluate(() =>
          window.observedAudio.some((a) => !a.paused && a.currentTime > 0),
        ),
        false,
      )
      const mutedCount = (await played()).length
      await page.click("#catalogue-reveal")
      assert.equal((await played()).length, mutedCount)
      record("catalogue mute stops music and effects and rejects new playback")
      await page.click("#enable")
      await page.waitForFunction(() =>
        window.observedAudio.some(
          (a) =>
            a.src.endsWith("/qa/music.wav") &&
            a.currentTime > 0.05 &&
            !a.paused,
        ),
      )
      await page.click("#mode-off")
      assert.equal(
        await page.evaluate(() =>
          window.observedAudio.some((a) => !a.paused && a.currentTime > 0),
        ),
        false,
      )
      record("close disposes music and effects")
      assert.deepEqual(errors, [])
      record("no browser runtime errors")
      results.push({ browser: name, status: "passed", checks })
    } catch (error) {
      results.push({
        browser: name,
        status: "failed",
        checks,
        error: String(error),
        errors,
        diagnostics: await page
          ?.evaluate(() => ({
            music: document
              .querySelector("[data-music]")
              ?.getAttribute("data-music"),
            plays: window.audioPlays,
            media: window.observedAudio.map((a) => ({
              src: a.getAttribute("src"),
              time: a.currentTime,
              paused: a.paused,
              volume: a.volume,
              error: a.error?.message,
            })),
          }))
          .catch(() => null),
      })
    } finally {
      await browser?.close()
    }
  }
} finally {
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

const receipt = {
  at: new Date().toISOString(),
  scope:
    "Actual shared and catalogue audio owners with decoded test WAVs; not human audition or full production gallery acceptance",
  results,
}
await writeFile(
  path.join(here, "browser-results.json"),
  JSON.stringify(receipt, null, 2),
)
console.log(JSON.stringify(receipt))

if (results.some((r) => r.status !== "passed")) {
  process.exitCode = 1
}
