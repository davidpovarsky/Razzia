// Finite adaptation of the retained native-check.mjs fixtures, not a replacement renderer.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises"
import { createServer } from "node:http"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import path from "node:path"
const [beforeRoot, afterRoot, afterSha, outDir, fixturePath] = process.argv
  .slice(2)
  .map((x) => x?.trim())
const beforeSha = "2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7"
assert(
  beforeRoot &&
    afterRoot &&
    /^[a-f0-9]{40}$/.test(afterSha ?? "") &&
    outDir &&
    fixturePath,
  "Expected baseline/candidate/fullSHA/output/fixture",
)
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const git = (root, args) =>
  execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  }).trim()
const roots = {
  before: path.resolve(beforeRoot),
  after: path.resolve(afterRoot),
}
const shas = { before: beforeSha, after: afterSha }
for (const mode of ["before", "after"]) {
  assert.equal(git(roots[mode], ["rev-parse", "HEAD"]), shas[mode])
  assert.equal(
    git(roots[mode], ["status", "--porcelain", "--untracked-files=no"]),
    "",
    "Tracked source must be clean",
  )
}
await mkdir(outDir, { recursive: false })
await writeFile(
  path.join(outDir, "fixture-source.tsx"),
  await readFile(fixturePath),
)
await writeFile(
  path.join(outDir, "native-check-source.mjs"),
  await readFile(new URL(import.meta.url)),
)
const dependencyFrom =
  process.env.TADAZZ_QA_REQUIRE_FROM ??
  path.join(afterRoot, "extensions/package.json")
const require = createRequire(dependencyFrom)
const captureModes =
  process.env.TADAZZ_QA_AFTER_ONLY === "1" ? ["after"] : ["before", "after"]
const shortScroll = process.env.TADAZZ_QA_FOCUS === "short-scroll"
const focused = process.env.TADAZZ_QA_FOCUS === "paint" || shortScroll
const { build } = require("esbuild")
const { chromium } = require("@playwright/test")
const {
  compile: compileTailwind,
} = require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+node@4.3.3/node_modules/@tailwindcss/node/dist/index.js")
const {
  Scanner,
} = require("/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/@tailwindcss+oxide@4.3.3/node_modules/@tailwindcss/oxide")
const report = {
  captureModes,
  focused,
  shortScroll,
  dependencyFrom,
  reusedBaseline:
    process.env.TADAZZ_QA_AFTER_ONLY === "1"
      ? "/mnt/development/projects/tadazz-design-native-evidence-a98c060f/native-pass-03"
      : null,
  scope: "actual-native-component-before-after",
  startedAt: new Date().toISOString(),
  sources: shas,
  sourceRoots: roots,
  fixtureSha256: sha(await readFile(fixturePath)),
  baselineMethod: "entire exact 2fa source; same real fixture for candidate",
  legacyMethod:
    "exact 2fa celebration-games.ts bytes with candidate native converter/director/renderer",
  syntheticData: true,
  physicalDevice: false,
  independentAcceptance: false,
  builds: [],
  cases: [],
  errors: [],
  assetRequests: [],
  blockedRequests: [],
  screenshots: [],
}
const save = (name, data) =>
  writeFile(path.join(outDir, name), `${JSON.stringify(data, null, 2)}\n`)
let browser = undefined,
  server = undefined,
  activeMode = "before",
  running = true,
  totalPngBytes = 0
