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
const baseline = process.env.QA_BASELINE === "1",
  out = path.join(
    root,
    ".presentation-themes-evidence",
    `theme-selection-${baseline ? "before" : "after"}`,
  )
await mkdir(out, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(out, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  nodePaths: [path.join(root, "extensions/node_modules")],
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
  },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env": JSON.stringify({
      VITE_TADAZZ_THEME_BUILDER_ENABLED: "true",
    }),
  },
})
const js = await readFile(path.join(out, "fixture.mjs")),
  errors = [],
  requests = [],
  checks = []
const server = createServer((req, res) => {
  res.writeHead(200, {
    "content-type":
      req.url === "/fixture.mjs" ? "text/javascript" : "text/html",
  })
  res.end(
    req.url === "/fixture.mjs"
      ? js
      : '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.mjs"></script></body></html>',
  )
})
await new Promise((r) => {
  server.listen(0, "127.0.0.1", r)
})
let browser = undefined,
  failure = undefined,
  observations = undefined

try {
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage()
  page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
  let current = "a",
    enteredA = false,
    releaseA = undefined
  const gate = new Promise((r) => {
    releaseA = r
  })
  const workspaces = {
    a: "11111111-1111-4111-8111-111111111111",
    b: "22222222-2222-4222-8222-222222222222",
  }
  await page.route("**/api/themes/**", async (route) => {
    const { pathname } = new URL(route.request().url())
    requests.push({ method: route.request().method(), pathname })

    if (pathname === "/api/themes/workspaces") {
      await route.fulfill({
        json: { workspaces: { [workspaces[current]]: ["author"] } },
      })

      return
    }

    const account = pathname.includes(workspaces.a) ? "a" : "b"
    const receipt = await page.evaluate(
      (workspaceAccount) =>
        window.themeSelectionQA.publications[workspaceAccount],
      account,
    )

    if (pathname.endsWith("/publications")) {
      await route.fulfill({
        json: {
          publications: [
            {
              id: receipt.document.id,
              version: receipt.version,
              digest: receipt.digest,
              name: receipt.document.name,
            },
          ],
        },
      })

      return
    }

    if (account === "a") {
      enteredA = true
      await gate
    }

    await route.fulfill({ json: receipt }).catch(() => {
      // The account-switch scenario may have already aborted this request.
    })
  })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.themeSelectionQA))
  const select = page.getByRole("combobox", {
    name: "Published theme",
    exact: true,
  })
  await select.click()
  await page
    .getByRole("option", { name: "Synthetic Theme a · 1.0.0", exact: true })
    .click()
  await page.waitForFunction(() =>
    document.querySelector('[role="status"]')?.textContent?.includes("Loading"),
  )
  assert(enteredA)
  current = "b"
  await page.evaluate(() => window.themeSelectionQA.account("b"))
  await select.click()
  await page
    .getByRole("option", { name: "Synthetic Theme b · 1.0.0", exact: true })
    .click()
  await page.waitForTimeout(400)
  observations = {
    selected: await page.evaluate(() => window.themeSelectionQA.selected()),
    pending: await page.getByRole("status").allTextContents(),
    requests,
  }

  if (baseline) {
    assert.deepEqual(observations.selected, [])
    assert(observations.pending.length)
    checks.push(
      "REPRODUCED: aborted previous-account publication leaves pending and blocks new selection",
    )
  } else {
    await page.waitForFunction(
      () => window.themeSelectionQA.selected().length === 1,
    )
    const values = await page.evaluate(() => window.themeSelectionQA.selected())
    assert.equal(values[0].account, "synthetic-b")
    assert.equal(values[0].value.pin.workspaceId, workspaces.b)
    assert.equal(await page.getByRole("status").count(), 0)
    releaseA()
    await page.waitForTimeout(150)
    assert.equal(
      (await page.evaluate(() => window.themeSelectionQA.selected())).length,
      1,
    )
    assert.deepEqual(errors, [])
    checks.push(
      "New account selects its own published theme after previous request aborts; stale response cannot apply",
    )
  }

  releaseA()
} catch (e) {
  failure = String(e.stack ?? e)
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => {
    server.close(r)
  })
}

const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  baseline,
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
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
console.log(JSON.stringify(receipt))

if (failure) {
  process.exitCode = 1
}
