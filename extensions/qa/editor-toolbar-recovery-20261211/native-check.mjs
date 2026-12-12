import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import http from "node:http"
import crypto from "node:crypto"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
const [mode, source, expectedSha, out] = process.argv.slice(2)
assert.equal(mode, "capture")
const here = path.dirname(fileURLToPath(import.meta.url))
const base = "2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7"
const cssRel =
  "packages/web/src/features/quizz/components/studio/studio-question-shuffle.css"
const git = (args) =>
  execFileSync("git", args, {
    cwd: source,
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  }).trim()
assert.equal(git(["rev-parse", "HEAD"]), expectedSha)
assert.equal(git(["status", "--porcelain", "--untracked-files=no"]), "")
assert.deepEqual(git(["diff", "--name-only", base, expectedSha]).split("\n"), [
  cssRel,
])
await fs.mkdir(out, { recursive: false })
const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex")
const require = createRequire(
  "/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f/extensions/package.json",
)
const shared =
  "/mnt/development/projects/tadazz-live-licence-upgrade-release-b0695abc/node_modules/.pnpm"
const { build, stop } = require("esbuild")
const { chromium } = require("@playwright/test")
const { compile: compileTailwind } = require(
  path.join(
    shared,
    "@tailwindcss+node@4.3.3/node_modules/@tailwindcss/node/dist/index.js",
  ),
)
const { Scanner } = require(
  path.join(shared, "@tailwindcss+oxide@4.3.3/node_modules/@tailwindcss/oxide"),
)
const sourceCss = await fs.readFile(path.join(source, cssRel), "utf8")
const baselineCss = execFileSync("git", ["show", `${base}:${cssRel}`], {
  cwd: source,
  encoding: "utf8",
})
const report = {
  scope:
    "production StudioQuestionImportControls and ShuffleControls in a labelled synthetic two-question context; not authenticated Editor acceptance",
  sources: { before: base, after: expectedSha },
  baselineMethod:
    "Only product delta is the one CSS file; before compilation reads its exact 2fa git bytes, with all remaining source inputs from the clean candidate tree",
  sourceRoot: source,
  fixtureSha256: hash(await fs.readFile(path.join(here, "fixture.tsx"))),
  contextSha256: hash(await fs.readFile(path.join(here, "context.tsx"))),
  cssSources: { before: hash(baselineCss), after: hash(sourceCss) },
  builds: [],
  cases: [],
  screenshots: [],
  errors: [],
  blocked: [],
  synthetic: true,
  customerData: false,
  physicalDevice: false,
  independentQuality: false,
}
const save = (name, data) =>
  fs.writeFile(path.join(out, name), `${JSON.stringify(data, null, 2)}\n`)
await fs.writeFile(path.join(out, "before-source.css"), baselineCss)
await fs.writeFile(path.join(out, "after-source.css"), sourceCss)
const i18nPath = path.join(source, "packages/web/src/i18n.ts"),
  locales = path.join(source, "packages/web/src/locales")
const modules = {},
  localeInputs = [],
  inputPins = new Map()
for (const lang of (await fs.readdir(locales, { withFileTypes: true }))
  .filter((x) => x.isDirectory())
  .map((x) => x.name)
  .sort()) {
  for (const f of (await fs.readdir(path.join(locales, lang))).sort()) {
    if (f.endsWith(".json")) {
      const file = path.join(locales, lang, f),
        bytes = await fs.readFile(file)
      modules[`./locales/${lang}/${f}`] = {
        default: JSON.parse(bytes.toString("utf8")),
      }
      localeInputs.push({
        path: file,
        sha256: hash(bytes),
        bytes: bytes.length,
      })
      inputPins.set(file, hash(bytes))
    }
  }
}
const rawI18n = await fs.readFile(i18nPath, "utf8"),
  glob = 'import.meta.glob("./locales/*/*.json", { eager: true })'
assert.equal(rawI18n.split(glob).length, 2)
await save("EAGER_GLOB_INPUTS.json", {
  source: i18nPath,
  sourceSha256: hash(rawI18n),
  exactReplacement: glob,
  inputs: localeInputs,
})
const _webCss = path.join(source, "packages/web/src/index.css"),
  cssByPath = new Map(),
  tailwindCompilers = []
