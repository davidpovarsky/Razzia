import assert from "node:assert/strict"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import * as esbuild from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const engine = process.env.QA_BROWSER ?? "chromium"
assert(engine === "chromium" || engine === "webkit")
const out = path.join(root, ".parity-evidence/poster-raster-final", engine)
await mkdir(out, { recursive: true })
const require = createRequire(import.meta.url)
const buildCapture = require("../../deployment/package-runtime/build-capture.cjs")
const capture = await buildCapture(esbuild, root)
await esbuild.build({
  absWorkingDir: root,
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(out, "fixture.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "safari17"],
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
})
await esbuild.build({
  absWorkingDir: root,
  stdin: {
    contents:
      'export { sandboxDocument } from "./extensions/src/server/packages/runtime-access.ts"',
    resolveDir: root,
    loader: "ts",
  },
  outfile: path.join(out, "sandbox-document.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  logLevel: "silent",
})
const { sandboxDocument } = require(path.join(out, "sandbox-document.cjs"))
const bundle = await readFile(path.join(out, "fixture.js"))
const videoBytes = await readFile(
  path.join(root, "extensions/fixtures/packages/generated-video.mp4"),
)
const errors = [],
  csp = []
let parentOrigin = ""
const legacyTheme = [
  "let current=null,sequence=0;",
  "function send(type,extra={}){if(!current)return;parent.postMessage({v:1,channel:current.channel,roomId:current.roomId,questionId:current.questionId,role:current.role,epoch:current.epoch,sequence:++sequence,type,...extra},'*')}",
  "addEventListener('message',event=>{const m=event.data;if(event.source!==parent||!m||!['BOOTSTRAP','STATE_SNAPSHOT'].includes(m.type))return;current=m;document.getElementById('root').innerHTML='<div class=card>Actual external card</div>';if(m.type==='BOOTSTRAP'){send('RUNTIME_CAPABILITIES',{snapshotMetadataVersion:3});send('READY',{runtimeApi:1})}send('MEDIA_LAYOUT',{mediaKey:'clip',rect:{x:.55,y:.35,width:.3,height:.4}})});",
  "setInterval(()=>send('RENDER_HEALTH'),1000);",
].join("")
const css =
  "html,body{margin:0;width:100%;height:100%;background:#102030;color:white}#root{width:100%;height:100%}.card{position:absolute;left:20px;top:20px;width:160px;height:80px;background:#f04030;font:20px sans-serif}"
const child = createServer((request, response) => {
  if (request.url !== "/render") {
    response.writeHead(404).end()

    return
  }

  const document = sandboxDocument(
    legacyTheme,
    css,
    parentOrigin,
    undefined,
    capture.source,
  )
  response
    .writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": document.csp,
      "Cache-Control": "no-store",
    })
    .end(document.html)
})
const parent = createServer((request, response) => {
  if (request.url?.startsWith("/fixture.js")) {
    response
      .writeHead(200, { "Content-Type": "application/javascript" })
      .end(bundle)

    return
  }

  if (request.url === "/media/intro.mp4") {
    const match = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? "")
    const start = match ? Number(match[1]) : 0
    const end = match?.[2]
      ? Math.min(Number(match[2]), videoBytes.length - 1)
      : videoBytes.length - 1
    response
      .writeHead(match ? 206 : 200, {
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        ...(match
          ? { "Content-Range": `bytes ${start}-${end}/${videoBytes.length}` }
          : {}),
      })
      .end(videoBytes.subarray(start, end + 1))

    return
  }

  response
    .writeHead(200, { "Content-Type": "text/html" })
    .end(
      '<!doctype html><html><head><style>html,body{margin:0}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>',
    )
})
const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
await listen(parent)
await listen(child)
parentOrigin = `http://127.0.0.1:${parent.address().port}`
const childOrigin = `http://127.0.0.1:${child.address().port}`
const browser = await { chromium, webkit }[engine].launch(
  engine === "chromium"
    ? {
        executablePath:
          process.env.QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
        headless: true,
        args: ["--no-sandbox"],
      }
    : { headless: true },
)

