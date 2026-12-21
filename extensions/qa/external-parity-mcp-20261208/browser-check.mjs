import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { createServer } from "node:https"
import { execFileSync } from "node:child_process"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { build, version } from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const engine = process.env.QA_BROWSER ?? "chromium"

if (engine !== "chromium" && engine !== "webkit") {
  throw new Error("QA_BROWSER must be chromium or webkit")
}

const browserType = { chromium, webkit }[engine]
const output = path.join(
  root,
  ".sdk-parity-evidence",
  engine === "chromium" ? "mcp-browser" : `mcp-browser-${engine}`,
)
await mkdir(output, { recursive: true })
const require = createRequire(path.join(root, "extensions/package.json"))
const buildCapture = require(
  path.join(root, "extensions/deployment/package-runtime/build-capture.cjs"),
)
const captureBridge = await buildCapture({ build, version }, root)
const plugin = {
  name: "native-widget-import-boundaries",
  setup(builder) {
    // Native-only styles stay outside this external-renderer fixture. Production uses its existing Vite CSS build.
    builder.onResolve({ filter: /^\// }, (args) =>
      args.kind === "url-token"
        ? { path: args.path, external: true }
        : undefined,
    )
    builder.onResolve({ filter: /^tailwindcss$/ }, () => ({
      path: "tailwindcss",
      external: true,
    }))
    builder.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
      path: path.resolve(path.dirname(args.importer), args.path.slice(0, -7)),
      namespace: "inline-css",
    }))
    builder.onLoad({ filter: /.*/, namespace: "inline-css" }, async (args) => ({
      contents: await readFile(args.path, "utf8"),
      loader: "text",
    }))
    builder.onResolve(
      { filter: /^virtual:tadazz-native-v2-definitions$/ },
      () => ({
        path: "definitions",
        namespace: "fixture",
      }),
    )
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
      contents: "export const builtDefinitions=[]",
      loader: "js",
    }))
    builder.onResolve(
      { filter: /^@razzia\/extensions\/presentation$/ },
      (args) => {
        if (args.importer.endsWith("/PhotoCardGrid.tsx")) {
          return {
            path: path.join(
              root,
              "extensions/src/mcp-app/widget/native-photo-card-port.ts",
            ),
          }
        }
      },
    )
    builder.onResolve(
      { filter: /^@razzia\/web\/features\/game\/utils\/constants$/ },
      (args) => {
        if (args.importer.endsWith("/PhotoCardGrid.tsx")) {
          return {
            path: path.join(
              root,
              "packages/web/src/features/game/utils/answer-style.ts",
            ),
          }
        }
      },
    )
    builder.onResolve(
      { filter: /^(?:react(?:-dom)?(?:\/.*)?|zod)$/ },
      (args) => ({
        path: require.resolve(args.path),
      }),
    )
  },
}
const common = {
  absWorkingDir: root,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "safari17"],
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [path.join(root, "extensions/node_modules")],
  alias: {
    "@razzia/web": path.join(root, "packages/web/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/extensions": path.join(root, "extensions/src"),
  },
  loader: {
    ".woff2": "dataurl",
    ".woff": "dataurl",
    ".mp3": "dataurl",
    ".png": "dataurl",
    ".svg": "dataurl",
  },
  plugins: [plugin],
  logLevel: "warning",
}
await build({
  ...common,
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(output, "host.js"),
})
await build({
  ...common,
  entryPoints: [path.join(here, "theme.tsx")],
  outfile: path.join(output, "theme.js"),
})
await build({
  absWorkingDir: root,
  stdin: {
    contents:
      'export {sandboxDocument} from "./extensions/src/server/packages/runtime-access.ts"',
    resolveDir: root,
    loader: "ts",
  },
  outfile: path.join(output, "sandbox-document.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  logLevel: "silent",
})
const { sandboxDocument } = require(path.join(output, "sandbox-document.cjs"))
const [hostJs, themeJs, themeCss] = await Promise.all([
  readFile(path.join(output, "host.js")),
  readFile(path.join(output, "theme.js")),
  readFile(path.join(output, "theme.css")),
])
assert(themeJs.length + themeCss.length < 3_000_000, "Runtime bundle budget")

try {
  await readFile(path.join(output, "tls.key"))
} catch {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(output, "tls.key"),
      "-out",
      path.join(output, "tls.crt"),
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ],
    { stdio: "ignore" },
  )
}