for (const relative of [
  "packages/web/src/index.css",
  "extensions/src/site/themes/native.css",
]) {
  const file = path.join(source, relative),
    raw = await fs.readFile(file, "utf8"),
    dependencies = []
  const compiler = await compileTailwind(raw, {
    base: path.dirname(file),
    from: file,
    onDependency: (p) => dependencies.push(p),
    customCssResolver: (id) =>
      new Promise((resolve) => {
        if (id === "tailwindcss") {
          resolve(
            path.join(
              shared,
              "tailwindcss@4.3.3/node_modules/tailwindcss/index.css",
            ),
          )

          return
        }

        if (id.startsWith("tailwindcss/")) {
          resolve(path.join(shared, "tailwindcss@4.3.3/node_modules", id))

          return
        }

        if (id === "tailwindcss-animated") {
          resolve(
            path.join(
              shared,
              "tailwindcss-animated@2.1.0_tailwindcss@4.3.3/node_modules/tailwindcss-animated/src/index.css",
            ),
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
      base: source,
      pattern: "extensions/src/**/*.{ts,tsx,html}",
      negated: false,
    },
    {
      base: source,
      pattern: "packages/web/src/**/*.{ts,tsx,html}",
      negated: false,
    },
    ...tailwindCompilers.flatMap((x) => x.compiler.sources),
  ],
})
const candidates = scanner.scan(),
  tailwindReceipts = []
for (const entry of tailwindCompilers) {
  const css = entry.compiler.build(candidates)
  cssByPath.set(entry.file, css)
  const dependencies = []
  for (const file of [...new Set(entry.dependencies)]) {
    const bytes = await fs.readFile(file)
    dependencies.push({ path: file, sha256: hash(bytes), bytes: bytes.length })
    inputPins.set(file, hash(bytes))
  }
  inputPins.set(entry.file, hash(entry.raw))
  tailwindReceipts.push({
    path: entry.file,
    sourceSha256: hash(entry.raw),
    compiledSha256: hash(css),
    compiledBytes: Buffer.byteLength(css),
    candidates: candidates.length,
    scannedFiles: scanner.scannedFiles.length,
    dependencies,
  })
}
await save("TAILWIND_INPUTS.json", tailwindReceipts)
const bundles = {}
for (const variant of ["before", "after"]) {
  const result = await build({
    absWorkingDir: source,
    entryPoints: [path.join(here, "fixture.tsx")],
    outfile: path.join(out, `${variant}.mjs`),
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    minify: true,
    metafile: true,
    nodePaths: [
      path.join(shared, "node_modules"),
      path.dirname(require.resolve("react")),
    ],
    alias: {
      "@qa/source": source,
      "@razzia/extensions": path.join(source, "extensions/src"),
      "@razzia/web": path.join(source, "packages/web/src"),
      "@razzia/common": path.join(source, "packages/common/src"),
      "@razzia/socket": path.join(source, "packages/socket/src"),
    },
    plugins: [
      {
        name: "exact-native-source-qa-context-and-eager-glob",
        setup(b) {
          b.onResolve(
            {
              filter:
                /(?:^|\/)(?:quizz-editor-context|studio-editor-context)(?:\.tsx)?$/,
            },
            () => ({ path: path.join(here, "context.tsx") }),
          )
          b.onLoad({ filter: /i18n\.ts$/ }, (a) =>
            a.path === i18nPath
              ? {
                  contents: rawI18n.replace(glob, JSON.stringify(modules)),
                  loader: "ts",
                  resolveDir: path.dirname(a.path),
                }
              : undefined,
          )
          b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
            path: path.resolve(
              a.resolveDir,
              a.path.replace(/^@qa\/source(?=\/)/, source).slice(0, -7),
            ),
            namespace: "inline-css",
          }))
          b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
            contents:
              cssByPath.get(a.path) ?? (await fs.readFile(a.path, "utf8")),
            loader: "text",
          }))
          b.onLoad({ filter: /\.css$/ }, (a) => {
            if (cssByPath.has(a.path)) {
              return {
                contents: cssByPath.get(a.path),
                loader: "css",
                resolveDir: path.dirname(a.path),
              }
            }

            if (a.path === path.join(source, cssRel)) {
              return {
                contents: variant === "before" ? baselineCss : sourceCss,
                loader: "css",
                resolveDir: path.dirname(a.path),
              }
            }
          })
        },
      },
    ],
    loader: {
      ".svg": "dataurl",
      ".png": "dataurl",
      ".webp": "dataurl",
      ".woff": "dataurl",
      ".woff2": "dataurl",
      ".ttf": "dataurl",
    },
    external: ["/fonts/*", "/tadazz-show/*"],
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  })
  // Preserve the raw compiler graph before resolving any input key.
  await save(`${variant}-BUILD_METAFILE.json`, result.metafile)
  const inputs = [],
    metadataErrors = []
  for (const originalKey of Object.keys(result.metafile.inputs)) {
    try {
      let physicalKey = originalKey
      const importAttributes =
        physicalKey.match(/ with \{ type: (?:'json'|"json") \}$/)?.[0] ?? null

      if (importAttributes) {
        physicalKey = physicalKey.slice(0, -importAttributes.length)
      }

      if (physicalKey.includes(" with {")) {
        throw new Error("Unknown import attributes")
      }

      const namespace = physicalKey.startsWith("inline-css:")
        ? "inline-css"
        : "file"

      if (namespace === "inline-css") {
        physicalKey = physicalKey.slice(11)
      } else if (
        /^[a-z][a-z0-9-]*:/i.test(physicalKey) ||
        physicalKey.startsWith("<")
      ) {
        throw new Error("Unknown virtual namespace")
      }

      const inlineQuery = physicalKey.endsWith(".css?inline")

      if (inlineQuery) {
        physicalKey = physicalKey.slice(0, -7)
      }

      if (physicalKey.includes("?")) {
        throw new Error("Unknown input query")
      }

      const physicalPath = path.resolve(source, physicalKey)
      const projected =
        variant === "before" && physicalPath === path.join(source, cssRel)
      const physicalBytes = await fs.readFile(physicalPath)
      const effectiveBytes = projected
        ? Buffer.from(baselineCss)
        : physicalBytes
      const transformedCss =
        namespace === "inline-css"
          ? (cssByPath.get(physicalPath) ?? physicalBytes.toString("utf8"))
          : cssByPath.get(physicalPath)
      let role = "dependency"

      if (physicalPath.startsWith(here)) {
        role = "qa-fixture"
      } else if (physicalPath.startsWith(source)) {
        role = "product"
      }

      inputs.push({
        originalKey,
        namespace,
        importAttributes,
        inlineQuery,
        physicalPath,
        role,
        physicalSourceSha256: hash(physicalBytes),
        effectiveSourceSha256: hash(effectiveBytes),
        bytes: effectiveBytes.length,
        buildSourceRevision: variant === "before" ? base : expectedSha,
        exactGitCss: projected,
        transformedCssSha256:
          transformedCss === undefined ? null : hash(transformedCss),
      })
      inputPins.set(physicalPath, hash(physicalBytes))
    } catch (error) {
      metadataErrors.push({ originalKey, error: String(error) })
    }
  }
  await save(`${variant}-BUILD_INPUTS.json`, inputs)
  await save(`${variant}-METADATA_ERRORS.json`, metadataErrors)

  if (metadataErrors.length) {
    throw new Error(
      `All metafile keys were checked before browser startup; ${metadataErrors.length} unresolved inputs; see ${variant}-METADATA_ERRORS.json`,
    )
  }

  bundles[variant] = {
    script: await fs.readFile(path.join(out, `${variant}.mjs`)),
    css: await fs.readFile(path.join(out, `${variant}.css`)),
  }
  const item = {
    variant,
    inputs: inputs.length,
    jsSha256: hash(bundles[variant].script),
    jsBytes: bundles[variant].script.length,
    cssSha256: hash(bundles[variant].css),
    cssBytes: bundles[variant].css.length,
  }
  report.builds.push(item)
  console.log(JSON.stringify({ event: "compiled", ...item }))
}
const beforeInputs = JSON.parse(
    await fs.readFile(path.join(out, "before-BUILD_INPUTS.json"), "utf8"),
  ),
  afterInputs = JSON.parse(
    await fs.readFile(path.join(out, "after-BUILD_INPUTS.json"), "utf8"),
  )
