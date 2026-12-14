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
const evidence = path.join(root, ".wave-evidence/wave7-host-command", label)
await mkdir(evidence, { recursive: true })
const base = "00241c6e8cfd6f336965a2416d411b1b17902c2a"
const originalFiles = [
  "packages/web/src/features/game/components/ManagerControlToolbar.tsx",
  "packages/web/src/features/game/components/host-presentation-controller.ts",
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
        if (baseline) {
          b.onLoad(
            {
              filter:
                /(?:ManagerControlToolbar\.tsx|host-presentation-controller\.ts)$/,
            },
            ({ path: filename }) => ({
              contents: execFileSync(
                "git",
                ["show", `${base}:${path.relative(root, filename)}`],
                { cwd: root, encoding: "utf8" },
              ),
              loader: "tsx",
            }),
          )
        }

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

  if (req.url === "/favicon.ico") {
    res.writeHead(204)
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
  errors = [],
  shots = []
let browser = undefined

try {
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  })
  page.setDefaultTimeout(5000)
  page.on("pageerror", (error) => errors.push(String(error.stack ?? error)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.hostCommandQa))
  const reset = (options) =>
    page.evaluate(
      (qaResetOptions) => window.hostCommandQa.reset(qaResetOptions),
      options,
    )
  const records = () => page.evaluate(() => window.hostCommandQa.records())
  const keys = async (key) => {
    await page.getByTestId("public-game").click()
    await page.keyboard.press(key)
    await page.keyboard.press(key)
  }
  const run = async (name, task) => {
    try {
      await task()
      checks.push({ name, passed: true })
    } catch (error) {
      checks.push({ name, passed: false, error: String(error.stack ?? error) })
    }
  }
  await run(
    "disconnected toolbar action never enters the offline send buffer",
    async () => {
      await reset({ connected: false })
      const button = page.getByTestId("host-end-timer-btn")

      if (await button.isEnabled()) {
        await button.click()
      }

      assert.equal(
        (await records()).filter((record) => record.buffered).length,
        0,
      )
      assert.equal(await button.isDisabled(), true)
      await page.evaluate(() => window.hostCommandQa.connect(true))
      assert.equal((await records()).length, 0)
    },
  )
  await run(
    "toolbar remains pending after 800ms until the authoritative ACK",
    async () => {
      await reset()
      const button = page.getByTestId("host-end-timer-btn")
      await button.click()
      await page.waitForTimeout(1000)
      assert.equal(await button.isDisabled(), true)
      assert.equal((await records())[0].hasAck, true)
      await page.evaluate(() => window.hostCommandQa.ack(0))
      await page.waitForFunction(
        () =>
          !document.querySelector('[data-testid="host-end-timer-btn"]')
            .disabled,
      )
    },
  )
  await run(
    "pointer and keyboard share the same in-flight mutation lock",
    async () => {
      await reset()
      await page.getByTestId("host-end-timer-btn").click()
      await keys("Enter")
      assert.equal((await records()).length, 1)
    },
  )
  await run(
    "presence/clock seq snapshots do not release a command awaiting its ACK",
    async () => {
      await reset()
      await keys("Enter")
      await page.evaluate(() => window.hostCommandQa.update({ seq: 2 }))
      await keys("Enter")
      assert.equal((await records()).length, 1)
    },
  )
  await run(
    "stale ACK after timeout cannot clear a newer pending request",
    async () => {
      await reset()
      await keys("Enter")
      await page.waitForTimeout(3100)
      assert.equal((await records()).length, 1)
      await keys("Enter")
      await page.evaluate(() => window.hostCommandQa.ack(0, false))
      await keys("Enter")
      const sent = await records()
      assert.equal(sent.length, 2)
      assert.notEqual(sent[0].command.requestId, sent[1].command.requestId)
    },
  )
  await run(
    "reconnect cannot finish a double press begun before disconnect",
    async () => {
      await reset({ phase: "responses" })
      await page.getByTestId("public-game").click()
      await page.keyboard.press("ArrowRight")
      await page.evaluate(() => window.hostCommandQa.connect(false))
      await page.waitForTimeout(30)
      await page.evaluate(() => window.hostCommandQa.connect(true))
      await page.waitForTimeout(30)
      await page.keyboard.press("ArrowRight")
      assert.equal((await records()).length, 0)
      await page.waitForTimeout(520)
      await keys("ArrowRight")
      assert.equal((await records()).length, 1)

      await reset({ phase: "responses" })
      await page.getByTestId("public-game").click()
      await page.keyboard.press("ArrowRight")
      await page.evaluate(() => {
        window.hostCommandQa.connect(false)
        window.hostCommandQa.connect(true)
      })
      await page.keyboard.press("ArrowRight")
      assert.equal(
        (await records()).length,
        0,
        "a batched reconnect still retires the first key press",
      )
    },
  )
  await run(
    "rejection and timeout are visible in private toolbar without auto retry",
    async () => {
      await reset()
      await page.getByTestId("host-end-timer-btn").click()
      await page.evaluate(() => window.hostCommandQa.ack(0, false))
      await page
        .getByTestId("host-command-feedback")
        .getByText(/did not accept/)
        .waitFor()
      await page.getByTestId("host-end-timer-btn").click()
      await page.waitForTimeout(3100)
      assert.match(
        await page.getByTestId("host-command-feedback").innerText(),
        /No acknowledgement/,
      )
      assert.equal((await records()).length, 2)
    },
  )
  await run(
    "a second key in a new epoch cannot confirm the old epoch before passive effects",
    async () => {
      await reset({ phase: "responses" })
      await page.getByTestId("public-game").click()
      await page.keyboard.press("ArrowRight")
      await page.evaluate(() =>
        window.hostCommandQa.updateBeforeEffects({ epoch: 8 }, "ArrowRight"),
      )
      assert.equal((await records()).length, 0)
      await page.waitForTimeout(520)
      await keys("ArrowRight")
      const sent = await records()
      assert.equal(sent.length, 1)
      assert.equal(sent[0].command.payload.epoch, 8)
    },
  )
  await run(
    "history never relabels a delayed snapshot as the newly selected question",
    async () => {
      await reset({ phase: "responses" })
      const updateHistory = (index, title) =>
        page.evaluate(
          ({ index: qaHistoryIndex, title: qaHistoryTitle }) =>
            window.hostCommandQa.update({
              qaCurrentQuestion: 3,
              extras: {
                canPrevious: true,
                viewingHistory: {
                  index: qaHistoryIndex,
                  data: {
                    questionText: qaHistoryTitle,
                    answers: ["Yes", "No"],
                    solutions: [0],
                    playerAnswersCount: 1,
                  },
                },
              },
            }),
          { index, title },
        )
      await updateHistory(1, "Historical second question")
      await page.getByTestId("host-history-btn").click()
      await page
        .getByTestId("history-dialog-content")
        .getByText("Historical second question", { exact: true })
        .waitFor()
      await page.getByTestId("history-tab-0").click()
      assert.equal(
        await page
          .getByText("Historical second question", { exact: true })
          .count(),
        0,
      )
      await updateHistory(0, "Historical first question")
      await page
        .getByText("Historical first question", { exact: true })
        .waitFor()
      await updateHistory(1, "Delayed second question")
      assert.equal(
        await page
          .getByText("Delayed second question", { exact: true })
          .count(),
        0,
      )
      await updateHistory(0, "Historical first question")
      await page
        .getByText("Historical first question", { exact: true })
        .waitFor()
    },
  )
  await run(
    "input and actual confirmation modal retain keyboard ownership",
    async () => {
      await reset()
      await page.getByLabel("QA editable input").focus()
      await page.keyboard.press("Enter")
      await page.keyboard.press("Enter")
      assert.equal((await records()).length, 0)
      await page.getByTestId("host-previous-screen-btn").click()
      await page.getByRole("alertdialog").waitFor()
      await page.keyboard.press("ArrowRight")
      await page.keyboard.press("ArrowRight")
      assert.equal((await records()).length, 0)
    },
  )
  await run(
    "native fullscreen hides private controls while double-Enter and single-Escape still work",
    async () => {
      await reset()
      await page.getByTestId("enter-fullscreen").click()
      await page.waitForFunction(() => Boolean(document.fullscreenElement))
      assert.equal(await page.getByTestId("manager-control-toolbar").count(), 0)
      await page.keyboard.press("Enter")
      await page.keyboard.press("Enter")
      assert.equal((await records()).length, 1)
      assert.equal((await records())[0].command.action, "END_ANSWER_TIMER")
      await page.keyboard.press("Escape")
      await page.waitForFunction(() => !document.fullscreenElement)
      await page.getByTestId("manager-control-toolbar").waitFor()
      assert.equal(
        await page.getByTestId("host-end-timer-btn").isDisabled(),
        true,
      )
      await page.evaluate(() => window.hostCommandQa.ack(0))
    },
  )
  await run(
    "fullscreen rejection restores management controls and reports its existing error",
    async () => {
      await reset()
      await page.evaluate(() => window.hostCommandQa.denyFullscreen())
      await page.getByTestId("enter-fullscreen").click()
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="fixture-state"]').dataset
            .error === "fullscreen-denied",
      )
      assert.equal(
        await page.getByTestId("manager-control-toolbar").isVisible(),
        true,
      )
      assert.equal(
        await page.evaluate(() => Boolean(document.fullscreenElement)),
        false,
      )
    },
  )
  await reset({ connected: false })
  const filename = "disconnected-private-toolbar.png"
  await page.screenshot({ path: path.join(evidence, filename) })
  shots.push({
    name: filename,
    sha256: hash(await readFile(path.join(evidence, filename))),
  })
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}