const tls = {
  key: await readFile(path.join(output, "tls.key")),
  cert: await readFile(path.join(output, "tls.crt")),
}
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpt8AAAAASUVORK5CYII=",
  "base64",
)
const wav = Buffer.alloc(44 + 8000 * 2 * 30)
wav.write("RIFF", 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(8000, 24)
wav.writeUInt32LE(16000, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(wav.length - 44, 40)
const stats = { runtimeRequests: 0, imageRequests: 0, audioRequests: 0 }
let parentOrigin = ""
const childServer = createServer(tls, (request, response) => {
  if (request.url.startsWith("/render?")) {
    stats.runtimeRequests += 1
    const doc = sandboxDocument(
      themeJs.toString(),
      `${themeCss.toString()}\nhtml,body,#root{width:100%;height:100%;margin:0}*{box-sizing:border-box}`,
      parentOrigin,
      undefined,
      captureBridge.source,
    )
    response.writeHead(200, {
      "Content-Type": "text/html",
      "Content-Security-Policy": doc.csp,
    })
    response.end(doc.html)

    return
  }

  response.writeHead(404)
  response.end()
})
await new Promise((resolve) => {
  childServer.listen(0, "127.0.0.1", resolve)
})
const runtimeOrigin = `https://127.0.0.1:${childServer.address().port}`
const parentServer = createServer(tls, (request, response) => {
  if (request.url === "/host.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" })
    response.end(hostJs)

    return
  }

  if (request.url.endsWith("/image.png")) {
    stats.imageRequests += 1
    setTimeout(() => {
      response.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": png.length,
      })
      response.end(png)
    }, 700)

    return
  }

  if (request.url.endsWith("/invalid.png")) {
    response.writeHead(200, { "Content-Type": "text/html" })
    response.end("<h1>Denied</h1>")

    return
  }

  if (request.url.endsWith("/silence.wav")) {
    stats.audioRequests += 1
    response.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": wav.length,
    })
    response.end(wav)

    return
  }

  if (request.url === "/favicon.ico") {
    response.writeHead(204)
    response.end()

    return
  }

  response.writeHead(200, { "Content-Type": "text/html" })
  response.end(
    '<!doctype html><style>html,body{margin:0;background:#122b3a;color:white}#root{width:1200px;height:675px}#controls{min-height:40px;display:flex;gap:12px}.w-full{width:100%}.h-full{height:100%}.relative{position:relative}.absolute{position:absolute}.inset-0{inset:0}iframe{display:block;border:0}button,input{font:inherit;padding:8px}audio{width:100%}.contents{display:contents}</style><div id="root"></div><div id="controls"></div><script src="/host.js"></script>',
  )
})
await new Promise((resolve) => {
  parentServer.listen(0, "127.0.0.1", resolve)
})
parentOrigin = `https://127.0.0.1:${parentServer.address().port}`
const browser = await browserType.launch({
  headless: true,
  ...(engine === "chromium"
    ? {
        executablePath:
          process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
        args: ["--no-sandbox"],
      }
    : {}),
})
const checks = [],
  errors = [],
  violations = [],
  externalRequests = []
let localObjectUrlRequests = 0
const record = (name) => {
  checks.push(name)
  console.log("PASS", name)
}
let page = null