let page = null

try {
  page = await browser.newPage()
  page.on("pageerror", (error) => errors.push(error.message))
  await page.exposeFunction("posterCsp", (value) => csp.push(value))
  await page.addInitScript(() => {
    window.foreignReads = 0
    Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", {
      configurable: true,
      get() {
        window.foreignReads += 1
        throw new Error("Unexpected foreign document read")
      },
    })
    addEventListener("securitypolicyviolation", (event) => {
      window.posterCsp({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
      })
    })
  })
  await page.goto(
    `${parentOrigin}/?runtime=${encodeURIComponent(new URL("/render", childOrigin).href)}`,
  )
  await page.waitForFunction(() => document.body.dataset.ready === "yes")
  await page.waitForFunction(
    () => document.getElementById("native-video")?.readyState >= 2,
  )
  await page.evaluate(async () => {
    const video = document.getElementById("native-video")
    video.currentTime = Math.min(0.25, video.duration / 2)
    await new Promise((resolve) => {
      video.addEventListener("seeked", resolve, { once: true })
    })
    video.pause()
  })
  const result = await page.evaluate(() => window.posterQA.pixels())
  await writeFile(
    path.join(out, "composed.webp"),
    Buffer.from(result.dataUrl.split(",")[1], "base64"),
  )
  delete result.dataUrl
  const near = (actual, expected, tolerance = 18) =>
    expected.every(
      (value, index) => Math.abs(actual[index] - value) <= tolerance,
    )
  assert(
    near(result.background, [16, 32, 48, 255]),
    "actual html/body background retained",
  )
  assert(
    near(result.externalCard, [240, 64, 48, 255]),
    "actual external card pixels retained",
  )
  assert(
    near(result.nativeStamp, [0, 187, 119, 255]),
    "native overlay retained",
  )
  assert(
    result.videoReferenceDistance > 80,
    "native video sample differs from the theme background",
  )
  assert(
    near(result.nativeVideo, result.videoReference, 30),
    "native video frame retained",
  )
  assert(result.framePreserved, "original opaque frame remains mounted")
  assert.equal(result.temporaryMarkers, 0)
  assert.equal(result.gameplayActions, 0)
  assert.equal(result.fallbacks, 0)
  assert.equal(
    await page.evaluate(() => window.posterQA.cancelled()),
    "AbortError",
  )
  assert.equal(
    await page.evaluate(() => window.posterQA.interrupted()),
    "AbortError",
  )
  assert.equal(
    await page.locator("[data-tadazz-poster-replacement]").count(),
    0,
  )
  assert.equal(await page.evaluate(() => window.foreignReads), 0)
  assert.equal(
    await page.locator("iframe").getAttribute("sandbox"),
    "allow-scripts",
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(csp, [])
  const receipt = {
    engine,
    checks: 16,
    result,
    errors,
    csp,
    immutableLegacyThemeUnchanged: !legacyTheme.includes("CAPTURE_"),
    sandbox: "allow-scripts",
    bridgeBytes: capture.source.length,
  }
  await writeFile(
    path.join(out, "browser-receipt.json"),
    JSON.stringify(receipt, null, 2),
  )
  process.stdout.write(`${JSON.stringify(receipt)}\n`)
} catch (error) {
  await writeFile(
    path.join(out, "failure.json"),
    JSON.stringify(
      {
        message: error instanceof Error ? error.message : String(error),
        errors,
        csp,
        body: await page
          ?.locator("body")
          .innerText()
          .catch(() => ""),
        fallback: await page
          ?.locator("[data-runtime-error]")
          .getAttribute("data-runtime-error", { timeout: 500 })
          .catch(() => null),
      },
      null,
      2,
    ),
  )
  throw error
} finally {
  await browser.close()
  parent.closeAllConnections()
  child.closeAllConnections()
  await Promise.all([
    new Promise((resolve) => {
      parent.close(resolve)
    }),
    new Promise((resolve) => {
      child.close(resolve)
    }),
  ])
}
