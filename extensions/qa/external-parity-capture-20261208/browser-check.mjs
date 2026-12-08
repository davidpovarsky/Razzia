import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { build, version } from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const engine = process.env.QA_BROWSER ?? "chromium"
assert(engine === "chromium" || engine === "webkit")
const require = createRequire(import.meta.url)
const bridge = await require(
  path.join(root, "extensions/deployment/package-runtime/build-capture.cjs"),
)({ build, version }, root)
const output = path.join(root, ".sdk-parity-evidence", `capture-${engine}`)
await mkdir(output, { recursive: true })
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
const immutableRoot =
  process.env.QA_IMMUTABLE_BUNDLE_DIR ??
  path.join(root, ".sdk-parity-evidence/immutable-before-capture")
const immutableJs = await readFile(
  path.join(immutableRoot, "fixture.js"),
  "utf8",
)
const immutableCss = await readFile(
  path.join(immutableRoot, "fixture.css"),
  "utf8",
)
assert(
  !immutableJs.includes("CAPTURE_REQUEST"),
  "The pre-existing package contains no capture implementation",
)
const digest = (value) => createHash("sha256").update(value).digest("hex")
const immutableSha256 = digest(immutableJs)
const font = await readFile(
  path.join(
    root,
    "extensions/node_modules/@fontsource-variable/rubik/files/rubik-latin-wght-normal.woff2",
  ),
)
const css = `@font-face{font-family:CaptureRubik;src:url(data:font/woff2;base64,${font.toString("base64")}) format('woff2');font-weight:300 900;font-style:normal}html,body{margin:0;width:100%;height:100%;background:#123456}body::after{content:'';position:fixed;bottom:0;left:0;width:100%;height:8px;background:#1a70d0}#root{width:100%;height:100%;position:relative}#word{position:absolute;left:16px;top:12px;color:white;font:600 32px CaptureRubik,monospace;line-height:40px;white-space:pre}.card{position:absolute;left:20px;top:80px;width:80px;height:40px;border-radius:8px;background:#f00000}svg{position:absolute;left:264px;top:124px}`
const legacyJs = `window.addEventListener('message',event=>{if(event.source!==parent)return;const m=event.data;if(m.type==='DISPOSE'){document.getElementById('root').replaceChildren();parent.postMessage({type:'LEGACY_DISPOSED'},'*');return}if(m.type==='BOOTSTRAP'||m.type==='STATE_SNAPSHOT'){document.getElementById('root').innerHTML=m.snapshot?.empty?'':'<span id="word">Wii</span><div class="card"></div><svg width="32" height="32"><circle cx="16" cy="16" r="16" fill="#00ff00"/></svg>';if(m.type==='BOOTSTRAP')parent.postMessage({...m,type:'READY',runtimeApi:1},'*')}})`
let origin = ""
const server = createServer((request, response) => {
  response.setHeader("Content-Type", "text/html")

  if (request.url === "/frame" || request.url === "/immutable-frame") {
    const immutable = request.url === "/immutable-frame"
    const document = sandboxDocument(
      immutable ? immutableJs : legacyJs,
      immutable
        ? `${immutableCss}\nhtml,body,#root{margin:0;width:100%;height:100%}*{box-sizing:border-box}`
        : css,
      origin,
      undefined,
      bridge.source,
    )
    response.setHeader("Content-Security-Policy", document.csp)
    response.end(document.html)

    return
  }

  const immutable = request.url === "/immutable"
  response.end(
    `<!doctype html><html><body><iframe id="child" sandbox="allow-scripts" src="${immutable ? "/immutable-frame" : "/frame"}" style="width:${immutable ? 960 : 320}px;height:${immutable ? 540 : 180}px;border:0"></iframe><script>window.captureQA={messages:[]};window.addEventListener('message',e=>{if(e.source===document.getElementById('child').contentWindow)window.captureQA.messages.push(e.data)});</script></body></html>`,
  )
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
origin = `http://127.0.0.1:${server.address().port}`
const browser = await { chromium, webkit }[engine].launch({
  headless: true,
  ...(engine === "chromium"
    ? {
        executablePath:
          process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
      }
    : {}),
})
const errors = [],
  violations = [],
  externalRequests = [],
  checks = []
const record = (name) => {
  checks.push(name)
  console.log("PASS", name)
}
const context = await browser.newContext()
await context.exposeBinding("captureCsp", (_source, value) =>
  violations.push(value),
)
await context.addInitScript(() =>
  document.addEventListener("securitypolicyviolation", (event) =>
    window.captureCsp({
      directive: event.effectiveDirective,
      blocked: event.blockedURI,
    }),
  ),
)
let page = undefined
let counter = 0
let identity = {
  v: 1,
  channel: "a".repeat(64),
  roomId: "poster",
  questionId: "q1",
  role: "spectator",
  epoch: 1,
}
let sequence = 0
const nextId = () => {
  counter += 1

  return counter.toString(16).padStart(64, "0")
}
const send = (value) =>
  page.evaluate(
    (message) =>
      document.getElementById("child").contentWindow.postMessage(message, "*"),
    value,
  )
const state = (snapshot = {}, initial = false) => {
  sequence += 1

  return send({
    ...identity,
    type: initial ? "BOOTSTRAP" : "STATE_SNAPSHOT",
    sequence,
    snapshot,
    ...(initial ? { assetMap: {} } : {}),
  })
}
const captureRequest = (change = {}) => ({
  ...identity,
  type: "CAPTURE_REQUEST",
  captureId: nextId(),
  width: 320,
  height: 180,
  ...change,
})
const result = async (captureId) => {
  await page.waitForFunction(
    (id) =>
      window.captureQA.messages.some(
        (message) =>
          message.captureId === id &&
          (message.type === "CAPTURE_RESULT" ||
            message.type === "CAPTURE_ERROR"),
      ),
    captureId,
    { timeout: 7000 },
  )

  return page.evaluate(
    (id) =>
      window.captureQA.messages.find(
        (message) =>
          message.captureId === id &&
          (message.type === "CAPTURE_RESULT" ||
            message.type === "CAPTURE_ERROR"),
      ),
    captureId,
  )
}
const capture = async (change = {}) => {
  const request = captureRequest(change)
  await send(request)

  return result(request.captureId)
}
const pixels = (dataUrl) =>
  page.evaluate(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = image.width
    canvas.height = image.height
    const paint = canvas.getContext("2d")
    paint.drawImage(image, 0, 0)
    const values = paint.getImageData(0, 0, canvas.width, canvas.height).data
    const counts = { background: 0, red: 0, green: 0, footer: 0, oldTheme: 0 }
    let whiteLeft = 9999,
      whiteRight = -1
    for (let index = 0; index < values.length; index += 4) {
      const r = values[index],
        g = values[index + 1],
        b = values[index + 2],
        a = values[index + 3]

      if (a < 250) {
        continue
      }

      if (r === 18 && g === 52 && b === 86) {
        counts.background += 1
      }

      if (r === 240 && g === 0 && b === 0) {
        counts.red += 1
      }

      if (r === 0 && g === 255 && b === 0) {
        counts.green += 1
      }

      if (r === 26 && g === 112 && b === 208) {
        counts.footer += 1
      }

      if (r === 16 && g === 32 && b === 48) {
        counts.oldTheme += 1
      }

      const x = (index / 4) % canvas.width,
        y = Math.floor(index / 4 / canvas.width)

      if (y < 65 && x < 180 && r > 220 && g > 220 && b > 220) {
        whiteLeft = Math.min(whiteLeft, x)
        whiteRight = Math.max(whiteRight, x)
      }
    }

    return {
      width: image.width,
      height: image.height,
      ...counts,
      textWidth: whiteRight - whiteLeft + 1,
    }
  }, dataUrl)

try {
  page = await context.newPage()
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("request", (request) => {
    if (
      /^https?:/u.test(request.url()) &&
      !request.url().startsWith(`${origin}/`)
    ) {
      externalRequests.push(request.url())
    }
  })
  await page.goto(origin)
  const child = page.frames().find((frame) => frame.url() === `${origin}/frame`)
  await state({}, true)
  await child.waitForFunction(() => document.getElementById("word"))
  const first = await capture()
  assert.equal(first.type, "CAPTURE_RESULT", JSON.stringify(first))
  const colors = await pixels(first.dataUrl)
  assert.equal(colors.width, 320)
  assert.equal(colors.height, 180)
  assert(
    colors.background > 45000 &&
      colors.red > 2900 &&
      colors.green > 650 &&
      colors.footer > 2400,
    JSON.stringify(colors),
  )
  await writeFile(
    path.join(output, "custom-theme.png"),
    Buffer.from(first.dataUrl.slice(22), "base64"),
  )
  record(
    "real custom theme colors, SVG, body background and fixed pseudo decoration survive opaque capture",
  )
  const textWidth = await child.evaluate(() => {
    const canvas = document.createElement("canvas")
    const paint = canvas.getContext("2d")
    paint.font = '600 32px "CaptureRubik"'
    const metrics = paint.measureText("Wii")

    return metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
  })
  assert(
    Math.abs(colors.textWidth - textWidth) < 4,
    JSON.stringify({ actual: colors.textWidth, expected: textWidth }),
  )
  record("embedded custom font glyph geometry is retained in raster pixels")
  assert.equal(await child.locator("iframe").count(), 0)
  record("capture creates no helper iframe or foreign document dependency")
  const forged = captureRequest({ channel: "f".repeat(64) })
  await send(forged)
  const wrongSource = captureRequest()
  await child.evaluate((value) => window.postMessage(value, "*"), wrongSource)
  const boundary = await capture()
  assert.equal(boundary.type, "CAPTURE_RESULT")
  assert.equal(
    await page.evaluate(
      (ids) =>
        window.captureQA.messages.filter((message) =>
          ids.includes(message.captureId),
        ).length,
      [forged.captureId, wrongSource.captureId],
    ),
    0,
  )
  record(
    "wrong channel and non-parent source are ignored without affecting a valid request",
  )
  const busyFirst = captureRequest(),
    busySecond = captureRequest()
  await page.evaluate(
    (messages) => {
      for (const message of messages) {
        document.getElementById("child").contentWindow.postMessage(message, "*")
      }
    },
    [busyFirst, busySecond],
  )
  assert.equal((await result(busySecond.captureId)).code, "BUSY")
  assert.equal((await result(busyFirst.captureId)).type, "CAPTURE_RESULT")
  record("one capture per frame bounds concurrent raster work")
  const cancelled = captureRequest()
  const { width: _width, height: _height, ...cancelIdentity } = cancelled
  await page.evaluate(
    (messages) => {
      for (const message of messages) {
        document.getElementById("child").contentWindow.postMessage(message, "*")
      }
    },
    [cancelled, { ...cancelIdentity, type: "CAPTURE_CANCEL" }],
  )
  assert.equal((await result(cancelled.captureId)).code, "CANCELLED")
  assert.equal((await capture()).type, "CAPTURE_RESULT")
  record("cancellation stops pending capture and permits the next request")
  const changed = captureRequest()
  identity = { ...identity, questionId: "q2", epoch: 2 }
  await page.evaluate(
    (messages) => {
      for (const message of messages) {
        document.getElementById("child").contentWindow.postMessage(message, "*")
      }
    },
    [
      changed,
      {
        ...identity,
        type: "STATE_SNAPSHOT",
        sequence: (sequence += 1),
        snapshot: {},
      },
    ],
  )
  assert.equal((await result(changed.captureId)).code, "CANCELLED")
  const stale = { ...changed, captureId: nextId() }
  await send(stale)
  assert.equal((await capture()).type, "CAPTURE_RESULT")
  assert.equal(
    await page.evaluate(
      (id) =>
        window.captureQA.messages.filter((message) => message.captureId === id)
          .length,
      stale.captureId,
    ),
    0,
  )
  record(
    "context changes cancel in-flight pixels and reject stale frame identities",
  )
  assert.equal((await capture({ width: 318 })).code, "NOT_READY")
  record("requested dimensions must match the actual renderer viewport")
  await state({ empty: true })
  const timed = await capture()
  assert.equal(timed.code, "TIMEOUT")
  await state({})
  assert.equal((await capture()).type, "CAPTURE_RESULT")
  record("unready content has a five-second deadline and recovers cleanly")
  await page.goto(`${origin}/immutable`)
  identity = { ...identity, questionId: "immutable", epoch: 1 }
  sequence = 0
  const snapshot = {
    roomId: "poster",
    questionId: "immutable",
    epoch: 1,
    sequence: 1,
    role: "spectator",
    phase: "voting",
    locale: "en",
    reducedMotion: true,
    title: "Immutable package",
    question: "Existing package capture",
    questionType: "single",
    answers: [
      { id: "1", label: "Original appearance" },
      { id: "2", label: "Same sandbox" },
    ],
    leaders: [],
    personalResult: null,
    serverTime: 1000,
    deadline: 11000,
    remainingMs: 10000,
    paused: true,
    canAnswer: false,
    phaseElapsedMs: 0,
    labels: { submit: "Submit", waiting: "Wait", results: "Results" },
  }
  await state(snapshot, true)
  const immutable = await capture({ width: 960, height: 540 })
  assert.equal(immutable.type, "CAPTURE_RESULT", JSON.stringify(immutable))
  const oldColors = await pixels(immutable.dataUrl)
  assert(oldColors.oldTheme > 10000, JSON.stringify(oldColors))
  await writeFile(
    path.join(output, "immutable-package.png"),
    Buffer.from(immutable.dataUrl.slice(22), "base64"),
  )
  assert.equal(
    digest(await readFile(path.join(immutableRoot, "fixture.js"))),
    immutableSha256,
  )
  record(
    "pre-existing immutable package exports its actual themed pixels without recompilation",
  )
  const oldChild = page
    .frames()
    .find((frame) => frame.url() === `${origin}/immutable-frame`)
  await oldChild.waitForFunction(
    () => window.sdkQA.sample().question === "immutable",
  )
  assert.equal(
    (await oldChild.evaluate(() => window.sdkQA.sample())).phase,
    "voting",
  )
  const actions = await page.evaluate(() =>
    window.captureQA.messages.filter((message) =>
      /INTENT|AUDIO_CUE_REQUEST/u.test(message.type ?? ""),
    ),
  )
  assert.deepEqual(actions, [])
  record(
    "capture leaves the immutable SDK frame and gameplay actions unchanged",
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(violations, [])
  assert.deepEqual(externalRequests, [])
  record(
    "actual production document retains zero CSP violations, page errors and external requests",
  )
  await writeFile(
    path.join(output, "receipt.json"),
    JSON.stringify(
      {
        status: "PASS",
        engine,
        browserVersion: browser.version(),
        checks,
        colors,
        oldColors,
        errors,
        violations,
        externalRequests,
        bridgeSha256: digest(bridge.source),
        immutableSha256,
        immutableCssSha256: digest(immutableCss),
        immutableBytes: immutableJs.length,
      },
      null,
      2,
    ),
  )
} catch (error) {
  await writeFile(
    path.join(output, "failure.json"),
    JSON.stringify(
      { error: String(error), checks, errors, violations, externalRequests },
      null,
      2,
    ),
  )
  throw error
} finally {
  await browser.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}
