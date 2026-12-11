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
const evidence = path.join(root, ".wave-evidence/background-fill-browser")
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
const _cross = `http://127.0.0.1:${crossServer.address().port}/no-cors.png`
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
    requests.push({ path: url.pathname, status: 200 })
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
  const solid = { kind: "solid", color: "#123456" }
  const gradient = {
    kind: "linear-gradient",
    from: "#123456",
    to: "#815a93",
    angle: 135,
  }
  const themes = [
    ["tadazz-classic", "1.0.0"],
    ["family-mixup", "1.1.0"],
    ["magic-storybook", "1.1.0"],
    ["mystery-noir", "1.1.0"],
    ["neon-arcade", "1.1.0"],
    ["retro-tv", "1.1.0"],
    ["royal-quiz", "1.1.0"],
    ["sports-arena", "1.1.0"],
    ["razzia-original", "1.0.0"],
  ]
  for (const [theme, version] of themes) {
    for (const fill of [solid, gradient]) {
      const imageRequests = requests.filter((r) =>
        /^\/media\/(bright|dark|busy|slow)\.png/.test(r.path),
      ).length
      await page.evaluate((args) => window.backgroundQA.load(args), {
        theme,
        version,
        fill,
        count: 3,
        treatment: { brightness: 0.7, blurPx: 3, autoContrast: true },
      })
      for (const phase of ["voting", "results"]) {
        await page.evaluate(
          (requestedPhase) => window.backgroundQA.seek(requestedPhase),
          phase,
        )
        const layer = page.locator("#surface [data-backdrop-fill]").first()
        await layer.waitFor({ state: "attached" })
        assert.equal(await layer.getAttribute("data-backdrop-fill"), fill.kind)
        assert.match(
          await layer.evaluate((e) => getComputedStyle(e).backgroundImage),
          /linear-gradient/,
        )
        assert.match(
          await layer.evaluate((e) => getComputedStyle(e).backgroundImage),
          /18, 52, 86/,
        )
        assert.match(
          await layer.evaluate((e) => getComputedStyle(e).filter),
          /brightness\(0.7\).*blur\(3px\)/,
        )
        assert.equal(
          await page.locator("#surface [data-backdrop-fade]").count(),
          0,
        )
        const question = page
          .getByText("Which answer is correct?", { exact: true })
          .first()

        if (await question.count()) {
          assert.equal(
            await question.evaluate((e) => {
              for (let n = e; n instanceof Element; n = n.parentElement) {
                if (/brightness|blur/.test(getComputedStyle(n).filter)) {
                  return true
                }
              }

              return false
            }),
            false,
          )
        }

        if (phase === "voting") {
          for (let i = 1; i <= 3; i += 1) {
            await page
              .getByText(`Choice ${i}`, { exact: true })
              .first()
              .waitFor({ state: "visible" })
          }
        }

        record(
          `${theme}@${version}: ${fill.kind} in actual ${
            phase
          }; treatment stays on backdrop`,
        )
      }
      assert.equal(
        requests.filter((r) =>
          /^\/media\/(bright|dark|busy|slow)\.png/.test(r.path),
        ).length,
        imageRequests,
      )

      if (
        fill.kind === "linear-gradient" &&
        ["tadazz-classic", "family-mixup", "neon-arcade"].includes(theme)
      ) {
        await capture(`${theme}-gradient-results`)
      }
    }
  }
  for (const role of ["player", "spectator"]) {
    for (const [theme, version] of [themes[0], themes[8]]) {
      await page.evaluate((args) => window.backgroundQA.load(args), {
        theme,
        version,
        fill: gradient,
        role,
        sourceMode: "global",
      })
      await page.evaluate(() => window.backgroundQA.seek("voting"))
      await page
        .locator('#surface [data-backdrop-fill="linear-gradient"]')
        .first()
        .waitFor({ state: "attached" })
      record(`${theme}: inherited show gradient reaches ${role} native stage`)
    }
  }
  await page.evaluate(() => window.backgroundQA.load({ count: 2 }))
  await page.evaluate(() => window.backgroundQA.seek("voting"))
  assert.equal(await page.locator("#surface [data-backdrop-fill]").count(), 0)
  record(
    "Existing image-only authorship has no fill and retains native image path",
  )

  await page.evaluate(
    (fill) =>
      window.backgroundQA.layer({
        fill,
        treatment: { autoContrast: true },
        reducedMotion: true,
      }),
    solid,
  )
  const layer = page.locator("#layers [data-backdrop-image]")
  const scrim = page.locator("#layers [data-backdrop-scrim]")
  await page.waitForFunction(() =>
    document.querySelector('#layers [data-backdrop-sampled="true"]'),
  )
  assert.equal(await layer.getAttribute("data-backdrop-fill"), "solid")
  assert.equal(
    await page
      .locator("#foreground")
      .evaluate((e) => getComputedStyle(e).filter),
    "none",
  )
  record("Solid fill supplies exact contrast samples without fetching media")
  await page.evaluate(
    (fill) =>
      window.backgroundQA.layer({
        fill,
        treatment: { autoContrast: true },
        reducedMotion: true,
      }),
    gradient,
  )
  assert.equal(await scrim.getAttribute("data-backdrop-sampled"), "false")
  record(
    "Gradient uses conservative contrast without falsely claiming endpoint sampling",
  )

  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/slow.png",
      treatment: { autoContrast: true },
    }),
  )
  await page.evaluate(
    (fill) =>
      window.backgroundQA.layer({ fill, treatment: { autoContrast: true } }),
    solid,
  )
  await page.waitForTimeout(500)
  assert.equal(await layer.getAttribute("data-backdrop-fill"), "solid")
  assert.doesNotMatch(
    await layer.evaluate((e) => e.style.backgroundImage),
    /slow\.png/,
  )
  record("Delayed image cannot overwrite a newer color selection")
  await page.evaluate(() =>
    window.backgroundQA.layer({ url: "/media/slow.png" }),
  )
  await page.evaluate(() => window.backgroundQA.unmountLayer())
  await page.waitForTimeout(500)
  assert.equal(await page.locator("#layers").innerHTML(), "")
  record("Unmount cancels pending image callbacks after fill/image changes")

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
  await page.evaluate(
    (fill) =>
      window.backgroundQA.layer({ fill, treatment: { autoContrast: true } }),
    gradient,
  )
  await page
    .locator('#layers [data-backdrop-fade="true"]')
    .waitFor({ state: "attached" })
  assert.match(
    await page
      .locator("#layers [data-backdrop-previous]")
      .evaluate((e) => e.style.backgroundImage),
    /dark\.png/,
  )
  await page.waitForTimeout(240)
  assert.equal(
    await page.locator("#layers [data-backdrop-previous]").count(),
    0,
  )
  record("Image-to-gradient crossfade owns and releases the prior image")
  await page.evaluate(() =>
    window.backgroundQA.layer({
      url: "/media/bright.png",
      treatment: { autoContrast: true },
    }),
  )
  await page
    .locator('#layers [data-backdrop-fade="true"]')
    .waitFor({ state: "attached" })
  assert.match(
    await page
      .locator("#layers [data-backdrop-previous]")
      .evaluate((e) => e.style.backgroundImage),
    /linear-gradient/,
  )
  await page.waitForTimeout(240)
  assert.equal(await layer.getAttribute("data-backdrop-fill"), null)
  assert.equal(
    await page.locator("#layers [data-backdrop-previous]").count(),
    0,
  )
  record("Gradient-to-image crossfade owns and releases the prior gradient")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate((fill) => window.backgroundQA.layer({ fill }), solid)
  assert.equal(await page.locator("#layers [data-backdrop-fade]").count(), 0)
  record("Reduced motion disables fill transitions")

  for (const fill of [solid, gradient]) {
    await page.evaluate(
      (selectedFill) =>
        window.backgroundQA.prepared({
          fill: selectedFill,
          treatment: { brightness: 0.7, blurPx: 3 },
          overlayOpacity: 0.1,
        }),
      fill,
    )
    assert.equal(
      await page
        .locator("#layers [data-backdrop-fill]")
        .getAttribute("data-backdrop-fill"),
      fill.kind,
    )
    await page
      .getByText("Question 2", { exact: true })
      .waitFor({ state: "visible" })
    assert.equal(
      await page
        .locator(".tdz-question-transition-title")
        .evaluate((e) => getComputedStyle(e).filter),
      "none",
    )
    record(
      `Prepared question screen preserves ${
        fill.kind
      } with legible unfiltered title`,
    )
  }
  await capture("prepared-gradient")

  await page.evaluate(() => window.backgroundQA.controls("en"))
  await page.getByTestId("background-fill-kind").selectOption("solid")
  await page.getByTestId("background-fill-first").fill("#123456")
  assert.deepEqual(
    await page.evaluate(() => window.backgroundQA.status().controlValue),
    solid,
  )
  await page.getByTestId("background-fill-kind").selectOption("linear-gradient")
  await page.getByTestId("background-fill-second").fill("#815a93")
  await page.getByTestId("background-fill-angle").focus()
  await page.keyboard.press("End")
  await page.keyboard.press("ArrowLeft")
  assert.deepEqual(
    await page.evaluate(() => window.backgroundQA.status().controlValue),
    { ...gradient, angle: 359 },
  )
  const swatch = await page.getByTestId("background-fill-swatch").boundingBox()
  assert.ok(
    swatch && swatch.height >= 40 && swatch.width > 100,
    "Actual product CSS must size color swatch",
  )
  await page.getByTestId("background-fill-reset").click()
  assert.equal(
    await page.getByTestId("background-fill-kind").inputValue(),
    "none",
  )
  assert.equal(
    await page.evaluate(() => window.backgroundQA.status().controlValue),
    undefined,
  )
  record(
    "Actual editor chooses color and gradient, adjusts angle by keyboard and resets",
  )
  await page.setViewportSize({ width: 390, height: 844 })
  for (const locale of ["en", "he", "de", "es", "fr", "it", "ja", "tr", "vi"]) {
    await page.evaluate(
      ({ locale: requestedLocale, fill }) =>
        window.backgroundQA.controls(requestedLocale, fill),
      { locale, fill: gradient },
    )
    assert.doesNotMatch(
      await page.locator("#panel").innerText(),
      /backgroundFill|extensions:/,
    )
    const bounds = await page
      .getByTestId("background-fill-controls")
      .boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391)
    assert.ok(
      (await page.getByTestId("background-fill-swatch").boundingBox())
        ?.height >= 40,
    )

    if (locale === "he") {
      assert.equal(await page.locator("#panel").getAttribute("dir"), "rtl")
      await capture("controls-hebrew-mobile")
    }
  }
  record(
    "Nine translated control sets render at mobile width, including Hebrew RTL",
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
    "Actual built shared native preview, typed fills, prepared screen, layers and editor controls; synthetic account fixture; no production mutations or physical display acceptance",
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
