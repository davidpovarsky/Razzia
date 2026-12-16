import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const baseline = process.env.TADAZZ_QA_CAPTURE_BASELINE === "1"
const label = baseline ? "before" : "after"
const evidence = path.join(root, ".wave-goldy-evidence/browser", label)
await mkdir(evidence, { recursive: true })
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
await build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(evidence, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
  },
  plugins: [
    {
      name: "inline-css",
      setup(b) {
        b.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
          path: path.resolve(args.resolveDir, args.path.slice(0, -7)),
          namespace: "inline-css",
        }))
        b.onLoad(
          { filter: /.*/, namespace: "inline-css" },
          async ({ path: filename }) => ({
            contents: await readFile(filename, "utf8"),
            loader: "text",
          }),
        )
      },
    },
  ],
  external: ["/tadazz-show/*", "/fonts/*"],
  loader: {
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const js = await readFile(path.join(evidence, "fixture.mjs")),
  css = await readFile(path.join(evidence, "fixture.css"))
const cache = new Map(),
  missing = []
const publicRoot =
  "/mnt/development/projects/tadazz-calm-interims-20261203/packages/web/public"
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")

  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (url.pathname === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)

    return
  }

  if (url.pathname === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(css)

    return
  }

  if (url.pathname === "/favicon.ico") {
    res.writeHead(204)
    res.end()

    return
  }

  const relative = decodeURIComponent(url.pathname).slice(1)
  const filename = path.resolve(publicRoot, relative)

  if (!filename.startsWith(publicRoot + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    let bytes = cache.get(relative)

    if (!bytes) {
      try {
        bytes = await readFile(filename)
      } catch {
        const ref = `HEAD:packages/web/public/${relative}`
        const size = Number(
          execFileSync("git", ["cat-file", "-s", ref], {
            cwd: root,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          }),
        )
        assert.ok(size <= 16 * 1024 * 1024)
        bytes = execFileSync("git", ["show", ref], {
          cwd: root,
          maxBuffer: 16 * 1024 * 1024,
          stdio: ["ignore", "pipe", "ignore"],
        })
      }

      cache.set(relative, bytes)
    }

    res.writeHead(200, {
      "content-type":
        mime[path.extname(filename)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    missing.push(url.pathname)
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
let browser = undefined,
  failure = undefined
const checks = [],
  screenshots = [],
  errors = [],
  observations = []
const record = (text) => checks.push(text)

try {
  browser = await chromium.launch({
    executablePath:
      process.env.TADAZZ_QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    reducedMotion: "no-preference",
  })
  page.setDefaultTimeout(12000)
  page.on("pageerror", (e) => errors.push(String(e?.stack ?? e)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.goldyFinale))
  const load = (config) =>
    page.evaluate(
      (fixtureConfig) => window.goldyFinale.load(fixtureConfig),
      config,
    )
  const capture = async (name) => {
    const file = `${name}.png`
    await page.screenshot({ path: path.join(evidence, file) })
    const bytes = await readFile(path.join(evidence, file))
    screenshots.push({ name: file, bytes: bytes.length, sha256: sha(bytes) })
  }
  await load({ mode: "winner" })
  await page
    .getByTestId("tadazz-winner-name")
    .getByText("QA Champion", { exact: true })
    .waitFor()
  await page.waitForTimeout(1200)
  await capture("family-winner")
  const initial = await page.evaluate(() => ({
    name: document.querySelector(".fm-winner-name")?.textContent,
    score: document.querySelector(".fm-champion-score")?.textContent,
    sparkCount: document.querySelectorAll(".fm-trophy-spark").length,
    confetti: document.querySelectorAll(".fm-winner-confetti").length,
    spotlightCount: document.querySelectorAll(".fm-winner-spotlight").length,
    background: getComputedStyle(document.querySelector(".stage-bg"))
      .animationName,
  }))
  observations.push({ initial })
  assert.match(initial.name, /QA Champion/)
  assert.match(initial.score, /4,800/)
  assert.equal(initial.confetti, 72)
  assert.equal(initial.spotlightCount, 2)
  assert.equal(initial.background, "none")

  if (!baseline) {
    assert.equal(initial.sparkCount, 28)
  }

  record(
    "actual Family adapter shows supplied score/name with a static background and the existing continuous celebration",
  )

  if (!baseline) {
    const state = await page.evaluate(() => {
      const canvas = document.querySelector(".fm-gold-trophy")

      return {
        alpha: canvas.getContext("2d").getImageData(0, 0, 1, 1).data[3],
        angle: canvas.dataset.angle,
        confettiRepeats: getComputedStyle(
          document.querySelector(".fm-winner-confetti"),
        ).animationIterationCount,
        sparkRepeats: getComputedStyle(
          document.querySelector(".fm-trophy-spark"),
        ).animationIterationCount,
        plaqueLayer: getComputedStyle(
          document.querySelector(".fm-feature-winner .fm-event-copy"),
        ).zIndex,
        effectLayer: getComputedStyle(
          document.querySelector(".fm-winner-celebration"),
        ).zIndex,
      }
    })
    assert.equal(state.alpha, 0)
    assert.equal(state.confettiRepeats, "infinite")
    assert.equal(state.sparkRepeats, "infinite")
    assert.ok(Number(state.plaqueLayer) > Number(state.effectLayer))
    await page.waitForTimeout(250)
    assert.notEqual(
      await page.locator(".fm-gold-trophy").getAttribute("data-angle"),
      state.angle,
    )
    record(
      "true 3D trophy rotates on a transparent canvas; bowl sparks/confetti repeat and never cover the winner text layer",
    )
    await load({ mode: "winner" })
    await page.waitForTimeout(350)
    await page.evaluate(() => {
      window.savedPlaqueAnimation = document
        .querySelector(".fm-champion-plaque")
        .getAnimations()
        .find((a) => a.animationName === "fm-calm-title-in")
    })
    await page.evaluate(() => window.goldyFinale.paused(true))
    const paused = await page.evaluate(() => ({
      same: document
        .querySelector(".fm-champion-plaque")
        .getAnimations()
        .includes(window.savedPlaqueAnimation),
      time: window.savedPlaqueAnimation.currentTime,
      state: window.savedPlaqueAnimation.playState,
      angle: document.querySelector(".fm-gold-trophy").dataset.angle,
      confetti: document.querySelector(".fm-winner-confetti").getAnimations()[0]
        .currentTime,
      sparks: document.querySelector(".fm-trophy-spark").getAnimations()[0]
        .currentTime,
    }))
    assert.equal(paused.same, true)
    assert.equal(paused.state, "paused")
    await page.waitForTimeout(450)
    const held = await page.evaluate(() => ({
      time: window.savedPlaqueAnimation.currentTime,
      angle: document.querySelector(".fm-gold-trophy").dataset.angle,
      confetti: document.querySelector(".fm-winner-confetti").getAnimations()[0]
        .currentTime,
      sparks: document.querySelector(".fm-trophy-spark").getAnimations()[0]
        .currentTime,
    }))
    assert.deepEqual(held, {
      time: paused.time,
      angle: paused.angle,
      confetti: paused.confetti,
      sparks: paused.sparks,
    })
    await page.evaluate(() => window.goldyFinale.paused(false))
    await page.waitForTimeout(200)
    const resumed = await page.evaluate(() => ({
      same: document
        .querySelector(".fm-champion-plaque")
        .getAnimations()
        .includes(window.savedPlaqueAnimation),
      time: window.savedPlaqueAnimation.currentTime,
      angle: document.querySelector(".fm-gold-trophy").dataset.angle,
    }))
    assert.equal(resumed.same, true)
    assert.ok(resumed.time > paused.time)
    assert.notEqual(resumed.angle, paused.angle)
    record(
      "pause freezes the exact existing plaque, cup, confetti and spark clocks; resume continues without a reveal restart",
    )
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.waitForTimeout(80)
    const reducedAngle = await page
      .locator(".fm-gold-trophy")
      .getAttribute("data-angle")
    await page.waitForTimeout(200)
    assert.equal(
      await page.locator(".fm-gold-trophy").getAttribute("data-angle"),
      reducedAngle,
    )
    assert.equal(await page.locator(".fm-trophy-burst").isVisible(), false)
    assert.equal(
      await page.locator(".fm-winner-celebration").isVisible(),
      false,
    )
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.waitForFunction(
      (angle) =>
        document.querySelector(".fm-gold-trophy").dataset.angle !== angle,
      reducedAngle,
      { timeout: 3000 },
    )
    assert.notEqual(
      await page.locator(".fm-gold-trophy").getAttribute("data-angle"),
      reducedAngle,
    )
    record(
      "a live reduced-motion preference change hides effects and freezes/restarts the trophy without remounting",
    )
    await load({
      mode: "winner",
      name: "QA Champion and Another Very Long Winner Name",
      score: 4800,
    })
    await page.waitForTimeout(1200)
    const nameBox = await page.locator(".fm-winner-name").boundingBox(),
      plaqueBox = await page.locator(".fm-champion-plaque").boundingBox()
    assert.ok(
      nameBox.x >= plaqueBox.x &&
        nameBox.x + nameBox.width <= plaqueBox.x + plaqueBox.width + 1,
    )
    await capture("family-tied-long-name")
    record(
      "supplied tied/long winner name remains inside the podium without changing score or winner selection",
    )
    await load({ mode: "winner", name: null })
    assert.equal(
      await page.locator(".fm-winner-name").innerText(),
      "THANK YOU FOR PLAYING",
    )
    assert.equal(await page.locator(".fm-winner-celebration").count(), 0)
    assert.equal(await page.locator(".fm-trophy-spark").count(), 0)
    assert.equal(await page.locator(".fm-champion-score").count(), 0)
    record(
      "no-winner state uses the existing thank-you fallback, with no fabricated score or victory particles",
    )
    await load({ mode: "winner" })
    await page.evaluate(() => window.goldyFinale.finale())
    await page.getByTestId("family-branded-finale").waitFor()
    assert.match(
      await page
        .getByTestId("family-branded-finale")
        .evaluate((el) => getComputedStyle(el).backgroundImage),
      /show-stage\.webp/,
    )
    assert.equal(
      await page.getByTestId("tadazz-finale-screen").isVisible(),
      false,
    )
    record(
      "manual transition retains the separate original Creating Worlds grand-finale stage, with winner screen hidden",
    )
    await load({ mode: "interlude" })
    assert.equal(await page.locator(".fm-refined-interim.fm-event").count(), 1)
    assert.equal(
      await page.locator(".fm-event-title").innerText(),
      "The Freunds Up Close",
    )
    assert.equal(
      await page.locator('[data-family-art="freunds"] img').count(),
      1,
    )
    record(
      "the existing Freunds interim retains separate Family event/art classes and authored title",
    )
    await load({ mode: "leaderboard" })
    assert.equal(
      await page.locator(".fm-team.tz-leader-row.fm-first").count(),
      1,
    )
    assert.match(
      await page.locator(".fm-team.tz-leader-row.fm-first").innerText(),
      /QA First/,
    )
    assert.equal(await page.locator(".fm-trophy-spark").count(), 0)
    assert.equal(await page.locator(".fm-winner-confetti").count(), 0)
    record(
      "leaderboard retains its first-place class and clean trophy without winner-only particles or timing changes",
    )
  }

  await page.emulateMedia({ reducedMotion: "reduce" })
  const themes = baseline
    ? ["family-mixup"]
    : [
        "family-mixup",
        "tadazz-classic",
        "royal-quiz",
        "neon-arcade",
        "retro-tv",
        "magic-storybook",
        "crystal-future",
        "carnival-pop",
        "sports-arena",
        "mystery-noir",
      ]
  const cases = baseline
    ? [{ count: 4, long: true }]
    : [
        { count: 4, long: true },
        { count: 3, images: true },
        { count: 5, survey: true, long: true },
        { count: 2, questionImage: true },
      ]
  for (const width of baseline ? [1280] : [1280, 390]) {
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 844 })
    for (const theme of themes) {
      for (const scenario of cases) {
        await load({ mode: "results", theme, ...scenario })
        const geometry = await page.evaluate(() => {
          const overlaps = (a, b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
          const badges = [
            ...document.querySelectorAll(
              '.answer-result-badge[aria-hidden="false"]',
            ),
          ].map((badge) => {
            const b = badge.getBoundingClientRect(),
              card = badge.closest("[data-v4-choice]"),
              badgeLabel = badge.querySelector(".answer-result-label")
            const conflicts = [
              ...card.querySelectorAll(
                ".answer-title,.answer-image,.answer-index,.result-percentage,.result-track,.photo-choice-label,.photo-option-label,.photo-choice-result",
              ),
            ]
              .filter(
                (el) =>
                  getComputedStyle(el).visibility !== "hidden" &&
                  overlaps(b, el.getBoundingClientRect()),
              )
              .map((el) => el.className)

            return {
              text: badge.textContent,
              conflicts,
              labelFits:
                badgeLabel.scrollWidth <= badgeLabel.clientWidth + 1 &&
                badgeLabel.scrollHeight <= badgeLabel.clientHeight + 1,
              font: getComputedStyle(badgeLabel).fontSize,
              bg: getComputedStyle(badge).backgroundImage,
              fg: getComputedStyle(badge).color,
              withinViewport: b.left >= -1 && b.right <= innerWidth + 1,
            }
          })
          const percentages = [
            ...document.querySelectorAll(
              ".result-percentage,.photo-choice-result",
            ),
          ]
            .filter(
              (el) =>
                el.textContent.includes("%") &&
                getComputedStyle(el).visibility !== "hidden",
            )
            .map((el) => ({
              text: el.textContent,
              fits:
                el.scrollWidth <= el.clientWidth + 1 &&
                el.scrollHeight <= el.clientHeight + 1,
              whiteSpace: getComputedStyle(el).whiteSpace,
            }))

          return { badges, percentages }
        })
        observations.push({ theme, width, scenario, geometry })
        assert.ok(geometry.badges.length > 0, `${theme}: result badge absent`)
        for (const badge of geometry.badges) {
          assert.deepEqual(badge.conflicts, [], `${theme} badge overlap`)
          assert.equal(badge.labelFits, true, `${theme} label clips`)
          assert.equal(badge.withinViewport, true)
          assert.match(
            badge.text,
            scenario.survey ? /Audience favourite/ : /Correct answer/,
          )
        }
        assert.equal(geometry.percentages.length, scenario.count)
        for (const percentage of geometry.percentages) {
          assert.equal(
            percentage.fits,
            true,
            `${theme} percentage clipping ${percentage.text}`,
          )
          assert.equal(percentage.whiteSpace, "nowrap")
        }

        if (!baseline && theme === "family-mixup") {
          assert.match(geometry.badges[0].bg, /228, 255, 87/)
          assert.equal(geometry.badges[0].fg, "rgb(41, 19, 69)")
        }

        record(
          `${theme} / ${width}px / ${JSON.stringify(
            scenario,
          )}: badge and every percentage fit without content overlap`,
        )

        if (
          (theme === "family-mixup" && scenario.count === 4) ||
          (!baseline &&
            theme === "family-mixup" &&
            width === 390 &&
            scenario.images)
        ) {
          await capture(`${theme}-${width}-${scenario.count}-results`)
        }
      }
    }
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  record("no browser exceptions or missing source assets")
} catch (error) {
  failure = String(error?.stack ?? error)
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

const paths = [
  "extensions/src/presentation/family-mixup/FamilyMixupScene.tsx",
  "extensions/src/presentation/family-mixup/family-mixup.css",
  "extensions/src/presentation/tadazz-show/GoldTrophy.tsx",
  "extensions/src/presentation/tadazz-v4/tadazz-v4.css",
]
const files = []
for (const filename of paths) {
  const bytes = await readFile(path.join(root, filename))
  files.push({ path: filename, sha256: sha(bytes), bytes: bytes.length })
}
const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  baseline,
  sourceBase: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  scope:
    "Actual first-party Family stage adapter, trophy canvas, theme renderers and shared badge, local synthetic data only. Not authenticated original-game acceptance or server winner selection. The existing platform curtain owner is outside this isolated fixture.",
  files,
  bundles: [
    { name: "fixture.mjs", sha256: sha(js) },
    { name: "fixture.css", sha256: sha(css) },
  ],
  checks,
  observations,
  screenshots,
  errors,
  missing,
  ...(failure ? { failure } : {}),
}
await writeFile(
  path.join(here, `${label}-browser-results.json`),
  `${JSON.stringify(receipt, null, 2)}\n`,
)
console.log(
  JSON.stringify(
    {
      status: receipt.status,
      checks: checks.length,
      screenshots,
      failure,
      errors,
      missing,
    },
    null,
    2,
  ),
)

if (failure) {
  process.exitCode = 1
}