const deadline = setTimeout(() => {
  report.errors.push({
    phase: "deadline",
    error: "Finite 210 second node deadline exceeded",
  })
  running = false
  void browser?.close()
  server?.close()
}, 210000)
const bundles = {}
const assetCache = new Map()
const legacyPath = "extensions/src/core/show-library/celebration-games.ts"
const legacyBytes = execFileSync(
  "git",
  ["-C", beforeRoot, "show", `${beforeSha}:${legacyPath}`],
  { timeout: 15000, maxBuffer: 2 * 1024 * 1024 },
)
report.legacyFactorySha256 = sha(legacyBytes)
async function compile(mode) {
  const sourceRoot = roots[mode]
  const i18nPath = path.join(sourceRoot, "packages/web/src/i18n.ts"),
    localeRoot = path.join(sourceRoot, "packages/web/src/locales")
  const modules = {}
  for (const lang of (await readdir(localeRoot, { withFileTypes: true }))
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort()) {
    for (const filename of (
      await readdir(path.join(localeRoot, lang))
    ).sort()) {
      if (filename.endsWith(".json")) {
        modules[`./locales/${lang}/${filename}`] = {
          default: JSON.parse(
            await readFile(path.join(localeRoot, lang, filename), "utf8"),
          ),
        }
      }
    }
  }
  const rawI18n = await readFile(i18nPath, "utf8"),
    glob = 'import.meta.glob("./locales/*/*.json", { eager: true })'
  assert.equal(
    rawI18n.split(glob).length,
    2,
    "Exact native eager-glob expansion",
  )
  const cssByPath = new Map(),
    tailwindCompilers = []
  for (const relative of [
    "packages/web/src/index.css",
    "extensions/src/site/themes/native.css",
  ]) {
    const file = path.join(sourceRoot, relative),
      raw = await readFile(file, "utf8"),
      dependencies = []
    const compiler = await compileTailwind(raw, {
      base: path.dirname(file),
      from: file,
      onDependency: (p) => dependencies.push(p),
      customCssResolver: (id) =>
        new Promise((resolve) => {
          if (id === "tailwindcss") {
            resolve(require.resolve("tailwindcss/index.css"))

            return
          }

          if (id.startsWith("tailwindcss/")) {
            resolve(require.resolve(id))

            return
          }

          if (id === "tailwindcss-animated") {
            resolve(
              "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/tailwindcss-animated@2.1.0_tailwindcss@4.3.3/node_modules/tailwindcss-animated/src/index.css",
            )

            return
          }

          resolve(undefined)
        }),
    })
    tailwindCompilers.push({ file, raw, compiler, dependencies })
  }
  const scanner = new Scanner({
    sources: [
      {
        base: sourceRoot,
        pattern: "extensions/src/**/*.{ts,tsx,html}",
        negated: false,
      },
      {
        base: sourceRoot,
        pattern: "packages/web/src/**/*.{ts,tsx,html}",
        negated: false,
      },
      ...tailwindCompilers.flatMap((x) => x.compiler.sources),
    ],
  })
  const candidates = scanner.scan(),
    tailwind = []
  for (const entry of tailwindCompilers) {
    const css = entry.compiler.build(candidates)
    cssByPath.set(entry.file, css)
    const dependencies = []
    for (const file of entry.dependencies) {
      const bytes = await readFile(file)
      dependencies.push({ path: file, sha256: sha(bytes), bytes: bytes.length })
    }
    tailwind.push({
      path: entry.file,
      sourceSha256: sha(Buffer.from(entry.raw)),
      compiledSha256: sha(Buffer.from(css)),
      compiledBytes: css.length,
      candidates: candidates.length,
      scannedFiles: scanner.scannedFiles.length,
      dependencies,
    })
  }
  await save(`${mode}-TAILWIND_INPUTS.json`, tailwind)
  const outfile = path.join(outDir, `${mode}.mjs`)
  const result = await build({
    absWorkingDir: sourceRoot,
    entryPoints: [fixturePath],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: false,
    metafile: true,
    nodePaths: [
      path.join(sourceRoot, "extensions/node_modules"),
      path.join(sourceRoot, "node_modules"),
      "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm/node_modules",
    ],
    alias: {
      "@qa/source": sourceRoot,
      "@razzia/extensions": path.join(sourceRoot, "extensions/src"),
      "@razzia/common": path.join(sourceRoot, "packages/common/src"),
      "@razzia/web": path.join(sourceRoot, "packages/web/src"),
      "@razzia/socket": path.join(sourceRoot, "packages/socket/src"),
    },
    plugins: [
      {
        name: "retained-native-css-and-eager-glob-bridge",
        setup(b) {
          b.onResolve({ filter: /^@qa\/legacy-factory$/ }, () => ({
            path: legacyPath,
            namespace: "legacy-factory",
          }))
          b.onLoad({ filter: /.*/, namespace: "legacy-factory" }, () => ({
            contents: legacyBytes.toString("utf8"),
            loader: "ts",
            resolveDir: path.join(
              sourceRoot,
              "extensions/src/core/show-library",
            ),
          }))
          b.onLoad({ filter: /i18n\.ts$/ }, (a) =>
            a.path === i18nPath
              ? {
                  contents: rawI18n.replace(glob, JSON.stringify(modules)),
                  loader: "ts",
                  resolveDir: path.dirname(i18nPath),
                }
              : undefined,
          )
          b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
            path: path.resolve(
              a.resolveDir,
              a.path.replace(/^@qa\/source(?=\/)/, sourceRoot).slice(0, -7),
            ),
            namespace: "inline-css",
          }))
          b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
            contents: cssByPath.get(a.path) ?? (await readFile(a.path, "utf8")),
            loader: "text",
          }))
          b.onLoad({ filter: /\.css$/ }, (a) =>
            cssByPath.has(a.path)
              ? {
                  contents: cssByPath.get(a.path),
                  loader: "css",
                  resolveDir: path.dirname(a.path),
                }
              : undefined,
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
  for (const name of Object.keys(result.metafile.inputs)) {
    if (name.startsWith("legacy-factory:")) {
      inputs.push({
        path: `${beforeRoot}/${legacyPath}`,
        projected: true,
        sha256: sha(legacyBytes),
      })

      continue
    }

    const resolved = name.startsWith("inline-css:")
      ? name.slice(11)
      : path.resolve(sourceRoot, name)
    const bytes = await readFile(resolved)
    inputs.push({ path: resolved, bytes: bytes.length, sha256: sha(bytes) })
  }
  await save(`${mode}-BUILD_INPUTS.json`, inputs)
  await save(`${mode}-BUILD_METAFILE.json`, result.metafile)
  bundles[mode] = {
    script: await readFile(outfile),
    css: await readFile(path.join(outDir, `${mode}.css`)),
  }
  report.builds.push({
    mode,
    source: shas[mode],
    inputs: inputs.length,
    scriptBytes: bundles[mode].script.length,
    scriptSha256: sha(bundles[mode].script),
    cssBytes: bundles[mode].css.length,
    cssSha256: sha(bundles[mode].css),
    i18nSourceSha256: sha(Buffer.from(rawI18n)),
    localeFiles: Object.keys(modules).length,
  })
  console.log(
    JSON.stringify({ event: "compiled", mode, ...report.builds.at(-1) }),
  )
}
function asset(mode, url) {
  return new Promise((resolve) => {
    assert(
      /^\/(?:tadazz-show|tadazz-design-reference|fonts|sounds|assets|favicon)[/.-]/.test(
        url,
      ),
      `Asset outside native public prefixes: ${url}`,
    )
    const rel = decodeURIComponent(url).replace(/^\//, "")
    assert(
      !rel.split("/").includes("..") && !rel.includes("\0"),
      "Invalid asset path",
    )
    const key = `${mode}:${rel}`

    if (assetCache.has(key)) {
      resolve(assetCache.get(key))

      return
    }

    const buffer = execFileSync(
      "git",
      ["-C", roots[mode], "show", `${shas[mode]}:packages/web/public/${rel}`],
      {
        timeout: 10000,
        maxBuffer: 20 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
    report.assetRequests.push({
      mode,
      url,
      source: shas[mode],
      bytes: buffer.length,
      sha256: sha(buffer),
    })

    if (buffer.length < 4 * 1024 * 1024) {
      assetCache.set(key, buffer)
    }

    resolve(buffer)
  })
}
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
}
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const imgs = (root) => [
      ...root.querySelectorAll("img"),
      ...[...root.querySelectorAll("*")]
        .filter((e) => e.shadowRoot)
        .flatMap((e) => imgs(e.shadowRoot)),
    ]
    await Promise.allSettled(imgs(document).map((img) => img.decode()))
    await new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r))
    })
  })
  await page
    .waitForLoadState("networkidle", { timeout: 4000 })
    .catch(() => undefined)
}
function observe(page) {
  return new Promise((resolve) => {
    resolve(
      page.evaluate(() => {
        const observationRoots = [document]
        for (let n = 0; n < observationRoots.length; n += 1) {
          for (const node of observationRoots[n].querySelectorAll("*")) {
            if (node.shadowRoot) {
              observationRoots.push(node.shadowRoot)
            }
          }
        }
        const find = (selector) =>
          observationRoots.flatMap((root) => [
            ...root.querySelectorAll(selector),
          ])
        const rect = (e) => {
          const b = e.getBoundingClientRect()

          return {
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            right: b.right,
            bottom: b.bottom,
          }
        }
        const take = (e) => {
          const s = getComputedStyle(e),
            r = rect(e),
            range = document.createRange()
          range.selectNodeContents(e)
          const tr = range.getBoundingClientRect()

          return {
            tag: e.tagName,
            className: String(e.className),
            text: e.textContent?.trim().slice(0, 450),
            rect: r,
            textRect: {
              x: tr.x,
              y: tr.y,
              right: tr.right,
              bottom: tr.bottom,
              width: tr.width,
              height: tr.height,
            },
            fontFamily: s.fontFamily,
            fontSize: s.fontSize,
            fontWeight: s.fontWeight,
            lineHeight: s.lineHeight,
            letterSpacing: s.letterSpacing,
            color: s.color,
            backgroundColor: s.backgroundColor,
            textShadow: s.textShadow,
            direction: s.direction,
            overflow: s.overflow,
            scrollWidth: e.scrollWidth,
            clientWidth: e.clientWidth,
            scrollHeight: e.scrollHeight,
            clientHeight: e.clientHeight,
            scrollTop: e.scrollTop,
          }
        }
        const selected = find(
          ".interlude-title,.interlude-sub,.pp-instructions__title-fit,.pp-instructions__caption,.pp-instructions__poll-note,.leader-head h2,.team-name,.team-score,.team-rank,.leader-board,.answer-card,.answer-figure,.answer-title,.answer-text-fit,.answer-index,.q-frame,.q-text,.q-num,.question-text,.question-title,.reveal-digit,.game-viewer-heading,.game-viewer-controls",
        ).filter(
          (e) =>
            e.getBoundingClientRect().width && e.getBoundingClientRect().height,
        )

        return {
          native: window.recoveryQA.sample(),
          viewport: { width: innerWidth, height: innerHeight },
          document: {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            scrollHeight: document.documentElement.scrollHeight,
          },
          stage: find(".tzv4-stage").map(take),
          frames: find(
            ".tzv4-viewport,.tzv4-stage-viewport,.tzv4-fit,.game-viewer-stage,.game-viewer-dialog,.game-viewer",
          ).map(take),
          elements: selected.slice(0, 80).map(take),
          images: find("img").map((e) => ({
            src: e.currentSrc,
            complete: e.complete,
            naturalWidth: e.naturalWidth,
            naturalHeight: e.naturalHeight,
            rect: rect(e),
          })),
          animations: find(".tzv4-stage").flatMap((e) =>
            e.getAnimations({ subtree: true }).map((a) => ({
              playState: a.playState,
              currentTime: a.currentTime,
              target: String(a.effect?.target?.className ?? ""),
              animationName: a.animationName ?? null,
            })),
          ),
          paint: find(".choice-slot,.answer-card")
            .slice(0, 4)
            .map((e) => {
              const s = getComputedStyle(e),
                b = getComputedStyle(e, "::before")

              return {
                element: String(e.className),
                boxShadow: s.boxShadow,
                before: {
                  display: b.display,
                  content: b.content,
                  backgroundImage: b.backgroundImage,
                  boxShadow: b.boxShadow,
                },
              }
            }),
          fontStatus: document.fonts.status,
          nativePortrait: find(".tzv4-stage").map((e) =>
            e.getAttribute("data-native-layout"),
          ),
          capabilities: find("[data-native-capability]").map((e) =>
            e.getAttribute("data-native-capability"),
          ),
        }
      }),
    )
  })
}
async function shot(page, name) {
  const p = path.join(outDir, `${name}.png`)
  await page.screenshot({ path: p, fullPage: false, timeout: 6000 })
  const bytes = await readFile(p)
  totalPngBytes += bytes.length

  if (totalPngBytes > 130 * 1024 * 1024) {
    throw new Error("Screenshot byte budget exceeded")
  }

  const item = { file: p, bytes: bytes.length, sha256: sha(bytes) }
  report.screenshots.push(item)

  return item
}
async function contextPage(mode, viewport, reduced = "reduce") {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: reduced,
    locale: "en-US",
  })
  await context.route("**/*", (r) => {
    const url = new URL(r.request().url())

    if (
      url.origin === origin ||
      url.protocol === "data:" ||
      url.protocol === "blob:"
    ) {
      return r.continue()
    }

    report.blockedRequests.push({ mode, url: r.request().url() })

    return r.abort("blockedbyclient")
  })
  const page = await context.newPage()
  page.on("pageerror", (e) =>
    report.errors.push({ mode, phase: "pageerror", message: String(e) }),
  )
  await page.goto(`${origin}/?mode=${mode}`, {
    waitUntil: "load",
    timeout: 15000,
  })
  await page.waitForFunction(() => Boolean(window.recoveryQA), undefined, {
    timeout: 15000,
  })

  return { page, context }
}
let origin = undefined

