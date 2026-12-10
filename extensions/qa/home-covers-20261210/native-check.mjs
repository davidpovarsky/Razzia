import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"

const args = Object.fromEntries(
  process.argv.slice(2).map((x) => {
    const index = x.indexOf("=")
    return [x.slice(0, index), x.slice(index + 1)]
  }),
)
const sourceRoot = path.resolve(args.source)
const output = path.resolve(args.output)
const bindingPath = path.resolve(args.binding)
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const binding = JSON.parse(await readFile(bindingPath, "utf8"))
assert.equal(binding.scope, "actual-native-occasion-cards-component")
assert.equal(
  execFileSync("git", ["-C", sourceRoot, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  binding.head,
)
assert.equal(
  execFileSync("git", ["-C", sourceRoot, "status", "--porcelain"], {
    encoding: "utf8",
  }).trim(),
  "",
)
for (const pin of binding.pins) {
  const bytes = await readFile(pin.path)
  assert.equal(bytes.length, pin.bytes, "bound size " + pin.path)
  assert.equal(hash(bytes), pin.sha256, "bound hash " + pin.path)
}
await mkdir(output, { recursive: false })
const report = {
  scope: binding.scope,
  source: binding.head,
  product: binding.product,
  startedAt: new Date().toISOString(),
  cases: [],
  errors: [],
  builds: [],
  backendAcceptance: false,
  physicalDevice: false,
}
const save = async (name, data) =>
  writeFile(path.join(output, name), JSON.stringify(data, null, 2) + "\n")
const require = createRequire(binding.dependencyRequireFrom)
const { build } = require("esbuild")
const { chromium, webkit } = require("playwright")
const fixture = path.join(
  sourceRoot,
  "extensions/qa/home-covers-20261210/fixture.tsx",
)
const helper = path.join(
  sourceRoot,
  "extensions/src/site/web/marketing/game-preview-covers.ts",
)
const i18nSource = path.join(sourceRoot, "packages/web/src/i18n.ts")
const moduleGlob = 'import.meta.glob("./locales/*/*.json", { eager: true })'
const languageRoot = path.join(sourceRoot, "packages/web/src/locales")
const localeFiles = []
const localeDirectories = (await readdir(languageRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
for (const locale of localeDirectories) {
  for (const name of (await readdir(path.join(languageRoot, locale))).sort()) {
    if (name.endsWith(".json"))
      localeFiles.push(path.join(languageRoot, locale, name))
  }
}
const localeModules = {}
for (const filename of localeFiles) {
  const key =
    "./" +
    path.relative(path.dirname(i18nSource), filename).split(path.sep).join("/")
  localeModules[key] = { default: JSON.parse(await readFile(filename, "utf8")) }
}
const originalI18n = await readFile(i18nSource, "utf8")
assert.equal(
  originalI18n.split(moduleGlob).length,
  2,
  "exact one native Vite eager-glob expansion",
)
const expandedI18n = originalI18n.replace(
  moduleGlob,
  JSON.stringify(localeModules),
)
report.i18nExpansion = {
  sourceSha256: hash(Buffer.from(originalI18n)),
  expandedModuleSha256: hash(Buffer.from(expandedI18n)),
  glob: moduleGlob,
  localeFiles: localeFiles.length,
  replacementCount: 1,
}
const expectedHeading = {
  en: "Find the perfect game for your occasion",
  he: JSON.parse(
    await readFile(
      path.join(sourceRoot, "extensions/src/site/locales/he.json"),
      "utf8",
    ),
  )["Find the perfect game for your occasion"],
}
assert.equal(
  typeof expectedHeading.he,
  "string",
  "native Hebrew resource exists",
)
const baseline = Buffer.from(
  execFileSync("git", [
    "-C",
    sourceRoot,
    "show",
    binding.before +
      ":extensions/src/site/web/marketing/game-preview-covers.ts",
  ]),
)
assert.equal(hash(baseline), binding.baselineHelperSha256)
const assetsRoot = path.resolve(binding.hostAssetsRoot)
const publicRoot = path.join(sourceRoot, "packages/web/public")
const requests = []
let server, browser
let running = true
const timeout = setTimeout(() => {
  report.errors.push({
    phase: "hard-work-deadline",
    message: "50 seconds elapsed; no automatic retry",
  })
  process.exitCode = 1
  running = false
  void browser?.close()
  server?.close()
}, 50000)
try {
  const bundles = {}
  for (const mode of ["before", "after"]) {
    const outfile = path.join(output, mode + ".mjs")
    const result = await build({
      absWorkingDir: sourceRoot,
      nodePaths: [binding.dependencyNodePath],
      entryPoints: [fixture],
      outfile,
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      minify: false,
      metafile: true,
      alias: {
        "@razzia/extensions": path.join(sourceRoot, "extensions/src"),
        "@razzia/common": path.join(sourceRoot, "packages/common/src"),
        "@razzia/web": path.join(sourceRoot, "packages/web/src"),
        "@razzia/socket": path.join(sourceRoot, "packages/socket/src"),
      },
      plugins: [
        {
          name: "native-source-inline-css-and-vite-eager-glob",
          setup(builder) {
            builder.onLoad({ filter: /game-preview-covers\.ts$/ }, async (a) =>
              a.path === helper && mode === "before"
                ? {
                    contents: baseline.toString("utf8"),
                    loader: "ts",
                    resolveDir: path.dirname(helper),
                  }
                : undefined,
            )
            builder.onLoad({ filter: /i18n\.ts$/ }, async (a) =>
              a.path === i18nSource
                ? {
                    contents: expandedI18n,
                    loader: "ts",
                    resolveDir: path.dirname(i18nSource),
                  }
                : undefined,
            )
            builder.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
              path: path.resolve(a.resolveDir, a.path.slice(0, -7)),
              namespace: "inline-css",
            }))
            builder.onLoad(
              { filter: /.*/, namespace: "inline-css" },
              async (a) => ({
                contents: await readFile(a.path, "utf8"),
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
        ".woff": "dataurl",
        ".ttf": "dataurl",
      },
      define: { "process.env.NODE_ENV": '"production"' },
    })
    const inputs = []
    for (const key of Object.keys(result.metafile.inputs)) {
      const filename = key.startsWith("inline-css:")
        ? key.slice(11)
        : path.resolve(sourceRoot, key)
      const bytes =
        filename === helper && mode === "before"
          ? baseline
          : await readFile(filename)
      inputs.push({
        path: filename,
        bytes: bytes.length,
        sha256: hash(bytes),
        baselineOverride: filename === helper && mode === "before",
      })
    }
    for (const filename of localeFiles) {
      const bytes = await readFile(filename)
      inputs.push({
        path: filename,
        bytes: bytes.length,
        sha256: hash(bytes),
        nativeEagerGlob: true,
      })
    }
    await save(mode + "-build-inputs.json", inputs)
    await save(mode + "-metafile.json", result.metafile)
    const bytes = await readFile(outfile)
    let css
    try {
      css = await readFile(path.join(output, mode + ".css"))
    } catch {}
    bundles[mode] = { bytes, css }
    report.builds.push({
      mode,
      sha256: hash(bytes),
      bytes: bytes.length,
      inputs: inputs.length,
    })
  }
  const types = {
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
  }
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      let bytes, type
      if (url.pathname === "/") {
        const mode =
          url.searchParams.get("mode") === "before" ? "before" : "after"
        bytes = Buffer.from(
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/index-bQR3H-Vq.css">' +
            (bundles[mode].css
              ? '<link rel="stylesheet" href="/' + mode + '.css">'
              : "") +
            '</head><body style="margin:0"><div id="root"></div><script type="module" src="/' +
            mode +
            '.mjs"></script></body></html>',
        )
        type = "text/html"
      } else if (/^\/(before|after)\.mjs$/.test(url.pathname)) {
        bytes = bundles[url.pathname.slice(1, -4)].bytes
        type = "text/javascript"
      } else if (/^\/(before|after)\.css$/.test(url.pathname)) {
        bytes = bundles[url.pathname.slice(1, -4)].css
        type = "text/css"
      } else if (url.pathname === "/favicon.ico") {
        res.writeHead(204)
        res.end()
        return
      } else {
        const root = url.pathname.startsWith("/assets/")
          ? assetsRoot
          : publicRoot
        const relative =
          root === assetsRoot
            ? url.pathname.slice("/assets/".length)
            : url.pathname.slice(1)
        const filename = path.resolve(root, relative)
        assert(
          filename.startsWith(root + path.sep),
          "asset remains in bound root",
        )
        assert((await stat(filename)).isFile(), "asset file")
        bytes = await readFile(filename)
        type = types[path.extname(filename)] ?? "application/octet-stream"
      }
      assert(bytes, "known fixture resource")
      requests.push({
        status: 200,
        url: url.pathname,
        bytes: bytes.length,
        sha256: hash(bytes),
      })
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" })
      res.end(bytes)
    } catch (error) {
      requests.push({ url: req.url, status: 404, error: String(error) })
      res.writeHead(404)
      res.end("Unavailable fixture resource")
    }
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  report.port = server.address().port
  await save("progress.json", report)
  const origin = "http://127.0.0.1:" + report.port
  for (const [engine, driver] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    assert(running, "work deadline not reached")
    browser = await driver.launch({ headless: true })
    const cases = [
      ...(engine === "chromium"
        ? [
            { mode: "before", lang: "en", width: 1348, height: 926 },
            { mode: "before", lang: "he", width: 390, height: 844 },
          ]
        : []),
      ...["en", "he"].flatMap((lang) =>
        [
          { width: 1348, height: 926 },
          { width: 820, height: 1180 },
          { width: 390, height: 844 },
          { width: 320, height: 740 },
        ].map((v) => ({ mode: "after", lang, ...v })),
      ),
    ]
    for (const cell of cases) {
      assert(running, "work deadline not reached")
      const context = await browser.newContext({
        viewport: { width: cell.width, height: cell.height },
        deviceScaleFactor: 1,
        locale: cell.lang === "he" ? "he-IL" : "en-GB",
        reducedMotion: "reduce",
      })
      const page = await context.newPage()
      page.setDefaultTimeout(7000)
      const errors = []
      page.on("pageerror", (e) => errors.push(e.message))
      const id = [engine, cell.mode, cell.lang, cell.width].join("-")
      const record = { id, engine, ...cell, status: "FAIL" }
      const requestOffset = requests.length
      try {
        await page.goto(origin + "/?mode=" + cell.mode + "&lng=" + cell.lang, {
          waitUntil: "networkidle",
          timeout: 10000,
        })
        const cards = page.locator(".occasion-cards [data-catalogue-cover]")
        assert.equal(await cards.count(), 3, "three native occasion cards")
        for (let i = 0; i < 3; i++) {
          const image = cards.nth(i).locator("img")
          await image.scrollIntoViewIfNeeded()
          await image.evaluate((img) => img.decode())
        }
        const loadedFonts = await page
          .locator(".section-title")
          .evaluate(async (heading) => {
            const root = heading.getRootNode()
            const nodes = [
              heading,
              ...root.querySelectorAll(".game-card-body h3, .game-card-body p"),
            ]
            const observations = []
            for (const node of nodes) {
              const style = getComputedStyle(node)
              const font =
                style.fontStyle +
                " " +
                style.fontWeight +
                " " +
                style.fontSize +
                " " +
                style.fontFamily
              const text = node.textContent || ""
              const faces = await document.fonts.load(font, text)
              observations.push({
                font,
                text,
                faces: faces.map((face) => ({
                  family: face.family,
                  status: face.status,
                  weight: face.weight,
                  unicodeRange: face.unicodeRange,
                })),
              })
            }
            await document.fonts.ready
            return observations
          })
        assert(loadedFonts.length > 0, "actual text font observations")
        for (const observation of loadedFonts) {
          assert(observation.faces.length > 0, "native font face must exist")
          assert(
            observation.faces.every((face) => face.status === "loaded"),
            "all actual text font faces loaded",
          )
          assert(
            observation.faces.some((face) => face.family.includes("Rubik")),
            "actual Rubik font face loaded",
          )
        }
        const family = page.locator('[data-catalogue-cover="family-mixup"]')
        await family.scrollIntoViewIfNeeded()
        const state = await family.evaluate((node) => {
          const image = node.querySelector("img"),
            rect = node.getBoundingClientRect(),
            ir = image.getBoundingClientRect()
          const shadow = node.getRootNode()
          return {
            src: new URL(image.currentSrc).pathname,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
            composed: node.getAttribute("data-composed-artwork"),
            duplicateTitles: node.querySelectorAll(".cover-title").length,
            rect: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
            },
            imageRect: { x: ir.x, y: ir.y, width: ir.width, height: ir.height },
            objectFit: getComputedStyle(image).objectFit,
            opacity: getComputedStyle(image).opacity,
            href: node.closest("a")?.getAttribute("href"),
            dir: document.documentElement.dir,
            title: shadow.querySelector(".section-title")?.textContent,
            font: getComputedStyle(shadow.querySelector(".section-title"))
              .fontFamily,
            pageWidth: document.documentElement.scrollWidth,
            viewport: innerWidth,
          }
        })
        const expected =
          cell.mode === "before"
            ? "/tadazz-show/catalogue-previews/family-mixup.webp"
            : "/tadazz-show/family-mixup/poster-jewish-20261203.webp"
        assert.equal(state.src, expected, "actual canonical image request")
        assert.equal(state.composed, "true", "native composed artwork")
        assert.equal(
          state.duplicateTitles,
          0,
          "no generic title over baked opening",
        )
        assert.equal(state.objectFit, "cover")
        assert.equal(Number(state.opacity), 1)
        assert.equal(state.dir, cell.lang === "he" ? "rtl" : "ltr")
        assert(
          state.rect.width > 200 && state.rect.height > 100,
          "cover meaningful size",
        )
        assert(
          state.rect.x >= -1 &&
            state.rect.x + state.rect.width <= cell.width + 1,
          "cover stays within viewport",
        )
        assert(
          state.pageWidth <= state.viewport + 1,
          "no page horizontal overflow",
        )
        assert(
          Math.abs(state.rect.width / state.rect.height - 16 / 9) < 0.02,
          "native cover proportions",
        )
        assert(
          Math.abs(state.imageRect.width - state.rect.width) < 1 &&
            Math.abs(state.imageRect.height - state.rect.height) < 1,
          "native art fills reserved cover",
        )
        assert(
          state.href?.includes("occasion=family"),
          "native Family navigation preserved",
        )
        assert(state.font.includes("Rubik"), "actual platform font")
        assert.equal(
          state.title,
          expectedHeading[cell.lang],
          "native locale heading",
        )
        const cellRequests = requests.slice(requestOffset)
        assert(
          !cellRequests.some((request) => request.status >= 400),
          "no failed native assets",
        )
        const requestedFonts = cellRequests.filter((request) =>
          /\.woff2?(?:$|\?)/.test(request.url),
        )
        assert(requestedFonts.length > 0, "actual native font bytes requested")
        for (const request of requestedFonts) {
          const pin = binding.fontAssets.find(
            (font) => font.url === request.url,
          )
          assert(pin, "font request is source-bound: " + request.url)
          assert.equal(
            request.sha256,
            pin.sha256,
            "exact native font response bytes",
          )
        }
        assert.equal(errors.length, 0, "no page exceptions")
        if (cell.mode === "after") {
          assert.equal(state.naturalWidth, 1672)
          assert.equal(state.naturalHeight, 941)
          assert(
            requests.some(
              (x) =>
                x.url === expected && x.sha256 === binding.familyArtworkSha256,
            ),
            "decoded exact approved image bytes",
          )
        }
        await page.evaluate(() => scrollTo(0, 0))
        await page.screenshot({
          path: path.join(output, id + ".png"),
          fullPage: true,
          timeout: 5000,
        })
        Object.assign(record, {
          status: "PASS",
          state,
          errors,
          loadedFonts,
          requestedFonts,
        })
      } catch (error) {
        Object.assign(record, { error: String(error), errors })
        try {
          await page.screenshot({
            path: path.join(output, id + "-failed.png"),
            fullPage: true,
            timeout: 3000,
          })
        } catch (capture) {
          record.captureError = String(capture)
        }
        throw error
      } finally {
        report.cases.push(record)
        await save("progress.json", report)
        await context.close()
      }
    }
    await browser.close()
    browser = undefined
  }
  assert(running && report.errors.length === 0, "deadline remains clean")
  assert.equal(report.cases.length, 18, "entire declared matrix completed")
  assert(
    report.cases.every(
      (cell) => cell.status === "PASS" && cell.errors.length === 0,
    ),
    "all declared cells passed",
  )
  assert(
    requests.every((request) => request.status !== 404),
    "no late missing resources",
  )
  report.status = "PASS"
} catch (error) {
  report.status = "FAIL"
  report.errors.push({ message: String(error), stack: error.stack })
  process.exitCode = 1
} finally {
  clearTimeout(timeout)
  if (browser) await browser.close().catch(() => {})
  if (server) await new Promise((resolve) => server.close(resolve))
  report.completedAt = new Date().toISOString()
  report.requests = requests
  report.counts = {
    passed: report.cases.filter((x) => x.status === "PASS").length,
    failed: report.cases.filter((x) => x.status !== "PASS").length,
  }
  await save("RESULT.json", report)
  console.log(
    JSON.stringify({ status: report.status, counts: report.counts, output }),
  )
}
