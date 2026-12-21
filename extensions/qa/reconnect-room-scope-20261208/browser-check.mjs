import { createServer } from "node:http"
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const out = process.env.QA_OUT

if (!out || !path.isAbsolute(out)) {
  throw new Error("QA_OUT must be a new absolute evidence directory")
}

await mkdir(out, { recursive: false })
const errors = []
const unexpectedRequests = []
const consoleErrors = []
const html =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><main id="root"></main><script type="module" src="/fixture.mjs"></script></body></html>'
let browser = null
let server = null
let report = { status: "FAIL", checks: [] }
let sourceInputs = []
let port = null

try {
  const built = await build({
    absWorkingDir: root,
    nodePaths: [path.join(root, "extensions/node_modules")],
    entryPoints: [path.join(here, "fixture.tsx")],
    outfile: path.join(out, "fixture.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    metafile: true,
    alias: {
      "@razzia/extensions": path.join(root, "extensions/src"),
      "@razzia/common": path.join(root, "packages/common/src"),
      "@razzia/web": path.join(root, "packages/web/src"),
    },
    plugins: [
      {
        name: "synthetic-roster-only",
        setup(builder) {
          builder.onResolve(
            {
              filter: /^@razzia\/web\/features\/manager\/roster-queries$/,
            },
            () => ({ path: path.join(here, "mock-roster.ts") }),
          )
        },
      },
    ],
    define: {
      "process.env.NODE_ENV": '"development"',
      "import.meta.env": JSON.stringify({
        DEV: true,
        PROD: false,
        MODE: "test",
      }),
    },
  })
  const inputs = Object.keys(built.metafile.inputs)
  const hashes = new Map()

  for (const input of inputs) {
    // Esbuild records this generated define as a virtual module, not a source file.
    if (input === "<define:import.meta.env>") {
      continue
    }

    const resolved = await realpath(path.resolve(root, input))

    if (
      /(\/packages\/(web|common|socket)\/src\/|\/extensions\/src\/)/.test(
        resolved,
      )
    ) {
      if (!resolved.startsWith(root + path.sep)) {
        throw new Error(`Foreign first-party source: ${resolved}`)
      }

      hashes.set(
        path.relative(root, resolved),
        createHash("sha256")
          .update(await readFile(resolved))
          .digest("hex"),
      )
    }
  }

  for (const relative of [
    "packages/web/src/features/game/components/GameWrapper.tsx",
    "packages/web/src/pages/party/manager/$gameId.tsx",
    ...["fixture.tsx", "mock-roster.ts", "browser-check.mjs"].map((name) =>
      path.relative(root, path.join(here, name)),
    ),
  ]) {
    hashes.set(
      relative,
      createHash("sha256")
        .update(await readFile(path.join(root, relative)))
        .digest("hex"),
    )
  }

  sourceInputs = [...hashes]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, sha256]) => ({ file, sha256 }))
  await writeFile(
    path.join(out, "source-inputs.json"),
    JSON.stringify(sourceInputs, null, 2),
  )
  const script = await readFile(path.join(out, "fixture.mjs"))
  server = createServer((request, response) => {
    if (request.url === "/") {
      response.writeHead(200, { "content-type": "text/html" })
      response.end(html)

      return
    }

    if (request.url === "/fixture.mjs") {
      response.writeHead(200, { "content-type": "text/javascript" })
      response.end(script)

      return
    }

    unexpectedRequests.push(request.url)
    response.writeHead(404)
    response.end()
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  ;({ port } = server.address())
  const origin = `http://127.0.0.1:${port}`
  browser = await chromium.launch({
    executablePath:
      process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
    timeout: 15000,
  })
  const page = await browser.newPage()
  page.on("pageerror", (error) => errors.push(String(error.stack ?? error)))
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text())
    }
  })
  await page.route("**/*", async (route) => {
    const url = route.request().url()

    if (url === `${origin}/` || url === `${origin}/fixture.mjs`) {
      await route.continue()

      return
    }

    unexpectedRequests.push(url)
    await route.abort()
  })
  await page.goto(origin, { waitUntil: "load", timeout: 15000 })
  await page.waitForFunction(() => Boolean(window.reconnectScopeReport), null, {
    timeout: 15000,
  })
  report = await page.evaluate(() => window.reconnectScopeReport)
} catch (error) {
  errors.push(String(error.stack ?? error))
} finally {
  await browser?.close()

  if (server?.listening) {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  }

  const success =
    report.status === "PASS" &&
    errors.length === 0 &&
    unexpectedRequests.length === 0 &&
    consoleErrors.length === 0
  const receipt = {
    ...report,
    status: success ? "PASS" : "FAIL",
    kind: "Real React hook/store and scoped consumers; synthetic inbound listeners, no live transport",
    gitHead: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
    gitStatus: execFileSync("git", ["status", "--short"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
    errors,
    consoleErrors,
    unexpectedRequests,
    port,
    cleanup: {
      browserClosed: !browser?.isConnected(),
      listenerClosed: !server?.listening,
    },
    sourceInputs,
  }
  await writeFile(
    path.join(out, "receipt.json"),
    JSON.stringify(receipt, null, 2),
  )
  console.log(
    JSON.stringify(
      {
        status: receipt.status,
        passed: report.checks.filter((entry) => entry.passed).length,
        total: report.checks.length,
        failures: report.checks
          .filter((entry) => !entry.passed)
          .map((entry) => entry.name),
        errors,
        consoleErrors,
        unexpectedRequests,
        cleanup: receipt.cleanup,
      },
      null,
      2,
    ),
  )
  process.exitCode = success ? 0 : 1
}
