import { readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url))
const inventory = JSON.parse(
  await readFile(path.join(here, "inventory-files.json"), "utf8"),
)
const { site } = inventory.summary
const items = inventory.items.filter(
  (item) => item.roles.includes("music") || item.roles.includes("sfx"),
)
const allowed = new Map(items.map((item) => [item.url, item]))
const server = createServer(async (req, res) => {
  try {
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405)
      res.end()

      return
    }

    const url = new URL(req.url, "http://127.0.0.1")

    if (url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html" })
      res.end("<!doctype html><title>Catalog decoding</title>")

      return
    }

    if (!allowed.has(url.pathname)) {
      res.writeHead(404)
      res.end()

      return
    }

    const file = path.resolve(site, `.${url.pathname}`)

    if (!file.startsWith(site + path.sep)) {
      res.writeHead(403)
      res.end()

      return
    }

    const bytes = await readFile(file)
    res.writeHead(200, {
      "Content-Type": file.endsWith(".wav") ? "audio/wav" : "audio/mpeg",
      "Content-Length": bytes.length,
    })
    res.end(bytes)
  } catch (error) {
    res.writeHead(500)
    res.end(String(error))
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:${server.address().port}`)
await page.evaluate(() => {
  window.catalogContext = new AudioContext()
})
const report = {
  schema: 1,
  sourceRevision: inventory.summary.sourceRevision,
  browser: browser.version(),
  method:
    "Web Audio decodeAudioData; no audible playback; decoder sample rate may differ from source. RMS/peak are signal measurements, not EBU integrated loudness or listening approval.",
  startedAtUtc: new Date().toISOString(),
  items: [],
  complete: false,
}

try {
  for (const item of items) {
    let result = undefined

    try {
      result = await page.evaluate(async (url) => {
        const response = await fetch(url)

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const buffer = await window.catalogContext.decodeAudioData(
          await response.arrayBuffer(),
        )
        let peak = 0,
          sumSquares = 0,
          first = Infinity,
          last = -1,
          clipped = 0
        const threshold = 0.001
        for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
          const samples = buffer.getChannelData(channel)
          for (let i = 0; i < samples.length; i += 1) {
            const absolute = Math.abs(samples[i])

            if (absolute > peak) {
              peak = absolute
            }

            sumSquares += samples[i] * samples[i]

            if (absolute >= 1) {
              clipped += 1
            }

            if (absolute >= threshold) {
              if (i < first) {
                first = i
              }

              if (i > last) {
                last = i
              }
            }
          }
        }
        const rms = Math.sqrt(
          sumSquares / (buffer.length * buffer.numberOfChannels),
        )

        return {
          decoded: true,
          durationSeconds: buffer.duration,
          decodedSampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          frames: buffer.length,
          peak,
          peakDbfs: peak > 0 ? 20 * Math.log10(peak) : null,
          rms,
          rmsDbfs: rms > 0 ? 20 * Math.log10(rms) : null,
          clippedSamples: clipped,
          leadingSilenceSeconds: Number.isFinite(first)
            ? first / buffer.sampleRate
            : buffer.duration,
          trailingSilenceSeconds:
            last >= 0
              ? (buffer.length - last - 1) / buffer.sampleRate
              : buffer.duration,
          silenceThresholdDbfs: -60,
        }
      }, item.url)
    } catch (error) {
      result = { decoded: false, error: String(error) }
    }

    report.items.push({
      url: item.url,
      sha256: item.actualSha256,
      bytes: item.actualBytes,
      ...result,
    })
    await writeFile(
      path.join(here, "audio-decode.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    )
    console.log(
      JSON.stringify({
        done: report.items.length,
        total: items.length,
        url: item.url,
        decoded: result.decoded,
        durationSeconds: result.durationSeconds,
      }),
    )
  }
  report.complete = true
  report.finishedAtUtc = new Date().toISOString()
  report.passed = report.items.every((item) => item.decoded)
  await writeFile(
    path.join(here, "audio-decode.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  )

  if (!report.passed) {
    process.exitCode = 1
  }
} finally {
  await page
    .evaluate(() => window.catalogContext.close())
    .catch(() => {
      // The audio context may already be closed after a decoder failure.
    })
  await browser.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}
