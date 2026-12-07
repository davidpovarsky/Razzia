import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, expect } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../.."),
  publicRoot = path.join(root, "packages/web/public")
const prefix = "/tadazz-show/library/20261204/"
const catalogue = JSON.parse(
  await readFile(path.join(publicRoot, prefix, "catalog.json"), "utf8"),
)
const types = new Map(catalogue.items.map((item) => [item.url, item.format]))
for (const [file, type] of [
  ["audition.html", "text/html; charset=utf-8"],
  ["audition.js", "text/javascript"],
  ["audition.css", "text/css"],
  ["catalog.json", "application/json"],
  ["LICENSES.md", "text/plain"],
]) {
  types.set(prefix + file, type)
}
const report = {
  schema: 1,
  startedAtUtc: new Date().toISOString(),
  fixture:
    "Actual public audition page, local immutable catalogue files, native media with real byte ranges, no private API or writes.",
  checks: [],
  audio: [],
  backgrounds: [],
  errors: [],
  complete: false,
}
const save = () =>
  writeFile(
    path.join(here, "catalog-browser-results.json"),
    JSON.stringify(report, null, 2) + "\n",
  )
const mark = (name) => {
  report.checks.push({ name, passed: true })
  console.log(JSON.stringify({ passed: name }))
}
const server = createServer(async (req, res) => {
  try {
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405)
      res.end()

      return
    }

    const pathname = new URL(req.url, "http://127.0.0.1").pathname

    if (pathname === "/favicon.ico") {
      res.writeHead(204)
      res.end()

      return
    }

    if (!types.has(pathname)) {
      res.writeHead(404)
      res.end()

      return
    }

    const file = path.resolve(publicRoot, "." + pathname)

    if (!file.startsWith(publicRoot + path.sep)) {
      res.writeHead(403)
      res.end()

      return
    }

    const bytes = await readFile(file),
      headers = {
        "Content-Type": types.get(pathname),
        "Accept-Ranges": "bytes",
      }
    let start = 0,
      end = bytes.length - 1,
      status = 200

    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)

      if (!match) {
        res.writeHead(416, { "Content-Range": "bytes */" + bytes.length })
        res.end()

        return
      }

      if (match[1]) {
        start = Number(match[1])
        end = match[2] ? Math.min(end, Number(match[2])) : end
      } else if (match[2]) {
        start = Math.max(0, bytes.length - Number(match[2]))
      }

      if (start > end || start >= bytes.length) {
        res.writeHead(416, { "Content-Range": "bytes */" + bytes.length })
        res.end()

        return
      }

      status = 206
      headers["Content-Range"] =
        "bytes " + start + "-" + end + "/" + bytes.length
    }

    headers["Content-Length"] = end - start + 1
    res.writeHead(status, headers)
    res.end(req.method === "HEAD" ? undefined : bytes.subarray(start, end + 1))
  } catch (error) {
    res.writeHead(500)
    res.end(String(error))
  }
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const origin = "http://127.0.0.1:" + server.address().port
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
report.browser = browser.version()
report.origin = origin

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  })
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) &&
    ["GET", "HEAD"].includes(route.request().method())
      ? route.continue()
      : route.abort(),
  )
  page.on("pageerror", (error) => report.errors.push(String(error)))
  await page.goto(origin + prefix + "audition.html")
  await expect(page.locator("[data-play]")).toHaveCount(15)
  assert.equal(
    await page.locator("audio").evaluate((a) => a.getAttribute("src")),
    null,
  )
  mark("audition page opens silently and uses one native media element")
  await page.evaluate(() => {
    window.catalogPlayed = []
    const a = document.querySelector("audio")
    a.addEventListener("playing", () =>
      window.catalogPlayed.push(a.getAttribute("src")),
    )
  })
  for (const category of ["music", "sfx"]) {
    await page.locator('[data-category="' + category + '"]').click()
    for (const item of catalogue.items.filter(
      (item) => item.category === category,
    )) {
      try {
        await page.locator('[data-play="' + item.id + '"]').click()
        await page.waitForFunction(
          (url) => {
            const a = document.querySelector("audio")

            return (
              a.getAttribute("src") === url &&
              Number.isFinite(a.duration) &&
              a.duration > 0 &&
              window.catalogPlayed.includes(url) &&
              (a.currentTime > Math.min(0.03, a.duration / 4) || a.ended)
            )
          },
          item.url,
          { timeout: 12000 },
        )
        const state = await page.locator("audio").evaluate((a) => ({
          duration: a.duration,
          error: a.error?.code ?? null,
          volume: a.volume,
          muted: a.muted,
          ended: a.ended,
          currentTime: a.currentTime,
        }))
        assert.equal(state.error, null)
        assert(
          Math.abs(state.duration - item.durationSeconds) < 0.15,
          item.id +
            " duration mismatch " +
            state.duration +
            " vs " +
            item.durationSeconds,
        )
        const record = {
          id: item.id,
          url: item.url,
          decoded: true,
          playback: true,
          durationSeconds: state.duration,
          declaredDurationSeconds: item.durationSeconds,
        }

        if (category === "sfx") {
          await page.waitForFunction(
            () => document.querySelector("audio").ended,
            null,
            { timeout: 6000 },
          )
          record.naturalEnd = true
        } else if (item.url.includes("/library/20261204/music/")) {
          const target = state.duration / 2
          await page.locator("audio").evaluate((a, t) => {
            a.currentTime = t
          }, target)
          await page.waitForFunction(
            (t) => {
              const a = document.querySelector("audio")

              return !a.seeking && a.currentTime > t + 0.02
            },
            target,
            { timeout: 10000 },
          )
          record.midpointSeek = true
          await page.locator("#loop").check()
          await page.locator("audio").evaluate((a) => {
            a.currentTime = a.duration - 0.18
          })
          await page.waitForFunction(
            () => {
              const a = document.querySelector("audio")

              return (
                !a.seeking &&
                !a.paused &&
                a.currentTime > 0.02 &&
                a.currentTime < 1
              )
            },
            null,
            { timeout: 5000 },
          )
          record.nativeLoopWrap = true
          record.seamlessLoopClaim = false
          await page.locator("#loop").uncheck()
        }

        report.audio.push(record)
        await page.locator("#stop").click()
        assert.equal(
          await page.locator("audio").evaluate((a) => a.getAttribute("src")),
          null,
        )
        mark(item.id + " native metadata, playback and cleanup")
        await save()
      } catch (error) {
        report.audio.push({
          id: item.id,
          url: item.url,
          passed: false,
          error: String(error),
        })
        await save()
        throw error
      }
    }
  }
  await page.locator('[data-category="music"]').click()
  const first = catalogue.items.find((item) => item.category === "music")
  await page.locator('[data-play="' + first.id + '"]').click()
  await page.waitForFunction(
    () => document.querySelector("audio").currentTime > 0.03,
  )
  await page.locator("audio").evaluate((a) => {
    a.volume = 0.25
    a.muted = true
    a.pause()
  })
  const frozen = await page.locator("audio").evaluate((a) => a.currentTime)
  await page.waitForTimeout(200)
  assert(
    Math.abs(
      (await page.locator("audio").evaluate((a) => a.currentTime)) - frozen,
    ) < 0.02,
  )
  assert.equal(await page.locator("audio").evaluate((a) => a.volume), 0.25)
  assert.equal(await page.locator("audio").evaluate((a) => a.muted), true)
  await page.locator("#stop").click()
  mark("native audition volume, mute, pause and Stop remain local")
  await page.screenshot({
    path: path.join(here, "catalog-audition-desktop.jpg"),
    fullPage: true,
  })
  await page.locator('[data-category="background"]').click()
  await expect(page.locator("article img")).toHaveCount(11)
  await page.locator("article img").evaluateAll(async (imgs) => {
    await Promise.all(imgs.map((img) => img.decode()))
  })
  report.backgrounds = await page.locator("article img").evaluateAll((imgs) =>
    imgs.map((img) => {
      const canvas = document.createElement("canvas")
      canvas.width = 640
      canvas.height = 360
      const c = canvas.getContext("2d")
      c.drawImage(img, 0, 0, 640, 360)
      const data = c.getImageData(0, 0, 640, 360).data
      const linear = (value) => {
        const s = value / 255

        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      let maximum = 0
      for (let i = 0; i < data.length; i += 4) {
        const lum =
          0.2126 * linear(data[i]) +
          0.7152 * linear(data[i + 1]) +
          0.0722 * linear(data[i + 2])

        if (lum > maximum) {
          maximum = lum
        }
      }

      return {
        url: new URL(img.src).pathname,
        width: img.naturalWidth,
        height: img.naturalHeight,
        minimumWhiteContrast: 1.05 / (maximum + 0.05),
      }
    }),
  )
  for (const item of report.backgrounds) {
    assert.equal(item.width, 1600)
    assert.equal(item.height, 900)
    assert(item.minimumWhiteContrast >= 4.5, item.url + " white text contrast")
    mark(
      item.url +
        " decodes at prepared aspect and measured white-text contrast >=4.5",
    )
  }
  await page.screenshot({
    path: path.join(here, "catalog-backgrounds-desktop.jpg"),
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await page.screenshot({
    path: path.join(here, "catalog-backgrounds-mobile.jpg"),
    fullPage: true,
  })
  await page.locator('[data-category="music"]').click()
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  mark("Hebrew music and background review stay within the mobile viewport")
  assert.deepEqual(report.errors, [])
  report.complete = true
  report.passed = true
  report.finishedAtUtc = new Date().toISOString()
  await save()
} catch (error) {
  report.passed = false
  report.failure = String(error)
  await save()
  throw error
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