try {
  for (const mode of captureModes) {
    await compile(mode)
  }
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost")

      if (url.pathname === "/") {
        const mode =
          url.searchParams.get("mode") === "after" ? "after" : "before"
        res.writeHead(200, { "content-type": "text/html" })
        res.end(
          `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/${mode}.css"></head><body style="margin:0;background:#111"><div id="root" data-synthetic-fixture="true"></div><script type="module" src="/${mode}.mjs"></script></body></html>`,
        )
      } else if (/^\/(before|after)\.(mjs|css)$/.test(url.pathname)) {
        const [mode, ext] = url.pathname.slice(1).split(".")
        res.writeHead(200, { "content-type": mime[`.${ext}`] })
        res.end(ext === "mjs" ? bundles[mode].script : bundles[mode].css)
      } else if (url.pathname === "/favicon.ico") {
        res.writeHead(204)
        res.end()
      } else {
        const buffer = await asset(activeMode, url.pathname)
        res.writeHead(200, {
          "content-type":
            mime[path.extname(url.pathname)] ?? "application/octet-stream",
          "cache-control": "no-store",
        })
        res.end(buffer)
      }
    } catch (e) {
      report.errors.push({
        mode: activeMode,
        phase: "asset",
        url: req.url,
        error: String(e).slice(0, 600),
      })
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(45420, "127.0.0.1", resolve)
  })
  origin = "http://127.0.0.1:45420"
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--renderer-process-limit=2",
      "--js-flags=--max-old-space-size=512",
    ],
  })
  report.browser = {
    name: "chromium",
    version: browser.version(),
    executable: chromium.executablePath(),
  }
  const scenes = [
    ["the-big-12", "instructions"],
    ["the-big-12", "leaderboard"],
    ["perfect-pair", "answers"],
    ["perfect-pair", "image-answers"],
    ["perfect-pair", "results"],
  ].filter(([family]) => !focused || family === "perfect-pair")

  if (!shortScroll) {
    for (const mode of captureModes) {
      activeMode = mode
      for (const device of [
        { id: "projector", width: 1920, height: 1080 },
        { id: "phone", width: 390, height: 844 },
      ]) {
        const { page, context } = await contextPage(mode, {
          width: device.width,
          height: device.height,
        })

        try {
          for (const locale of device.id === "projector"
            ? ["en"]
            : ["en", "he"]) {
            for (const [family, scene] of scenes.concat(
              mode === "after" && device.id === "projector"
                ? [
                    ["birthday-spotlight", "answers"],
                    ["through-the-years", "answers"],
                    ...(!focused ? [["perfect-pair", "instructions"]] : []),
                  ]
                : [],
            )) {
              if (!running) {
                throw new Error("Capture deadline reached")
              }

              const label = [mode, family, scene, device.id, locale].join("-"),
                entry = {
                  label,
                  mode,
                  family,
                  scene,
                  device: device.id,
                  locale,
                  failures: [],
                }

              try {
                await page.evaluate(
                  (config) => window.recoveryQA.load(config),
                  { family, scene, locale, reduced: true },
                )
                await page.waitForSelector(".tzv4-stage", { timeout: 5000 })
                await page.evaluate(() => window.recoveryQA.finish())
                await settle(page)
                entry.observation = await observe(page)

                if (entry.observation.native.errors.length) {
                  entry.failures.push(...entry.observation.native.errors)
                }

                if (entry.observation.document.scrollWidth > device.width + 1) {
                  entry.failures.push("Document horizontal overflow")
                }

                if (
                  entry.observation.images.some(
                    (i) => !i.complete || i.naturalWidth === 0,
                  )
                ) {
                  entry.failures.push("Undecoded native image")
                }

                entry.screenshot = await shot(page, label)
              } catch (e) {
                entry.failures.push(String(e?.stack ?? e))
                await shot(page, `${label}-error`).catch(() => undefined)
              }

              entry.status = entry.failures.length ? "FAIL" : "CAPTURED"
              report.cases.push(entry)
              console.log(
                JSON.stringify({
                  event: "case",
                  label,
                  status: entry.status,
                  failures: entry.failures,
                }),
              )
            }
          }
        } finally {
          await context.close()
        }
      }

      if (!focused) {
        const { page, context } = await contextPage(mode, {
          width: 1024,
          height: 768,
        })

        try {
          for (const family of ["perfect-pair"]) {
            const label = `${mode}-${family}-public-preview-ipad`,
              entry = {
                label,
                mode,
                family,
                scene: "preview",
                device: "ipad",
                failures: [],
              }

            try {
              await page.evaluate((c) => window.recoveryQA.load(c), {
                family,
                scene: "preview",
                locale: "he",
                reduced: true,
              })
              await page
                .getByTestId("game-viewer-dialog")
                .waitFor({ state: "visible", timeout: 6000 })
              await settle(page)
              entry.observation = await observe(page)
              entry.screenshot = await shot(page, label)
            } catch (e) {
              entry.failures.push(String(e?.stack ?? e))
              await shot(page, `${label}-error`).catch(() => undefined)
            }

            entry.status = entry.failures.length ? "FAIL" : "CAPTURED"
            report.cases.push(entry)
            console.log(
              JSON.stringify({
                event: "case",
                label,
                status: entry.status,
                failures: entry.failures,
              }),
            )
          }
        } finally {
          await context.close()
        }
      }
    }
  }

  activeMode = "after"
  for (const control of [
    {
      id: "short-instructions",
      scene: "instructions",
      viewport: { width: 390, height: 600 },
    },
    {
      id: "short-starlist",
      scene: "leaderboard",
      viewport: { width: 390, height: 600 },
    },
    {
      id: "embedded-instructions",
      scene: "instructions",
      surface: { width: 376, height: 211.5 },
    },
    {
      id: "embedded-starlist",
      scene: "leaderboard",
      surface: { width: 376, height: 211.5 },
    },
    {
      id: "authored-instructions",
      scene: "instructions",
      authoredGeometry: true,
    },
    { id: "authored-starlist", scene: "leaderboard", authoredGeometry: true },
    { id: "podium-guard", scene: "leaderboard", podium: true },
    { id: "empty-guard", scene: "leaderboard", empty: true },
    { id: "missing-art-guard", scene: "leaderboard", missingArt: true },
  ].filter((c) =>
    shortScroll
      ? c.id === "short-starlist"
      : !focused ||
        [
          "embedded-instructions",
          "embedded-starlist",
          "short-starlist",
        ].includes(c.id),
  )) {
    const { page, context } = await contextPage(
      "after",
      control.viewport ?? { width: 390, height: 844 },
    )
    const entry = { label: `after-big12-${control.id}`, failures: [] }

    try {
      if (control.missingArt) {
        await page.route("**/star-list-trophy.png", (route) =>
          route.abort("failed"),
        )
      }

      await page.evaluate((c) => window.recoveryQA.load(c), {
        ...control,
        family: "the-big-12",
        locale: "he",
        reduced: true,
      })
      await page.evaluate(() => window.recoveryQA.finish())
      await settle(page)

      if (focused && control.id === "short-starlist") {
        await page.locator(".leader-board").hover({ timeout: 6000 })
        await page.mouse.wheel(0, 1400)
        await settle(page)
        entry.label += "-scrolled"
      }

      entry.observation = await observe(page)
      entry.screenshot = await shot(page, entry.label)

      if (control.id.startsWith("embedded")) {
        assert.equal(
          entry.observation.nativePortrait[0],
          null,
          "Embedded landscape must remain canonical",
        )
      }

      if (focused && control.id === "short-starlist") {
        assert(
          entry.observation.elements.some(
            (e) => e.className === "leader-board" && e.scrollTop > 0,
          ),
          "Short ranking must scroll",
        )
      }

      entry.status = "CAPTURED"
    } catch (e) {
      entry.failures.push(String(e?.stack ?? e))
      entry.status = "FAIL"
    } finally {
      await context.close()
    }

    report.cases.push(entry)
    console.log(
      JSON.stringify({
        event: "case",
        label: entry.label,
        status: entry.status,
        failures: entry.failures,
      }),
    )
  }
  for (const mode of ["before", "after"]) {
    assert.equal(
      git(roots[mode], ["rev-parse", "HEAD"]),
      shas[mode],
      "Source HEAD changed during capture",
    )
    assert.equal(
      git(roots[mode], ["status", "--porcelain", "--untracked-files=no"]),
      "",
      "Tracked source changed during capture",
    )
  }
} catch (e) {
  report.errors.push({ phase: "run", error: String(e?.stack ?? e) })
  process.exitCode = 1
} finally {
  clearTimeout(deadline)

  await browser?.close().catch(() => undefined)

  if (server) {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  }

  report.finishedAt = new Date().toISOString()
  report.totalPngBytes = totalPngBytes
  report.status =
    report.errors.length || report.cases.some((c) => c.status === "FAIL")
      ? "CAPTURE_WITH_FINDINGS"
      : "CAPTURED_AWAITING_VISUAL_REVIEW"
  await save("NATIVE_REPORT.json", report)
  console.log(
    JSON.stringify({
      event: "finished",
      status: report.status,
      cases: report.cases.length,
      screenshots: report.screenshots.length,
      errors: report.errors.length,
      totalPngBytes,
    }),
  )
}