const beforeMap = new Map(beforeInputs.map((x) => [x.originalKey, x])),
  afterMap = new Map(afterInputs.map((x) => [x.originalKey, x]))
assert.deepEqual([...beforeMap.keys()], [...afterMap.keys()])
const effectiveInputDifferences = [...beforeMap]
  .filter(
    ([k, v]) =>
      v.effectiveSourceSha256 !== afterMap.get(k).effectiveSourceSha256,
  )
  .map(([k]) => k)
assert.deepEqual(effectiveInputDifferences, [cssRel])
report.buildInputProof = {
  keys: beforeInputs.length,
  effectiveInputDifferences,
  jsByteIdentical: report.builds[0].jsSha256 === report.builds[1].jsSha256,
  rawOutputHashesPreserved: true,
}
await stop()
const origin = "http://127.0.0.1:45430"
let server = undefined
let browser = undefined
const shot = async (page, label) => {
  const file = `${label}.png`
  await page.screenshot({ path: path.join(out, file), timeout: 6000 })
  const bytes = await fs.readFile(path.join(out, file))
  const item = { file, sha256: hash(bytes), bytes: bytes.length }
  report.screenshots.push(item)

  return item
}
const observe = (page) =>
  page.evaluate(() => {
    const rect = (e) => {
      const r = e.getBoundingClientRect()

      return {
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        right: r.right,
        bottom: r.bottom,
      }
    }
    const take = (e) => {
      const r = rect(e),
        s = getComputedStyle(e),
        label =
          e.querySelector(".studio-question-shuffle-label") ??
          e.querySelector("div>span")
      let textRects = []

      if (label) {
        const range = document.createRange()
        range.selectNodeContents(label)
        textRects = Array.from(range.getClientRects()).map((textRect) => ({
          x: textRect.x,
          y: textRect.y,
          width: textRect.width,
          height: textRect.height,
          right: textRect.right,
          bottom: textRect.bottom,
        }))
      }

      return {
        testId: e.dataset.testid,
        text: e.innerText,
        ariaLabel: e.getAttribute("aria-label"),
        rect: r,
        textRects,
        labelDisplay: label ? getComputedStyle(label).display : null,
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        lineHeight: s.lineHeight,
        whiteSpace: s.whiteSpace,
        color: s.color,
        background: s.backgroundColor,
        direction: s.direction,
        disabled: e.disabled,
        scrollWidth: e.scrollWidth,
        clientWidth: e.clientWidth,
      }
    }

    return {
      sample: window.editorToolbarQA.sample(),
      viewport: { width: innerWidth, height: innerHeight },
      document: {
        width: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      },
      row: rect(document.querySelector(".studio-question-actions")),
      buttons: [
        ...document.querySelectorAll(".studio-question-actions button"),
      ].map(take),
      fontsStatus: document.fonts.status,
      rubikLoaded: document.fonts.check('14px "Rubik Variable"'),
      menus: [...document.querySelectorAll('[role="menu"]')].map((e) => ({
        text: e.innerText,
        rect: rect(e),
        dir: getComputedStyle(e).direction,
      })),
    }
  })
