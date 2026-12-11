import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const engine = process.env.QA_BROWSER ?? "chromium"
const out = path.join(
  root,
  ".presentation-themes-evidence",
  "survey-controlled",
  engine,
)
await mkdir(out, { recursive: true })
await build({
  absWorkingDir: root,
  nodePaths: [path.join(root, "extensions/node_modules")],
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(out, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    zod: path.join(root, "extensions/node_modules/zod/index.js"),
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const js = await readFile(path.join(out, "fixture.mjs")),
  css = await readFile(path.join(out, "fixture.css"))
const errors = [],
  checks = [],
  observations = []
const server = createServer((req, res) => {
  if (req.url === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)
  } else if (req.url === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(css)
  } else {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:0;background:#111;font:16px Arial;color:white}.contents{display:contents}#root{padding:24px;min-height:100vh;display:flex;align-items:center}</style></head><body><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )
  }
})
await new Promise((r) => {
  server.listen(0, "127.0.0.1", r)
})
let browser = undefined,
  failure = undefined

try {
  browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "webkit"
      ? { headless: true }
      : {
          headless: true,
          executablePath: "/opt/credit-monitor/browser/chrome",
          args: ["--no-sandbox"],
        },
  )
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "no-preference",
  })
  page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.surveyQA))
  const call = (method, ...args) =>
    page.evaluate(
      async ({ method: qaMethod, args: qaArgs }) =>
        window.surveyQA[qaMethod](...qaArgs),
      { method, args },
    )
  const sample = () => call("sample")
  const hidden = (s) => {
    assert.deepEqual(s.leaders, [])
    assert.equal(s.correct, 0)
    assert(s.controls.every((c) => c === "razzia"))
  }
  const first = await call("load", { elapsedMs: 1500, paused: true })
  hidden(first)
  assert.deepEqual(first.percentages, ["70%", "18%"])
  assert.deepEqual(first.bars, ["70%", "18%"])
  assert(first.aria[0].endsWith("70%"))
  assert.equal(first.animations.length, 2)
  assert(
    first.animations.every(
      (a) =>
        a.playState === "paused" &&
        Math.abs(a.currentTime - 1500) < 2 &&
        Number(a.opacity) > 0,
    ),
  )
  assert.equal(first.rafRequests, 0)
  await page.waitForTimeout(3200)
  const held = await sample()
  hidden(held)
  assert.deepEqual(held.percentages, first.percentages)
  assert.deepEqual(
    held.animations.map((a) => a.currentTime),
    first.animations.map((a) => a.currentTime),
  )
  assert.equal(held.rafRequests, 0)
  observations.push({ test: "paused reconnect at 1500 ms", first, held })
  checks.push(
    "controlled reconnect freezes exact percentages, accessible labels, CSS time and favourite across 3.2 real seconds; no component RAF",
  )
  await page.screenshot({ path: path.join(out, "mobile-paused.png") })
  const resumed = await call("patch", { paused: false, elapsedMs: 1500 })
  assert(
    resumed.animations.every(
      (a) => a.playState === "running" && a.currentTime > 1500,
    ),
  )
  await page.waitForTimeout(200)
  const advanced = await sample()
  assert(
    advanced.animations.every(
      (a, i) => a.currentTime > resumed.animations[i].currentTime + 100,
    ),
  )
  await call("patch", { paused: true, elapsedMs: 1900 })
  const paused = await sample()
  assert(
    paused.animations.every(
      (a) => a.playState === "paused" && Math.abs(a.currentTime - 1900) < 2,
    ),
  )
  await page.waitForTimeout(300)
  const pausedAgain = await sample()
  assert.deepEqual(
    pausedAgain.animations.map((a) => a.currentTime),
    paused.animations.map((a) => a.currentTime),
  )
  checks.push(
    "authored eight-second CSS entrance resumes and freezes again at the authoritative sample",
  )
  hidden(await call("patch", { elapsedMs: 2999, paused: true }))
  const final = await call("patch", { elapsedMs: 3000 })
  assert.deepEqual(final.leaders, ["0"])
  assert.deepEqual(final.percentages, ["80%", "20%"])
  assert.equal(final.correct, 0)
  checks.push(
    "survey favourite starts at 3000 ms and never becomes a correct-answer signal",
  )
  observations.push({ test: "milestone", final })
  await page.screenshot({ path: path.join(out, "mobile-favourite.png") })
  const checkBadge = async () => {
    const badge = await page
      .locator('[data-testid="tadazz-leader-tag"]')
      .evaluate((node) => {
        const box = node.getBoundingClientRect()
        const number = node.parentElement
          .querySelector(".tdz-answer-card__number")
          .getBoundingClientRect()
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        )

        return {
          text: node.textContent,
          foreground: hit === node || node.contains(hit),
          overlapsNumber:
            box.left < number.right &&
            box.right > number.left &&
            box.top < number.bottom &&
            box.bottom > number.top,
          clipped: node.scrollWidth > node.clientWidth,
        }
      })
    assert.equal(badge.foreground, true)
    assert.equal(badge.overlapsNumber, false)
    assert.equal(badge.clipped, false)

    return badge
  }
  const englishBadge = await checkBadge()
  await call("patch", { dir: "rtl", leaderLabel: "בחירת הקהל המובילה" })
  const hebrewBadge = await checkBadge()
  await page.screenshot({ path: path.join(out, "mobile-favourite-he.png") })
  observations.push({
    test: "leader badge foreground and number separation",
    englishBadge,
    hebrewBadge,
  })
  checks.push(
    "mobile English and Hebrew favourite pills remain in front of photos without clipping or number overlap",
  )
  await call("patch", { dir: "ltr", leaderLabel: "Audience Favourite" })
  const replay = await call("patch", { elapsedMs: 0, epoch: "replay" })
  hidden(replay)
  assert.deepEqual(replay.percentages, ["0%", "0%"])
  const reconstructed = await call("load", { elapsedMs: 1500, paused: true })
  hidden(reconstructed)
  assert.deepEqual(reconstructed.percentages, ["70%", "18%"])
  assert(
    reconstructed.animations.every((a) => Math.abs(a.currentTime - 1500) < 2),
  )
  checks.push(
    "epoch replay clears prior favourite; reconstruction seeks authored motion without restarting at transparent zero",
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  const reduced = await call("load", {
    elapsedMs: 0,
    paused: true,
    reduced: true,
  })
  hidden(reduced)
  assert.deepEqual(reduced.percentages, ["80%", "20%"])
  assert.deepEqual(reduced.animations, [])
  hidden(await call("patch", { elapsedMs: 2999 }))
  assert.deepEqual((await call("patch", { elapsedMs: 3000 })).leaders, ["0"])
  checks.push(
    "Reduced Motion removes movement but retains the information embargo",
  )
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await call("load", { controlled: false, startedAt: Date.now() })
  await page.waitForTimeout(150)
  const legacy = await sample()
  assert(legacy.rafRequests > 0)
  const controlled = await call("patch", {
    controlled: true,
    elapsedMs: 1200,
    paused: true,
  })
  await page.waitForTimeout(250)
  const after = await sample()
  assert.equal(after.rafRequests, controlled.rafRequests)
  hidden(after)
  checks.push(
    "switching from the existing uncontrolled path cancels its RAF before controlled playback takes over",
  )
  const stopped = await call("unmount")
  await page.waitForTimeout(200)
  assert.equal((await sample()).rafRequests, stopped.rafRequests)
  assert.deepEqual((await sample()).animations, [])
  checks.push("unmount leaves no component RAF or CSS animation")
  assert.deepEqual(errors, [])
} catch (e) {
  failure = String(e.stack ?? e)
} finally {
  await browser?.close()
  await new Promise((r) => {
    server.close(r)
  })
}

const files = [
  "extensions/src/presentation/tadazz-answer-cards.tsx",
  "extensions/src/presentation/tadazz-answer-cards.css",
  "extensions/src/presentation/reveal-timeline.ts",
  "packages/web/src/components/Button.tsx",
]
const sourceHashes = Object.fromEntries(
  await Promise.all(
    files.map(async (f) => [
      f,
      createHash("sha256")
        .update(await readFile(path.join(root, f)))
        .digest("hex"),
    ]),
  ),
)
const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  engine,
  head: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  sourceHashes,
  jsSha256: createHash("sha256").update(js).digest("hex"),
  checks,
  observations,
  errors,
  failure,
}
await writeFile(
  path.join(out, "receipt.json"),
  JSON.stringify(receipt, null, 2),
)
console.log(
  JSON.stringify({
    status: receipt.status,
    engine,
    checks: checks.length,
    failure,
  }),
)

if (failure) {
  process.exitCode = 1
}
