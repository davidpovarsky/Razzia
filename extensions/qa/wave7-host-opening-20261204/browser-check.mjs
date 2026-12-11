import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const baseline = process.env.TADAZZ_QA_BASELINE === "1",
  label = baseline ? "before" : "after"
const evidence = path.join(root, ".wave-evidence/wave7-host-opening", label)
await mkdir(evidence, { recursive: true })
const base = "0c7e90769d156413d7dc71eee260a79143740bcf"
const owned = [
  "packages/web/src/features/game/components/PlatformGameOpening.tsx",
  "packages/web/src/features/game/components/ManagerControlToolbar.tsx",
]
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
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
    "@razzia/web/features/game/contexts/socket-context": path.join(
      here,
      "socket-fixture.tsx",
    ),
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/socket": path.join(root, "packages/socket/src"),
  },
  plugins: [
    {
      name: "owned-source",
      setup(b) {
        b.onResolve({ filter: /(?:^|\/)socket-context$/ }, () => ({
          path: path.join(here, "socket-fixture.tsx"),
        }))

        if (baseline) {
          b.onLoad(
            { filter: /(?:ManagerControlToolbar|PlatformGameOpening)\.tsx$/ },
            ({ path: filename }) => ({
              contents: execFileSync(
                "git",
                ["show", base + ":" + path.relative(root, filename)],
                { cwd: root, encoding: "utf8" },
              ),
              loader: "tsx",
            }),
          )
        }

        b.onResolve(
          {
            filter:
              /(?:GameSettingsModal|HostGuestJoinToggle|NativeAudioCuePlayer)$/,
          },
          () => ({ path: path.join(here, "passive-chrome.tsx") }),
        )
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
  css = await readFile(path.join(evidence, "fixture.css")).catch(() =>
    Buffer.from(""),
  )
const server = createServer((req, res) => {
  if (req.url === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)

    return
  }

  if (req.url === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(css)

    return
  }

  if (req.url !== "/") {
    res.writeHead(404)
    res.end()

    return
  }

  res.writeHead(200, { "content-type": "text/html" })
  res.end(
    '<!doctype html><html><head><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>',
  )
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const checks = [],
  errors = []
let browser = undefined

try {
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  })
  page.setDefaultTimeout(5000)
  page.setDefaultNavigationTimeout(30000)
  page.on("pageerror", (error) => errors.push(String(error.stack ?? error)))
  await page.goto("http://127.0.0.1:" + server.address().port, {
    waitUntil: "domcontentloaded",
  })
  await page.waitForFunction(() => Boolean(window.openingQa), undefined, {
    timeout: 30000,
  })
  const reset = (options) =>
    page.evaluate(
      (qaResetOptions) => window.openingQa.reset(qaResetOptions),
      options,
    )
  const records = () => page.evaluate(() => window.openingQa.records())
  const counts = () => page.evaluate(() => window.openingQa.counts())
  const nextKey = async () => {
    await page.getByTestId("qa-key-target").evaluate((node) => node.focus())
    await page.keyboard.press("ArrowRight")
    await page.keyboard.press("ArrowRight")
  }
  const run = async (name, task) => {
    try {
      await task()
      checks.push({ name, passed: true })
    } catch (error) {
      checks.push({ name, passed: false, error: String(error.stack ?? error) })
    }
  }
  const start = () => page.getByTestId("platform-opening-start")
  const skip = () => page.getByTestId("platform-opening-skip")
  const lobbyStart = () => page.locator('[data-presentation-action="next"]')
  await run(
    "opening start awaits its matching ACK beyond the prior 1000 ms timer",
    async () => {
      await reset()
      await start().click()
      await page.waitForTimeout(1150)
      assert.equal(await start().isDisabled(), true)
      assert.equal((await records())[0].hasAck, true)
      assert.equal((await counts()).unlocks, 1)
      await page.evaluate(() => window.openingQa.ack(0))
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-testid="platform-opening-start"]')
            .disabled,
      )
    },
  )
  await run(
    "authoritative opening-stage snapshot cannot unlock a command before ACK",
    async () => {
      await reset()
      await start().click()
      await page.evaluate(() => window.openingQa.stage("opening"))
      assert.equal(await skip().isDisabled(), true)
      await nextKey()
      assert.equal((await records()).length, 1)
      await page.evaluate(() => window.openingQa.ack(0))
      await skip().click()
      assert.equal((await records()).length, 2)
    },
  )
  await run(
    "opening pointer, toolbar and keyboard share one in-flight mutation lock",
    async () => {
      await reset({ stage: "opening" })
      await skip().click()
      await nextKey()
      assert.equal((await records()).length, 1)
      assert.equal(
        await page.getByTestId("host-pause-resume-btn").isDisabled(),
        true,
      )
    },
  )
  await run(
    "synchronous transport loss cannot buffer an opening click before React catches up",
    async () => {
      await reset()
      await page.evaluate(() => {
        window.openingQa.connect(false, false)
        document.querySelector('[data-testid="platform-opening-start"]').click()
      })
      assert.equal((await records()).length, 0)
      assert.equal((await counts()).unlocks, 0)
      await page.evaluate(() => window.openingQa.connect(true))
      assert.equal((await records()).length, 0)
    },
  )
  await run(
    "timeout feedback and stale opening ACK cannot release a newer request",
    async () => {
      await reset()
      await start().click()
      await page.waitForTimeout(3100)
      await page
        .getByTestId("host-command-feedback")
        .getByText(/No acknowledgement/)
        .waitFor()
      await start().click()
      await page.evaluate(() => window.openingQa.ack(0))
      assert.equal(await start().isDisabled(), true)
      assert.equal((await records()).length, 2)
      await page.evaluate(() => window.openingQa.ack(1))
      assert.equal(await start().isEnabled(), true)
    },
  )
  await run(
    "disconnect/reconnect clears opening pending work without replay or accepting the old ACK",
    async () => {
      await reset()
      await start().click()
      await page.evaluate(() => window.openingQa.connect(false))
      assert.equal(await start().isDisabled(), true)
      await page.evaluate(() => window.openingQa.connect(true))
      assert.equal(await start().isEnabled(), true)
      assert.equal((await records()).length, 1)
      await start().click()
      await page.evaluate(() => window.openingQa.ack(0))
      assert.equal(await start().isDisabled(), true)
      await page.evaluate(() => window.openingQa.ack(1))
    },
  )
  await run(
    "enhanced lobby start uses canonical NEXT_SCREEN with ACK and no legacy callback",
    async () => {
      await reset({ stage: "lobby" })
      await lobbyStart().click()
      const rows = await records()
      assert.equal(rows.length, 1)
      assert.equal(rows[0].command.action, "NEXT_SCREEN")
      assert.equal(rows[0].hasAck, true)
      assert.deepEqual(rows[0].command.payload, { phase: "lobby", epoch: 0 })
      assert.equal((await counts()).fallbackStarts, 0)
      await nextKey()
      assert.equal((await records()).length, 1)
    },
  )
  await run(
    "the lobby retains its old callback only without an enhanced room identity",
    async () => {
      await reset({ stage: "lobby", legacy: true })
      await lobbyStart().click()
      assert.equal((await counts()).fallbackStarts, 1)
      assert.equal((await records()).length, 0)
    },
  )
  await run(
    "opening skip rejection is visible privately and is never auto retried",
    async () => {
      await reset({ stage: "opening" })
      await skip().click()
      await page.evaluate(() => window.openingQa.ack(0, false))
      await page
        .getByTestId("host-command-feedback")
        .getByText(/did not accept/)
        .waitFor()
      await page.waitForTimeout(100)
      assert.equal((await records()).length, 1)
      await page.screenshot({
        path: path.join(evidence, "opening-private-rejection.png"),
      })
    },
  )
  await run(
    "native fullscreen standby has no private Start or toolbar, while double-Right and Escape still work",
    async () => {
      await reset()
      await page.getByTestId("host-present-from-host-btn").click()
      await page.waitForFunction(
        () =>
          Boolean(document.fullscreenElement) &&
          document
            .querySelector('[data-testid="platform-game-opening"]')
            ?.getAttribute("data-host-presenting") === "true",
      )
      assert.equal(await start().count(), 0)
      assert.equal(await page.getByTestId("manager-control-toolbar").count(), 0)
      assert.equal(await page.getByTestId("host-shortcuts-btn").count(), 0)
      assert.equal(
        await page
          .locator('[data-testid="platform-game-opening"] button')
          .count(),
        0,
      )
      await nextKey()
      assert.equal((await records()).length, 1)
      assert.equal((await records())[0].command.action, "NEXT_SCREEN")
      await page.screenshot({
        path: path.join(
          evidence,
          "opening-fullscreen-private-controls-hidden.png",
        ),
      })
      await page.keyboard.press("Escape")
      await page.waitForFunction(() => !document.fullscreenElement)
      await page.getByTestId("manager-control-toolbar").waitFor()
      assert.equal(await start().isDisabled(), true)
      await page.evaluate(() => window.openingQa.ack(0))
    },
  )
  await run(
    "paused opening and audience surfaces cannot issue start or skip",
    async () => {
      await reset({ stage: "opening", paused: true })
      assert.equal(await skip().isDisabled(), true)
      await nextKey()
      assert.equal((await records()).length, 0)
      await reset({ manager: false })
      assert.equal(await start().count(), 0)
      assert.equal(await page.getByTestId("manager-control-toolbar").count(), 0)
      await nextKey()
      assert.equal((await records()).length, 0)
    },
  )
} catch (error) {
  checks.push({
    name: "harness setup",
    passed: false,
    error: String(error.stack ?? error),
  })
} finally {
  const files = await Promise.all(
    owned.map(async (filename) => ({
      path: filename,
      sha256: hash(
        baseline
          ? execFileSync("git", ["show", base + ":" + filename], { cwd: root })
          : await readFile(path.join(root, filename)),
      ),
    })),
  )
  const receipt = {
    at: new Date().toISOString(),
    baseline,
    sourceBase: base,
    status:
      checks.length === 11 &&
      checks.every((row) => row.passed) &&
      errors.length === 0
        ? "passed"
        : "failed",
    scope:
      "Actual first-party PlatformGameOpening/ManagerControlToolbar/keyboard with controlled Socket.IO ACK faults; unrelated audio/settings chrome omitted. Separate native flow uses full application.",
    checks,
    errors,
    files,
    bundles: { js: hash(js), css: hash(css) },
  }
  await writeFile(
    path.join(here, label + "-browser-results.json"),
    JSON.stringify(receipt, null, 2) + "\n",
  )
  console.log(JSON.stringify(receipt))

  if (receipt.status !== "passed") {
    process.exitCode = 1
  }

  await browser?.close()
  server.close()
}