try {
  page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 1200, height: 760 },
  })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())

    // WebKit reports local Blob reads through routing; they never leave their owning origin.
    if (url.protocol === "blob:" && url.origin === parentOrigin) {
      localObjectUrlRequests += 1

      return route.continue()
    }

    if (url.hostname !== "127.0.0.1") {
      externalRequests.push(url.origin + url.pathname)

      return route.abort()
    }

    return route.continue()
  })
  await page.addInitScript(() => {
    window.__fixtureErrors = []
    window.addEventListener("error", (event) =>
      window.__fixtureErrors.push({
        message: event.message,
        issues: event.error?.issues,
        stack: event.error?.stack,
      }),
    )
    window.__policyViolations = []
    window.__runtimeIntents = []
    document.addEventListener("securitypolicyviolation", (event) =>
      window.__policyViolations.push({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
      }),
    )
    window.addEventListener("message", (event) => {
      if (event.data?.type?.endsWith("_INTENT")) {
        window.__runtimeIntents.push(event.data.type)
      }
    })
  })
  await page.goto(
    `${parentOrigin}/?runtime=${encodeURIComponent(
      runtimeOrigin,
    )}&imageHash=${createHash("sha256")
      .update(png)
      .digest("hex")}&mediaHash=${createHash("sha256")
      .update(wav)
      .digest("hex")}`,
    { waitUntil: "domcontentloaded" },
  )
  await page.waitForFunction(() => Boolean(window.mcpQA))
  const state = () => page.evaluate(() => window.mcpQA.state())
  assert.equal(
    (await state()).questionPresentation?.questionId,
    `preview-card-${"1".repeat(64)}`,
  )
  await page.evaluate(() => window.mcpQA.tick(10000))
  assert.equal((await state()).clock.elapsedMs, 0)
  record(
    "image hydration and renderer readiness preserve the full reading interval",
  )
  async function runtime() {
    await page
      .locator('[data-testid="package-runtime-frame"]')
      .waitFor({ state: "visible" })
    const frame = await (
      await page
        .locator('[data-testid="package-runtime-frame"]')
        .elementHandle()
    ).contentFrame()
    await frame.waitForFunction(() =>
      Boolean(window.runtimeQA?.sample().snapshot),
    )

    return frame
  }
  let child = await runtime()
  const sample = () => child.evaluate(() => window.runtimeQA.sample())
  await page.locator("audio").waitFor({ state: "attached" })
  await page.waitForFunction(
    () => window.mcpQA.state().questionPresentation === null,
  )
  let current = await sample()
  assert.equal(current.snapshot.question, "Question 1")
  assert.equal(current.snapshot.canAnswer, false)
  assert.equal(current.color, "rgb(205, 238, 255)")
  assert(current.image.startsWith("data:image/png;base64,"))
  assert.equal(current.imageComplete, 1)
  assert(current.snapshot.backgroundImage.startsWith("data:image/png;base64,"))
  assert.equal((await state()).clock.elapsedMs, 0)
  record(
    "verified external definition, hydrated image, native fill and semantic overrides render",
  )
  await page.locator("audio").waitFor({ state: "attached" })
  assert.equal(await page.locator("audio").count(), 1)
  assert(
    (await page
      .locator("audio")
      .evaluate((node) => node.getBoundingClientRect().width)) > 200,
  )
  record(
    "native audio occupies the SDK media rectangle above the isolated renderer",
  )
  const { identity } = current
  await page.evaluate(() => {
    window.mcpQA.tick(2000)
    window.mcpQA.select("voting")
  })
  // The iframe receives its state asynchronously; request counts below prove no bitmap refetch.
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.phase === "voting",
    undefined,
    { timeout: 5000 },
  )
  assert.equal(
    (await sample()).snapshot.phase,
    "voting",
    "Phase state must not wait for a refreshed bitmap capability",
  )
  current = await sample()
  assert.equal(current.identity, identity)
  assert.equal(current.sameHeading, true)
  assert.equal(current.snapshot.answers.length, 3)
  assert.equal(current.snapshot.remainingMs, 5000)
  assert.equal(stats.runtimeRequests, 1)
  assert.equal(stats.imageRequests, 1)
  assert.equal(stats.audioRequests, 1)
  record(
    "question to voting preserves the live iframe despite refreshed capability URLs",
  )
  await page.evaluate(() => window.mcpQA.tick(1000))
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.remainingMs === 4000,
  )
  await page.evaluate(() => window.mcpQA.pause())
  await child.waitForFunction(() => window.runtimeQA.sample().snapshot.paused)
  const paused = await sample()
  assert(paused.animations.every((animation) => animation.state !== "running"))
  await page.evaluate(() => window.mcpQA.tick(5000))
  assert.equal((await state()).clock.elapsedMs, 1000)
  assert.equal((await sample()).snapshot.remainingMs, 4000)
  assert.equal(
    await page.locator("audio").evaluate((node) => node.paused),
    true,
  )
  await page.evaluate(() => {
    window.mcpQA.resume()
    window.mcpQA.tick(500)
  })
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.remainingMs === 3500,
  )
  record("one native clock controls preview countdown, pause and trusted media")
  await page
    .locator('[data-testid="full-show-demo-controls"] button')
    .filter({ hasText: /^2$/ })
    .click()
  assert.match(
    await page
      .locator('[data-testid="full-show-demo-selection"]')
      .textContent(),
    /Selected 2/,
  )
  await page.locator('[data-testid="full-show-demo-reveal"]').click()
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.phase === "results",
  )
  current = await sample()
  assert.equal(current.identity, identity)
  assert.equal(current.sameAnswers, true)
  assert.equal(
    current.snapshot.answers.some((answer) => "correct" in answer),
    false,
  )
  await page.evaluate(() => window.mcpQA.tick(1500))
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.revealStage === "audience",
  )
  assert.equal(
    (await sample()).snapshot.answers.some((answer) => "correct" in answer),
    false,
  )
  await page.evaluate(() => window.mcpQA.tick(1500))
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.revealStage === "correct",
  )
  assert.equal((await sample()).snapshot.answers[1].correct, true)
  await page
    .locator(
      '[data-testid="full-show-demo-result"][data-demo-result="correct"]',
    )
    .waitFor()
  assert.equal(stats.runtimeRequests, 1)
  record(
    "local demo selection and shared result milestones preserve cards and hide early correctness",
  )
  await child.evaluate(() => window.runtimeQA.submit())
  assert.deepEqual(await page.evaluate(() => window.__runtimeIntents), [])
  record(
    "inline preview cannot send live answer, estimation or manager tie intents",
  )
  violations.push(...(await child.evaluate(() => window.__policyViolations)))
  await page.evaluate(() => window.mcpQA.replay())
  child = await runtime()
  await child.waitForFunction(
    (previous) => window.runtimeQA.sample().identity !== previous,
    identity,
  )
  await page.waitForFunction(
    () => window.mcpQA.state().questionPresentation === null,
  )
  assert.equal((await state()).clock.elapsedMs, 0)
  assert.equal((await state()).audioEpoch, 1)
  assert.equal(stats.runtimeRequests, 2)
  record("explicit replay creates a new document and a fresh readiness ticket")
  violations.push(...(await child.evaluate(() => window.__policyViolations)))
  await page.evaluate(() =>
    window.mcpQA.select("voting", "2", {
      image: false,
      media: false,
      fill: false,
      questionType: "multi",
    }),
  )
  child = await runtime()
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.question === "Question 2",
  )
  await page
    .locator('[data-testid="full-show-demo-controls"] button')
    .filter({ hasText: /^1$/ })
    .click()
  await page
    .locator('[data-testid="full-show-demo-controls"] button')
    .filter({ hasText: /^2$/ })
    .click()
  assert.equal(
    await page
      .locator(
        '[data-testid="full-show-demo-controls"] button[aria-pressed="true"]',
      )
      .count(),
    2,
  )
  await page.locator('[data-testid="full-show-demo-reveal"]').click()
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.phase === "results",
  )
  await page.evaluate(() => window.mcpQA.tick(3000))
  await page
    .locator(
      '[data-testid="full-show-demo-result"][data-demo-result="correct"]',
    )
    .waitFor()
  assert.equal(await page.locator("audio").count(), 0)
  record(
    "multi-select preview and native media cleanup work across authored questions",
  )
  violations.push(...(await child.evaluate(() => window.__policyViolations)))
  await page.evaluate(() =>
    window.mcpQA.select("voting", "3", {
      image: false,
      media: false,
      fill: false,
      questionType: "estimation",
    }),
  )
  child = await runtime()
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.question === "Question 3",
  )
  await page.locator('[data-testid="full-show-demo-controls"] input').fill("42")
  await page.locator('[data-testid="full-show-demo-reveal"]').click()
  await child.waitForFunction(
    () => window.runtimeQA.sample().snapshot.phase === "results",
  )
  await page.evaluate(() => window.mcpQA.tick(3000))
  await page.locator('[data-testid="full-show-demo-result"]').waitFor()
  assert.equal(
    await page.locator('[data-testid="full-show-demo-result"]').textContent(),
    "42",
  )
  record(
    "estimation preview uses bounded numeric input and the admitted result target",
  )
  violations.push(...(await child.evaluate(() => window.__policyViolations)))
  await page.evaluate(() =>
    window.mcpQA.select("question", "4", {
      image: "invalid",
      media: true,
      fill: false,
    }),
  )
  await page.waitForFunction(() => window.mcpQA.state().unavailable > 0)
  assert.equal(
    await page.locator('[data-testid="package-runtime-frame"]').count(),
    0,
  )
  assert.equal(await page.locator("audio").count(), 0)
  assert.equal((await state()).clock.elapsedMs, 0)
  record(
    "non-image capability response fails closed without spending reading time",
  )
  const presentedBefore = (await state()).presented
  await page.evaluate(() => {
    window.mcpQA.select("question", "5", { image: "valid", media: true })
    window.mcpQA.dispose()
  })
  await page.waitForTimeout(900)
  assert.equal(await page.locator("iframe,audio,video").count(), 0)
  assert.equal((await state()).presented, presentedBefore)
  record(
    "teardown cancels stale image work and releases runtime and media owners",
  )
  violations.push(...(await page.evaluate(() => window.__policyViolations)))
  assert.deepEqual(violations, [])
  assert.deepEqual(errors, [])
  assert.deepEqual(externalRequests, [])
  record("zero CSP violations, uncaught errors or non-loopback requests")
  await writeFile(
    path.join(output, "receipt.json"),
    JSON.stringify(
      {
        engine,
        browserVersion: browser.version(),
        fixture:
          "Actual full-show widget stage, playback, runtime host, SDK and strict production sandbox CSP",
        checks,
        stats,
        errors,
        violations,
        externalRequests,
        localObjectUrlRequests,
        captureBridgeSha256: createHash("sha256")
          .update(captureBridge.source)
          .digest("hex"),
        scope:
          "Synthetic loopback capabilities; server-side capability issuance is qualified separately",
      },
      null,
      2,
    ),
  )
  console.log(
    JSON.stringify({
      checks: checks.length,
      stats,
      receipt: path.join(output, "receipt.json"),
    }),
  )
} catch (error) {
  if (page) {
    console.error(
      "Browser evidence",
      JSON.stringify({
        errors,
        violations,
        externalRequests,
        parent: await page
          .locator("body")
          .innerText()
          .catch(() => ""),
        fixtureErrors: await page
          .evaluate(() => window.__fixtureErrors)
          .catch(() => []),
        state: await page
          .evaluate(() => window.mcpQA?.state())
          .catch(() => null),
      }),
    )
    await page
      .screenshot({ path: path.join(output, "failure.png"), fullPage: true })
      .catch(() => undefined)
  }

  throw error
} finally {
  await browser.close()
  await Promise.all([
    new Promise((resolve) => {
      parentServer.close(resolve)
    }),
    new Promise((resolve) => {
      childServer.close(resolve)
    }),
  ])
}
