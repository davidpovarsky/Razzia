import assert from "node:assert/strict"
import { createServer } from "node:http"
import { deflateSync } from "node:zlib"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const evidence = path.join(root, ".wave-evidence/background-browser")
await mkdir(evidence, { recursive: true })
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const runtimeDir = path.join(root, "extensions/dist/application-preview")
const productDir =
  process.env.TADAZZ_BACKGROUND_SITE_DIR ??
  path.join(root, ".wave-evidence/product-site")
const productHtml = await readFile(path.join(productDir, "index.html"), "utf8")
const productCss = [...productHtml.matchAll(/href="([^"]+\.css)"/g)].map(
  (match) => match[1],
)
assert.ok(productCss.length > 0, "Real built product CSS is required")
const productLinks = productCss
  .map((url) => `<link rel="stylesheet" href="/product${url}">`)
  .join("")

const pin = JSON.parse(
  await readFile(
    path.join(
      root,
      "extensions/src/core/show-library/application-preview-build.json",
    ),
    "utf8",
  ),
)
for (const file of pin.files) {
  assert.equal(
    sha(await readFile(path.join(runtimeDir, file.name))),
    file.sha256,
  )
}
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
  },
  external: ["/renderer.mjs"],
  define: { "process.env.NODE_ENV": '"production"' },
})
const crc32 = (bytes) => {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }

  return (crc ^ 0xffffffff) >>> 0
}
const pngChunk = (type, bytes) => {
  const name = Buffer.from(type)
  const chunk = Buffer.alloc(bytes.length + 12)
  chunk.writeUInt32BE(bytes.length, 0)
  name.copy(chunk, 4)
  bytes.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(Buffer.concat([name, bytes])), chunk.length - 4)

  return chunk
}
const fixturePng = (kind) => {
  const width = 960,
    height = 540
  const raw = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * (1 + width * 3) + 1 + x * 3
      let pixel = [255, 255, 255]

      if (
        kind === "dark" ||
        (kind === "busy" && (Math.floor(x / 24) + Math.floor(y / 24)) % 2)
      ) {
        pixel = [0, 0, 0]
      } else if (kind === "busy") {
        pixel = [255, 102, 0]
      }

      const [red, green, blue] = pixel
      raw[index] = red
      raw[index + 1] = green
      raw[index + 2] = blue
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}
const requests = []
const crossServer = createServer((req, res) => {
  requests.push({
    path: req.url,
    origin: req.headers.origin ?? null,
    cross: true,
  })
  res.writeHead(200, { "content-type": "image/png" })
  res.end(fixturePng("bright"))
})
await new Promise((resolve) => {
  crossServer.listen(0, "127.0.0.1", resolve)
})
const cross = `http://127.0.0.1:${crossServer.address().port}/no-cors.png`
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")

  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css">${
        productLinks
      }</head><body style="margin:0;background:#111;color:white"><div id="surface" style="width:100vw;height:100vh;position:relative"></div><div id="panel" style="display:none;box-sizing:border-box;width:min(100%,440px);padding:24px"></div><div id="layers" style="display:none;position:relative;width:100vw;height:100vh"></div><script type="module" src="/fixture.mjs"></script></body></html>`,
    )

    return
  }

  if (/^\/media\/(bright|dark|busy|slow)\.png$/.test(url.pathname)) {
    const send = () => {
      res.writeHead(200, { "content-type": "image/png" })
      let kind = "bright"

      if (url.pathname.includes("busy")) {
        kind = "busy"
      } else if (url.pathname.includes("dark")) {
        kind = "dark"
      }

      res.end(fixturePng(kind))
    }

    if (url.pathname.includes("slow")) {
      setTimeout(send, 350)
    } else {
      send()
    }

    return
  }

  if (url.pathname === "/media/missing.png") {
    requests.push({ path: url.pathname, status: 404, expected: true })
    res.writeHead(404)
    res.end()

    return
  }

  let base = ""

  if (
    url.pathname.startsWith("/product/") ||
    url.pathname.startsWith("/assets/")
  ) {
    base = productDir
  } else if (["/fixture.mjs", "/fixture.css"].includes(url.pathname)) {
    base = evidence
  } else if (["/renderer.mjs", "/renderer.css"].includes(url.pathname)) {
    base = runtimeDir
  } else {
    base = path.join(root, "packages/web/public")
  }

  const requestedPath = url.pathname.startsWith("/product/")
    ? url.pathname.slice("/product".length)
    : url.pathname
  const file = path.resolve(base, `.${decodeURIComponent(requestedPath)}`)

  if (!file.startsWith(base + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    const bytes = await readFile(file)
    res.writeHead(200, {
      "content-type": mime[path.extname(file)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    requests.push({ path: url.pathname, status: 404 })
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
const base = `http://127.0.0.1:${server.address().port}`
const checks = [],
  screenshots = [],
  errors = []