const files = []
for (const filename of originalFiles) {
  const bytes = baseline
    ? execFileSync("git", ["show", `${base}:${filename}`], { cwd: root })
    : await readFile(path.join(root, filename))
  files.push({ path: filename, sha256: hash(bytes) })
}

if (!baseline) {
  for (const filename of [
    "host-command-channel.ts",
    "use-host-game-command.ts",
  ]) {
    const relative = `packages/web/src/features/game/components/${filename}`
    files.push({
      path: relative,
      sha256: hash(await readFile(path.join(root, relative))),
    })
  }
}

const receipt = {
  at: new Date().toISOString(),
  baseline,
  sourceBase: base,
  status:
    checks.every((check) => check.passed) && !errors.length
      ? "passed"
      : "failed",
  scope:
    "Actual first-party toolbar and keyboard/fullscreen hooks in Chromium; controlled ACK/connection fault injection. Not real server gameplay or PSTN.",
  checks,
  errors,
  screenshots: shots,
  files,
  bundles: { js: hash(js), css: hash(css) },
}
await writeFile(
  path.join(here, `${label}-browser-results.json`),
  `${JSON.stringify(receipt, null, 2)}\n`,
)
console.log(
  JSON.stringify(
    {
      status: receipt.status,
      checks: checks.map(({ name, passed, error }) => ({
        name,
        passed,
        error,
      })),
      errors,
    },
    null,
    2,
  ),
)

if (receipt.status !== "passed") {
  process.exitCode = 1
}