const devices = [
  { id: "narrow-sidebar", width: 1365, height: 768, panel: 235, touch: false },
  { id: "ipad-drawer", width: 1024, height: 768, panel: 320, touch: true },
  { id: "wide-drawer", width: 1365, height: 768, panel: 480, touch: false },
  { id: "phone", width: 390, height: 844, panel: 390, touch: true },
]

try {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, origin)

    if (req.method !== "GET") {
      report.blocked.push({ method: req.method, url: req.url })
      res.writeHead(405)
      res.end()

      return
    }

    if (url.pathname === "/") {
      const v = url.searchParams.get("mode") === "before" ? "before" : "after"
      res.setHeader("content-type", "text/html")
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/${v}.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/${v}.mjs"></script></body></html>`,
      )
    } else if (/^\/(before|after)\.(mjs|css)$/.test(url.pathname)) {
      const [v, ext] = url.pathname.slice(1).split(".")
      res.setHeader(
        "content-type",
        ext === "mjs" ? "text/javascript" : "text/css",
      )
      res.end(ext === "mjs" ? bundles[v].script : bundles[v].css)
    } else if (url.pathname === "/favicon.ico") {
      res.writeHead(204)
      res.end()
    } else {
      report.blocked.push({ method: req.method, url: req.url })
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(45430, "127.0.0.1", resolve)
  })
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--renderer-process-limit=2",
      "--js-flags=--max-old-space-size=384",
    ],
  })
  report.browser = { name: "Chromium", version: browser.version() }
  for (const variant of ["before", "after"]) {
    for (const device of devices) {
      const context = await browser.newContext({
        viewport: { width: device.width, height: device.height },
        hasTouch: device.touch,
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
      })
      await context.route("**/*", (route) => {
        const request = route.request(),
          url = new URL(request.url())

        if (
          request.method() === "GET" &&
          (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
        ) {
          return route.continue()
        }

        report.blocked.push({ method: request.method(), url: request.url() })

        return route.abort("blockedbyclient")
      })
      const page = await context.newPage()
      page.on("pageerror", (e) =>
        report.errors.push({
          variant,
          device: device.id,
          kind: "pageerror",
          message: e.message,
        }),
      )
      page.on("console", (m) => {
        if (m.type() === "error") {
          report.errors.push({
            variant,
            device: device.id,
            kind: "console",
            message: m.text(),
          })
        }
      })

      try {
        await page.goto(`${origin}/?mode=${variant}&lng=en`, {
          waitUntil: "load",
          timeout: 15000,
        })
        await page.waitForFunction(
          () => Boolean(window.editorToolbarQA),
          undefined,
          { timeout: 10000 },
        )
        for (const locale of ["en", "he"]) {
          await page.evaluate((c) => window.editorToolbarQA.configure(c), {
            id: device.id,
            width: device.panel,
            locale,
          })
          await page
            .getByTestId("studio-question-library-button")
            .waitFor({ state: "visible", timeout: 5000 })
          await page.evaluate(() => document.fonts.ready)
          const label = [variant, device.id, locale].join("-"),
            entry = { label, variant, device: device.id, locale, failures: [] }
          entry.observation = await observe(page)

          if (entry.observation.document.width > device.width + 1) {
            entry.failures.push("Horizontal document overflow")
          }

          for (const button of entry.observation.buttons) {
            if (
              !button.textRects.length &&
              button.testId !== "studio-question-more-actions"
            ) {
              entry.failures.push(`${button.testId}: label not painted`)
            }

            if (
              button.textRects.some(
                (r) =>
                  r.x < button.rect.x - 1 ||
                  r.right > button.rect.right + 1 ||
                  r.y < button.rect.y - 1 ||
                  r.bottom > button.rect.bottom + 1,
              )
            ) {
              entry.failures.push(
                `${button.testId}: painted label outside button bounds`,
              )
            }

            if (variant === "after" && button.rect.height < 43.5) {
              entry.failures.push(`${button.testId}: target below 44px`)
            }
          }

          if (!entry.observation.rubikLoaded) {
            entry.failures.push("Rubik font not ready")
          }

          entry.screenshot = await shot(page, label)

          if (device.id === "narrow-sidebar") {
            const more = page.getByTestId("studio-question-more-actions")
            await more.click()
            const menu = page.getByTestId("studio-question-shuffle-menu-item")
            await menu.waitFor({ state: "visible", timeout: 4000 })
            entry.moreMenu = {
              opened: true,
              label: await menu.innerText(),
              rect: await menu.boundingBox(),
              ordinaryClick: true,
            }
            entry.menuScreenshot = await shot(page, `${label}-more-menu`)
            await page.keyboard.press("Escape")
            await menu.waitFor({ state: "hidden", timeout: 4000 })
            entry.moreMenu.focusReturned = await more.evaluate(
              (e) => e === document.activeElement,
            )
            const [chooser] = await Promise.all([
              page.waitForEvent("filechooser", { timeout: 4000 }),
              page.getByTestId("studio-question-import-button").click(),
            ])
            entry.filePicker = {
              opened: true,
              multiple: chooser.isMultiple(),
              accept: await chooser.element().getAttribute("accept"),
              fileChosen: false,
              ordinaryClick: true,
            }
          }

          report.cases.push(entry)
          console.log(
            JSON.stringify({ event: "case", label, failures: entry.failures }),
          )
        }
      } finally {
        await context.close()
      }
    }
  }
  for (const [file, digest] of inputPins) {
    assert.equal(
      hash(await fs.readFile(file)),
      digest,
      `Compiled input changed: ${file}`,
    )
  }
  report.inputHashesReverified = inputPins.size
  report.sourceUnchanged =
    git(["rev-parse", "HEAD"]) === expectedSha &&
    git(["status", "--porcelain", "--untracked-files=no"]) === ""
  report.candidateFailures = report.cases
    .filter((x) => x.variant === "after")
    .flatMap((x) => x.failures.map((f) => ({ case: x.label, message: f })))
} finally {
  await browser?.close()

  if (server) {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  }

  report.closed = true
  await save("REPORT.json", report)
}

console.log(
  JSON.stringify({
    cases: report.cases.length,
    screenshots: report.screenshots.length,
    errors: report.errors.length,
    blocked: report.blocked.length,
    candidateFailures: report.candidateFailures?.length ?? null,
    sourceUnchanged: report.sourceUnchanged,
  }),
)

if (
  report.errors.length ||
  report.blocked.length ||
  report.candidateFailures?.length
) {
  process.exitCode = 1
}