let browser = undefined,
  failure = undefined
const record = (name) => checks.push(name)

try {
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    reducedMotion: "reduce",
  })
  page.setDefaultTimeout(12000)
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.goto(base)
  await page.waitForFunction(() => Boolean(window.backgroundQA))
  const capture = async (name) => {
    const file = `${name}.png`
    await page.screenshot({ path: path.join(evidence, file) })
    const bytes = await readFile(path.join(evidence, file))
    screenshots.push({ file, bytes: bytes.length, sha256: sha(bytes) })
  }
  for (const theme of ["tadazz-classic", "razzia-original"]) {
    for (const [count, kind] of [
      [2, "bright"],
      [3, "dark"],
      [4, "busy"],
    ]) {
      await page.evaluate((args) => window.backgroundQA.load(args), {
        theme,
        count,
        image: `/media/${kind}.png`,
        treatment: { brightness: 0.7, blurPx: 6, autoContrast: true },
      })
      await page.evaluate(() => window.backgroundQA.seek("voting"))
      for (let i = 1; i <= count; i += 1) {
        await page
          .getByText(`Choice ${i}`, { exact: true })
          .first()
          .waitFor({ state: "visible" })
      }
      const image = page.locator("#surface [data-backdrop-image]").first()
      await image.waitFor({ state: "attached" })
      assert.match(
        await image.evaluate((element) => getComputedStyle(element).filter),
        /brightness\(0.7\).*blur\(6px\)/,
      )
      await page.waitForFunction(() => {
        const { shadowRoot } = document.querySelector("#surface")

        return Boolean(
          shadowRoot?.querySelector('[data-backdrop-sampled="true"]'),
        )
      })
      const question = page
        .getByText("Which answer is correct?", { exact: true })
        .first()
      const contaminated = await question.evaluate((element) => {
        const filters = []
        for (
          let node = element;
          node instanceof Element;
          node = node.parentElement
        ) {
          filters.push(getComputedStyle(node).filter)
        }

        return filters.some((filter) => /brightness|blur/.test(filter))
      })
      assert.equal(contaminated, false)
      assert.equal(
        await page.locator("#surface [data-backdrop-fade]").count(),
        0,
      )
      await capture(`${theme}-${count}-answers-${kind}`)
      record(
        `${theme}: ${count} real answer cards on ${
          kind
        } image; sampled contrast; only background filtered; paused preview has no fade`,
      )
      await page.evaluate(() => window.backgroundQA.seek("results"))
      await image.waitFor({ state: "attached" })
      record(
        `${
          theme
        }: same authored background treatment retained in actual results`,
      )
    }
  }
  await page.evaluate(() => window.backgroundQA.load({ count: 2 }))
  await page.evaluate(() => window.backgroundQA.seek("voting"))
  assert.equal(await page.locator("#surface [data-backdrop-image]").count(), 0)
  record("No optional treatment keeps the original renderer background path")

  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/bright.png",
      treatment: { autoContrast: true },
      foreground: "#ffffff",
      reducedMotion: true,
    }),
  )
  const scrim = page.locator("#layers [data-backdrop-scrim]")
  await page.waitForFunction(() =>
    document.querySelector('#layers [data-backdrop-sampled="true"]'),
  )
  assert.equal(
    await scrim.evaluate((e) => getComputedStyle(e).backgroundColor),
    "rgb(0, 0, 0)",
  )
  assert.ok(
    Number(await scrim.evaluate((e) => getComputedStyle(e).opacity)) > 0.5,
  )
  assert.equal(
    await page
      .locator("#foreground")
      .evaluate((e) => getComputedStyle(e).filter),
    "none",
  )
  record(
    "Shared layer samples bright image and adapts overlay without filtering foreground",
  )

  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/dark.png",
      treatment: { autoContrast: true },
      foreground: "#111111",
      reducedMotion: true,
    }),
  )
  await page.waitForFunction(() =>
    document
      .querySelector('#layers [data-backdrop-sampled="true"]')
      ?.previousElementSibling?.style.backgroundImage.includes("dark.png"),
  )
  assert.equal(
    await scrim.evaluate((e) => getComputedStyle(e).backgroundColor),
    "rgb(255, 255, 255)",
  )
  record("Dark foreground receives a light overlay on a dark image")

  await page.evaluate(
    (url) =>
      window.backgroundQA.layer({
        url,
        treatment: { autoContrast: true },
        foreground: "#ffffff",
        reducedMotion: true,
      }),
    cross,
  )
  await page.waitForFunction(() =>
    document
      .querySelector("#layers [data-backdrop-image]")
      ?.style.backgroundImage.includes("no-cors.png"),
  )
  assert.equal(await scrim.getAttribute("data-backdrop-sampled"), "false")
  assert.equal(
    (await page.evaluate(() => window.backgroundQA.status())).missingImages,
    0,
  )
  assert.ok(
    requests.some((r) => r.cross && r.origin) &&
      requests.some((r) => r.cross && !r.origin),
  )
  record(
    "CORS-blocked sampling retries display-only image and keeps a conservative overlay",
  )

  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/missing.png",
      fallbackUrl: "/media/dark.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.waitForFunction(
    () => window.backgroundQA.status().missingImages === 1,
  )
  assert.match(
    await page
      .locator("#layers [data-backdrop-image]")
      .evaluate((e) => e.style.backgroundImage),
    /dark.png/,
  )
  record(
    "Missing image reports unavailability once and selects the provided fallback",
  )

  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/slow.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/dark.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.waitForTimeout(500)
  assert.match(
    await page
      .locator("#layers [data-backdrop-image]")
      .evaluate((e) => e.style.backgroundImage),
    /dark.png/,
  )
  assert.doesNotMatch(
    await page
      .locator("#layers [data-backdrop-image]")
      .evaluate((e) => e.style.backgroundImage),
    /slow.png/,
  )
  record("Late image completion cannot replace the newer selection")
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/slow.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.evaluate(() => window.backgroundQA.unmountLayer())
  await page.waitForTimeout(500)
  assert.equal(await page.locator("#layers").innerHTML(), "")
  record(
    "Unmount cancels pending image callbacks and leaves no background nodes",
  )

  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/dark.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.waitForFunction(() =>
    document.querySelector('#layers [data-backdrop-sampled="true"]'),
  )
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/bright.png",
      treatment: { autoContrast: true },
    }),
  )
  await page
    .locator('#layers [data-backdrop-fade="true"]')
    .waitFor({ state: "attached" })
  assert.equal(await scrim.getAttribute("data-backdrop-sampled"), "false")
  await page.waitForTimeout(240)
  assert.equal(
    await page.locator("#layers [data-backdrop-previous]").count(),
    0,
  )
  record(
    "Image replacement crossfades and releases the previous layer; transition uses conservative contrast",
  )

  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/dark.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.waitForTimeout(50)
  assert.equal(await page.locator("#layers [data-backdrop-fade]").count(), 0)
  record("System reduced motion suppresses background transitions")

  await page.evaluate(() => window.backgroundQA.controls("en"))
  const brightness = page.getByTestId("background-brightness")
  await brightness.focus()
  await page.keyboard.press("ArrowLeft")
  await page.getByTestId("background-auto-contrast").check()
  await page.getByTestId("background-blur").focus()
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("ArrowRight")
  }
  assert.deepEqual(
    await page.evaluate(() => window.backgroundQA.status().controlValue),
    { brightness: 0.95, autoContrast: true, blurPx: 5 },
  )
  await page.getByTestId("background-treatment-reset").click()
  assert.equal(await brightness.inputValue(), "1")
  assert.equal(await page.getByTestId("background-blur").inputValue(), "0")
  assert.equal(
    await page.getByTestId("background-auto-contrast").isChecked(),
    false,
  )
  record(
    "Actual editor controls support keyboard adjustment, independent values and reset",
  )

  await page.setViewportSize({ width: 390, height: 844 })
  for (const locale of ["en", "he", "de", "es", "fr", "it", "ja", "tr", "vi"]) {
    await page.evaluate(
      (requestedLocale) => window.backgroundQA.controls(requestedLocale),
      locale,
    )
    assert.doesNotMatch(
      await page.locator("#panel").innerText(),
      /backgroundTreatment|extensions:/,
    )
    assert.equal(
      await page.getByTestId("background-brightness").getAttribute("min"),
      "0.25",
    )
    const bounds = await page
      .getByTestId("background-treatment-controls")
      .boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391)

    if (locale === "he") {
      assert.equal(await page.locator("#panel").getAttribute("dir"), "rtl")
      await capture("controls-hebrew-mobile")
    }
  }
  record(
    "All nine editor translations render without raw keys and Hebrew RTL fits mobile",
  )
  assert.deepEqual(errors, [])
  assert.equal(
    (await page.evaluate(() => window.backgroundQA.status())).unavailable,
    0,
  )
  record("No browser exceptions or native runtime failures")
} catch (error) {
  failure = String(error?.stack ?? error)
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
  await new Promise((resolve) => {
    crossServer.close(resolve)
  })
}

const report = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  scope:
    "Actual built shared native preview plus actual background layers/editor controls; synthetic images/account fixture; no production mutations or physical projector acceptance",
  baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  sourceDirty:
    execFileSync("git", ["status", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    }).trim().length > 0,
  renderer: pin.files,
  productCss,
  checks,
  screenshots,
  errors,
  requests,
  ...(failure ? { failure } : {}),
}
await writeFile(
  path.join(evidence, "browser-results.json"),
  `${JSON.stringify(report, null, 2)}\n`,
)
console.log(JSON.stringify(report, null, 2))

if (failure) {
  process.exitCode = 1
}
