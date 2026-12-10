import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { resolve, join, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"

const root = resolve(process.argv[2])
const expectedHead = process.argv[3]
const output = resolve(process.argv[4])
const here = dirname(fileURLToPath(import.meta.url))
assert.match(expectedHead, /^[a-f0-9]{40}$/)
const head = () =>
  execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim()
assert.equal(head(), expectedHead)
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const pins = {
  "extensions/src/platform-ui/dialog.tsx":
    "234d5eff430681863b39c27e80a9381beaf6e01cd56356d5af0efbe5572196ab",
  "packages/web/src/features/quizz/components/studio/studio-question-import-controls.tsx":
    "75019fc06c3729400737e514acd5972b335d84e99f115bc8b2e12d6a3d23fff7",
}
for (const [path, digest] of Object.entries(pins))
  assert.equal(hash(readFileSync(join(root, path))), digest)
mkdirSync(output, { recursive: false })
const started = Date.now()
const receipt = {
  sourceHead: expectedHead,
  scope:
    "Six isolated real React/Radix/native-dialog lifecycle checks; not full product or visual acceptance",
  sourcePins: pins,
  fixtureSha256: hash(readFileSync(join(here, "fixture.tsx"))),
  runnerSha256: hash(readFileSync(fileURLToPath(import.meta.url))),
  status: "RUNNING",
  checks: [],
}
let browser
let server
let port
let failure
try {
  const { build } = await import(
    pathToFileURL(join(root, "extensions/node_modules/esbuild/lib/main.js"))
  )
  const fixture = readFileSync(join(here, "fixture.tsx"), "utf8").replaceAll(
    "__SOURCE__",
    root,
  )
  const bundle = await build({
    stdin: {
      contents: fixture,
      loader: "tsx",
      resolveDir: join(root, "extensions"),
      sourcefile: "dialog-focus-fixture.tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    metafile: true,
  })
  const code = bundle.outputFiles[0].contents
  receipt.bundleSha256 = hash(code)
  writeFileSync(
    join(output, "bundle-inputs.json"),
    JSON.stringify(bundle.metafile, null, 2),
  )
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Dialog lifecycle</title><body><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>'
  server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store")
    if (req.url === "/fixture.mjs") {
      res.setHeader("Content-Type", "text/javascript")
      res.end(code)
    } else if (req.url?.startsWith("/?mode=")) {
      res.setHeader("Content-Type", "text/html; charset=utf-8")
      res.end(html)
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise((ok, no) => {
    server.once("error", no)
    server.listen(0, "127.0.0.1", ok)
  })
  port = server.address().port
  receipt.port = port
  process.env.PLAYWRIGHT_BROWSERS_PATH =
    resolve(process.argv[5])
  const { chromium, expect } = await import(
    pathToFileURL(
      join(root, "extensions/node_modules/@playwright/test/index.mjs"),
    )
  )
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
  const modes = [
    "host-explicit",
    "host-default",
    "host-disconnected",
    "native-normal",
    "native-early-latest",
    "native-disconnected",
  ]
  for (const mode of modes) {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 700 },
    })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    try {
      await page.goto("http://127.0.0.1:" + port + "/?mode=" + mode)
      const launcher = page.locator("#launcher")
      await launcher.focus()
      await launcher.press("Enter")
      const dialog = page.getByTestId("focus-dialog")
      await expect(dialog).toBeVisible()
      assert.equal(
        await dialog.evaluate((node) => node.tagName),
        mode.startsWith("host-") ? "DIV" : "DIALOG",
      )
      if (mode === "native-early-latest") {
        await dialog.locator("#switch-target").click()
        await expect(page.locator("#phase")).toHaveText("ref switched")
        await expect(dialog).toBeVisible()
        assert.equal(await dialog.evaluate((node) => node.open), true)
        await dialog.locator("#unmount").click()
      } else if (mode === "native-disconnected") {
        await dialog.locator("#unmount").click()
      } else {
        await page.keyboard.press("Escape")
      }
      await expect(dialog).toBeHidden()
      const expectedTarget =
        mode === "native-normal" || mode === "native-early-latest"
          ? "alternate"
          : "launcher"
      await expect(page.locator("#" + expectedTarget)).toBeFocused()
      await expect(page.locator("#" + expectedTarget)).toBeEnabled()
      assert.deepEqual(errors, [])
      if (mode === "host-explicit" || mode === "native-early-latest") {
        await page.screenshot({
          path: join(output, mode + ".png"),
          fullPage: false,
        })
      }
      receipt.checks.push({
        mode,
        status: "PASS",
        expectedTarget,
        actualTarget: await page.evaluate(() => document.activeElement?.id),
        pageErrors: errors,
      })
    } catch (error) {
      await page
        .screenshot({
          path: join(output, mode + "-failed.png"),
          fullPage: false,
          timeout: 5000,
        })
        .catch(() => {})
      receipt.checks.push({
        mode,
        status: "FAIL",
        error: String(error),
        pageErrors: errors,
      })
      throw error
    } finally {
      await page.close()
    }
  }
  assert.equal(receipt.checks.length, 6)
  assert.equal(head(), expectedHead)
  for (const [path, digest] of Object.entries(pins))
    assert.equal(hash(readFileSync(join(root, path))), digest)
  receipt.status = "PASS"
} catch (error) {
  failure = error
  receipt.status = "FAIL"
  receipt.error = String(error?.stack ?? error)
} finally {
  if (browser) await browser.close()
  if (server?.listening) {
    server.closeAllConnections()
    await new Promise((ok, no) =>
      server.close((error) => (error ? no(error) : ok())),
    )
  }
  receipt.closed = {
    browser: !browser || !browser.isConnected(),
    server: !server || !server.listening,
  }
  receipt.elapsedSeconds = (Date.now() - started) / 1000
  receipt.finishedAtUtc = new Date().toISOString()
  writeFileSync(join(output, "receipt.json"), JSON.stringify(receipt, null, 2))
  console.log(JSON.stringify(receipt))
}
if (failure) process.exitCode = 1
