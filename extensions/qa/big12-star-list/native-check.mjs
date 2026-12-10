import assert from "node:assert/strict"
import path from "node:path"
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFile, writeFile, mkdir, stat } from "node:fs/promises"
import { createServer } from "node:http"

const [
  sourceRoot,
  dependencyRequireFrom,
  dependencyNodePath,
  publicFallbackRoot,
  componentsInput,
  output,
  mode,
  fixtureInput,
  bindingInput,
] = process.argv.slice(2)
for (const value of [
  sourceRoot,
  dependencyRequireFrom,
  dependencyNodePath,
  publicFallbackRoot,
  componentsInput,
  output,
  fixtureInput,
  bindingInput,
])
  assert(path.isAbsolute(value))
assert(["before", "candidate"].includes(mode))
const require = createRequire(dependencyRequireFrom)
const { build } = require("esbuild")
const { chromium, webkit } = require("@playwright/test")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const componentsPath = path.join(
  sourceRoot,
  "extensions/src/presentation/tadazz-v4/components.tsx",
)
const componentsBytes = await readFile(componentsInput)
const binding = JSON.parse(await readFile(bindingInput, "utf8"))
const publicAssets = new Map(
  binding.publicAssets.map((asset) => [asset.path, asset]),
)
await mkdir(output, { recursive: false })
const report = {
  schemaVersion: 1,
  status: "INCOMPLETE",
  mode,
  startedAt: new Date().toISOString(),
  scope:
    "Actual React Stage/registry/controller component evidence with explicitly synthetic fixture teams. No joined players, customer content, full application, physical device, deployment or independent visual acceptance.",
  sourceProjection: {
    logicalPath: componentsPath,
    input: componentsInput,
    sha256: hash(componentsBytes),
  },
  cases: [],
  errors: [],
  requestsFailed: [],
  assetRequests: [],
  screenshotFiles: [],
  videos: [],
  browserVersions: [],
  syntheticComponentData: true,
  joinedParticipants: false,
  independentVisualAcceptance: false,
  physicalDeviceTest: false,
}
const save = (name, value) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
  })
let browser, server, activePage, activeIdentity, sourceInputs
const devices = [
  ["projector", { width: 1920, height: 1080 }, { width: 1920, height: 1080 }],
  ["tablet", { width: 820, height: 1180 }, { width: 806, height: 453.375 }],
  ["phone", { width: 390, height: 844 }, { width: 376, height: 211.5 }],
]
const frame = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((image) => image.decode()))
  })
  await frame(page)
}
async function shot(page, label) {
  const file = label + ".png"
  const bytes = await page.screenshot({
    path: path.join(output, file),
    fullPage: false,
    timeout: 3000,
  })
  report.screenshotFiles.push({
    file,
    bytes: bytes.length,
    sha256: hash(bytes),
    identity: activeIdentity,
  })
}
async function observe(page) {
  return page.evaluate(() => {
    const box = (node) => {
      if (!node) return null
      const r = node.getBoundingClientRect(),
        s = getComputedStyle(node)
      return {
        x: r.x,
        y: r.y,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        direction: s.direction,
        color: s.color,
        background: s.background,
        fontSize: parseFloat(s.fontSize),
        textShadow: s.textShadow,
        opacity: Number(s.opacity),
        display: s.display,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
        text: node.textContent?.trim() ?? "",
      }
    }
    const text = (node) => {
      if (!node) return null
      const range = document.createRange()
      range.selectNodeContents(node)
      return {
        ...box(node),
        glyphs: [...range.getClientRects()]
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({
            x: r.x,
            y: r.y,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          })),
      }
    }
    const stage = document.querySelector(".tzv4-stage")
    const board = stage?.querySelector(
      "[data-testid=tadazz-leaderboard-screen]",
    )
    const art = stage?.querySelector("[data-big12-star-list-art] img")
    const ribbon = stage?.querySelector("[data-big12-star-list-ribbon]")
    const ribbonImage = ribbon?.querySelector("img")
    const ribbonBox = ribbonImage?.getBoundingClientRect()
    // Independently measured opaque face of the pinned PNG, not the CSS box.
    const ribbonTitleFace = ribbonBox
      ? {
          x: ribbonBox.x + (ribbonBox.width * 330) / 2163,
          y: ribbonBox.y + (ribbonBox.height * 215) / 727,
          right: ribbonBox.x + (ribbonBox.width * 1830) / 2163,
          bottom: ribbonBox.y + (ribbonBox.height * 430) / 727,
        }
      : null
    let alpha = null
    if (art instanceof HTMLImageElement && art.complete && art.naturalWidth) {
      const canvas = document.createElement("canvas")
      canvas.width = art.naturalWidth
      canvas.height = art.naturalHeight
      const ctx = canvas.getContext("2d", { willReadFrequently: true })
      ctx.drawImage(art, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let x0 = canvas.width,
        y0 = canvas.height,
        x1 = -1,
        y1 = -1
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++)
          if (pixels[(y * canvas.width + x) * 4 + 3] >= 8) {
            x0 = Math.min(x0, x)
            x1 = Math.max(x1, x)
            y0 = Math.min(y0, y)
            y1 = Math.max(y1, y)
          }
      const b = art.getBoundingClientRect(),
        fit = Math.min(b.width / canvas.width, b.height / canvas.height)
      const left = b.x + (b.width - canvas.width * fit) / 2,
        top = b.y + (b.height - canvas.height * fit) / 2
      alpha = {
        threshold: 8,
        x: left + x0 * fit,
        y: top + y0 * fit,
        right: left + (x1 + 1) * fit,
        bottom: top + (y1 + 1) * fit,
      }
    }
    return {
      native: window.big12QA.sample(),
      viewport: { width: innerWidth, height: innerHeight },
      stage: box(stage),
      frame: box(document.getElementById("root")),
      scale: stage ? stage.getBoundingClientRect().width / 1920 : null,
      heading: text(board?.querySelector(".leader-head h2")),
      headingCount: board?.querySelectorAll(".leader-head h2").length ?? 0,
      ribbon: box(ribbon),
      ribbonTitleFace,
      ribbonVersion: ribbon?.getAttribute("data-big12-star-list-ribbon"),
      ribbonImage:
        ribbonImage instanceof HTMLImageElement
          ? {
              src: ribbonImage.getAttribute("src"),
              complete: ribbonImage.complete,
              naturalWidth: ribbonImage.naturalWidth,
              naturalHeight: ribbonImage.naturalHeight,
              alt: ribbonImage.alt,
              decorative: ribbon?.getAttribute("aria-hidden") === "true",
            }
          : null,
      art: box(art),
      alpha,
      image:
        art instanceof HTMLImageElement
          ? {
              src: art.getAttribute("src"),
              complete: art.complete,
              naturalWidth: art.naturalWidth,
              naturalHeight: art.naturalHeight,
            }
          : null,
      rows: [...(board?.querySelectorAll(".team-row") ?? [])].map((row) => ({
        row: box(row),
        name: text(
          row.querySelector(".team-name span") ??
            row.querySelector(".team-name"),
        ),
        nameFrame: box(row.querySelector(".team-name")),
        score: text(row.querySelector(".tz-rolling-score")),
        scoreFrame: box(row.querySelector(".team-score")),
        points: text(row.querySelector(".team-score small")),
        rank: text(row.querySelector(".team-rank")),
        place: row.getAttribute("data-place"),
      })),
      backgrounds: [
        ...document.querySelectorAll(
          "[data-testid=tadazz-backdrop], [data-testid=tadazz-backdrop] *",
        ),
      ].map(box),
      rubikLoaded: document.fonts.check(
        '700 16px "Rubik Variable"',
        "שלום Star",
      ),
    }
  })
}
const inside = (a, b, t = 1) =>
  a &&
  b &&
  a.x >= b.x - t &&
  a.y >= b.y - t &&
  a.right <= b.right + t &&
  a.bottom <= b.bottom + t
const overlap = (a, b, t = 1) =>
  a &&
  b &&
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > t &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > t
async function staticCase(page, engine, label, viewport, surface, config = {}) {
  const entry = {
    label: engine + "-" + label,
    mode,
    viewport,
    surface,
    config,
    failures: [],
    syntheticComponentData: true,
  }
  activeIdentity = entry.label
  const check = (ok, message) => {
    if (!ok) entry.failures.push(message)
  }
  try {
    await page.setViewportSize(viewport)
    await page.evaluate((config) => window.big12QA.load(config), {
      reduced: true,
      ...config,
      surface,
    })
    await settle(page)
    const actual = await observe(page)
    entry.observation = actual
    const guard = config.guard ?? "default"
    const expectedArt =
      mode === "candidate" &&
      !config.podium &&
      (config.count ?? 5) > 0 &&
      ["default", "inherited", "typography", "absolute"].includes(guard)
    check(actual.native.errors.length === 0, "native fixture/controller errors")
    check(
      actual.native.route.syntheticComponentData === true &&
        actual.native.route.joinedParticipants === false,
      "fixture boundary remains explicit",
    )
    check(
      Boolean(actual.art) === expectedArt,
      "decorative ownership matches effective native theme",
    )
    check(
      Boolean(actual.ribbon) === expectedArt,
      "ribbon ownership follows the same effective native theme guards",
    )
    check(
      actual.rows.length === (config.podium ? 3 : (config.count ?? 5)),
      "native row count",
    )
    check(
      actual.stage?.direction === (config.locale === "he" ? "rtl" : "ltr"),
      "real stage direction",
    )
    check(actual.rubikLoaded, "native Rubik font loaded")
    check(
      inside(actual.stage, actual.frame, 2),
      "stage fits actual fixture surface",
    )
    if (expectedArt) {
      check(
        actual.ribbonVersion === "1.3.0" &&
          actual.ribbonImage?.complete &&
          actual.ribbonImage?.naturalWidth === 2163 &&
          actual.ribbonImage?.naturalHeight === 727 &&
          actual.ribbonImage?.src ===
            "/tadazz-show/celebrations/the-big-12/1.3.0/star-list-ribbon.png",
        "exact original-derived ribbon version, URL and decoded dimensions",
      )
      check(
        actual.ribbonImage?.decorative && actual.ribbonImage?.alt === "",
        "blank ribbon stays decorative; live heading supplies the accessible title",
      )
      check(
        actual.headingCount === 1 &&
          actual.heading?.text === actual.native.route.sourceTitle,
        "one real native editable heading retains the actual supplied title",
      )
      check(
        inside(actual.ribbon, actual.stage, 1),
        "visible alpha-content ribbon fits the native stage",
      )
      check(
        actual.heading?.glyphs.length > 0 &&
          actual.heading.glyphs.every((glyph) =>
            inside(glyph, actual.ribbonTitleFace, 1),
          ),
        "native title glyphs fit the measured opaque ribbon face, not PNG padding",
      )
      check(
        actual.heading?.fontSize * actual.scale >= 11.8,
        "native heading keeps an effective 12px text floor",
      )
      check(
        actual.image?.complete &&
          actual.image?.naturalWidth === 1180 &&
          actual.image?.naturalHeight === 1333,
        "derived original prop decoded at exact dimensions",
      )
      check(
        actual.image?.src ===
          "/tadazz-show/celebrations/the-big-12/1.2.0/star-list-trophy.png",
        "exact runtime prop URL",
      )
      check(
        actual.heading?.textShadow === "none",
        "title has no inherited glow",
      )
      check(
        actual.heading?.color ===
          (guard === "typography" ? "rgb(119, 34, 79)" : "rgb(99, 36, 69)"),
        "native authored/default title ink retained",
      )
      check(
        actual.native.animations.every(
          (a) => a.name !== "big12-star-list-glint",
        ),
        "real reduced-motion option removes decorative glint",
      )
      for (let i = 0; i < actual.rows.length; i++) {
        const row = actual.rows[i],
          source = actual.native.route.sourceTeams[i]
        check(row.name?.text === source.name, "unchanged synthetic name " + i)
        check(
          Number(row.score?.text.replaceAll(",", "")) === source.score,
          "native final score " + i,
        )
        check(row.place === String(i + 1), "native rank " + i)
        check(
          row.nameFrame?.direction === (config.locale === "he" ? "rtl" : "ltr"),
          "name direction inside fixed physical row " + i,
        )
        check(
          row.row?.direction === "ltr" && row.scoreFrame?.direction === "ltr",
          "rank/name/score physical columns and digits " + i,
        )
        check(
          inside(row.row, actual.stage, 1),
          "row stays inside native stage " + i,
        )
        check(
          !overlap(row.row, actual.alpha),
          "visible trophy does not overlap row " + i,
        )
        check(
          !overlap(row.row, actual.ribbon),
          "visible ribbon does not overlap native plaque " + i,
        )
        check(
          !overlap(row.rank, row.nameFrame) &&
            !overlap(row.nameFrame, row.scoreFrame),
          "rank/name/score boxes do not overlap " + i,
        )
        check(
          !overlap(actual.heading, row.row),
          "native heading does not overlap row " + i,
        )
        for (const part of ["name", "score", "points", "rank"]) {
          const item = row[part]
          check(
            item?.textShadow === "none",
            "no inherited text glow " + i + "/" + part,
          )
          check(
            item?.glyphs.every((g) => inside(g, row.row, 1.5)),
            "visible glyphs remain inside plaque " + i + "/" + part,
          )
          if (part === "name" || part === "score" || part === "rank")
            check(
              item?.fontSize * actual.scale >= 11.8,
              "effective 12px text floor " + i + "/" + part,
            )
          if (part === "points")
            check(
              item?.fontSize * actual.scale >= 9.8,
              "effective 10px secondary points floor " + i,
            )
        }
      }
    }
    if (guard === "fill")
      check(
        JSON.stringify(actual.backgrounds).includes("rgb(32, 48, 64)"),
        "authored fill remains visible",
      )
    if (guard === "media")
      check(
        JSON.stringify(actual.backgrounds).includes("star-list-trophy.png"),
        "authored native media source remains visible",
      )
    if (guard === "typography")
      check(
        actual.heading?.fontSize === 72,
        "native authored title size precedence",
      )
    await shot(page, entry.label)
  } catch (error) {
    entry.failures.push(String(error?.stack ?? error))
    await shot(page, entry.label + "-failure").catch(() => {})
  }
  entry.status = entry.failures.length ? "FAIL" : "PASS"
  report.cases.push(entry)
}
async function motionCase(launcher, engine, origin) {
  const context = await launcher.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: {
      dir: path.join(output, "video-" + engine),
      size: { width: 960, height: 600 },
    },
  })
  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(5000)
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
      return route.continue()
    report.requestsFailed.push({
      url: route.request().url(),
      message: "External request outside isolated component origin",
    })
    return route.abort()
  })
  page.on("pageerror", (error) =>
    report.errors.push({ engine, message: error.message }),
  )
  const entry = {
    label: engine + "-native-motion",
    mode,
    failures: [],
    syntheticComponentData: true,
  }
  activeIdentity = entry.label
  const check = (ok, message) => {
    if (!ok) entry.failures.push(message)
  }
  try {
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.big12QA))
    await page.evaluate(() =>
      window.big12QA.load({
        reduced: false,
        locale: "en",
        surface: { width: 1426, height: 802.125 },
      }),
    )
    await page.waitForFunction(
      () => {
        const source = window.big12QA.sample().route.sourceTeams
        return [...document.querySelectorAll(".tz-rolling-score")].some(
          (node, index) => {
            const value = Number(node.textContent?.replaceAll(",", ""))
            return value > 0 && value < source[index].score
          },
        )
      },
      undefined,
      { timeout: 2200 },
    )
    const initial = await observe(page)
    entry.initial = initial
    const numeric = initial.rows.map((r) =>
      Number(r.score?.text.replaceAll(",", "")),
    )
    check(
      numeric.some(
        (v, i) => v > 0 && v < initial.native.route.sourceTeams[i].score,
      ),
      "actual native scores visibly roll",
    )
    const ranks = initial.native.animations.filter((a) =>
      String(a.target).includes("team-row"),
    )
    const delays = ranks.map((a) => a.timing?.delay)
    check(
      ranks.length === 5 &&
        delays.every(Number.isFinite) &&
        delays.every((d, i) => i === 0 || d < delays[i - 1]),
      "native fifth-to-first rank reveal order",
    )
    await page.waitForFunction(
      () => {
        const glint = window.big12QA
          .sample()
          .animations.find(
            (animation) => animation.name === "big12-star-list-glint",
          )
        const time =
          typeof glint?.currentTime === "number" ? glint.currentTime % 6000 : -1
        return time >= 4680 && time < 5250
      },
      undefined,
      { timeout: 6500 },
    )
    await page.evaluate(() => window.big12QA.pause())
    const pausedStart = await page.evaluate(() => window.big12QA.sample())
    await page.waitForTimeout(250)
    const pausedEnd = await page.evaluate(() => window.big12QA.sample())
    const glint = (s) =>
      s.animations.find((a) => a.name === "big12-star-list-glint")
    entry.pause = { start: pausedStart, end: pausedEnd }
    check(
      glint(pausedStart)?.playState === "paused" &&
        glint(pausedEnd)?.playState === "paused",
      "real controller pauses CSS glint",
    )
    check(
      Math.abs(
        (glint(pausedEnd)?.currentTime ?? -100) -
          (glint(pausedStart)?.currentTime ?? 0),
      ) <= 5,
      "pause retains exact glint clock",
    )
    await shot(page, entry.label + "-paused")
    await page.evaluate(() => window.big12QA.resume())
    await page.waitForTimeout(180)
    const resumed = await page.evaluate(() => window.big12QA.sample())
    entry.resumed = resumed
    check(
      (glint(resumed)?.currentTime ?? 0) >
        (glint(pausedEnd)?.currentTime ?? 0) + 60,
      "real resume advances the original glint",
    )
    await page.evaluate(() => window.big12QA.replay())
    await page.waitForTimeout(90)
    const replay = await page.evaluate(() => window.big12QA.sample())
    entry.replay = replay
    check(
      replay.propIdentity !== pausedStart.propIdentity,
      "native replay remounts actual scene content",
    )
    check(
      replay.ribbonIdentity != null &&
        replay.ribbonIdentity !== pausedStart.ribbonIdentity,
      "native replay remounts the exact decorative ribbon with the real heading",
    )
    check(
      (glint(replay)?.currentTime ?? Infinity) < 600,
      "native replay restarts glint clock",
    )
    await shot(page, entry.label + "-replay")
    await page.evaluate(() => window.big12QA.finish())
    await frame(page)
    await settle(page)
    const terminal = await observe(page)
    entry.terminal = terminal
    check(
      terminal.ribbonVersion === "1.3.0" &&
        terminal.ribbonImage?.complete &&
        terminal.ribbonImage?.naturalWidth === 2163 &&
        terminal.heading?.text === terminal.native.route.sourceTitle,
      "terminal native scene retains decoded ribbon and live title",
    )
    check(
      terminal.rows.every((r) => r.row.opacity >= 0.99),
      "all native rows remain visible",
    )
    await shot(page, entry.label + "-terminal")
  } catch (error) {
    entry.failures.push(String(error?.stack ?? error))
    await shot(page, entry.label + "-failure").catch(() => {})
  } finally {
    const video = page.video()
    await context.close()
    if (video) {
      const file = await video.path(),
        bytes = await readFile(file)
      report.videos.push({
        file,
        sha256: hash(bytes),
        bytes: bytes.length,
        label: entry.label,
      })
    }
  }
  entry.status = entry.failures.length ? "FAIL" : "PASS"
  report.cases.push(entry)
}
try {
  const bundle = await build({
    absWorkingDir: sourceRoot,
    nodePaths: [dependencyNodePath],
    entryPoints: [fixtureInput],
    outfile: path.join(output, "fixture.mjs"),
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
        name: "exact-big12-components-projection",
        setup(builder) {
          builder.onLoad({ filter: /components\.tsx$/ }, (args) =>
            args.path === componentsPath
              ? {
                  contents: componentsBytes.toString("utf8"),
                  loader: "tsx",
                  resolveDir: path.dirname(componentsPath),
                }
              : undefined,
          )
          builder.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.slice(0, -7)),
            namespace: "inline-css",
          }))
          builder.onLoad(
            { filter: /.*/, namespace: "inline-css" },
            async (args) => ({
              contents: await readFile(args.path, "utf8"),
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
  sourceInputs = []
  for (const key of Object.keys(bundle.metafile.inputs)) {
    const logicalPath = key.startsWith("inline-css:")
      ? key.slice("inline-css:".length)
      : path.resolve(sourceRoot, key)
    const filename =
      logicalPath === componentsPath ? componentsInput : logicalPath
    const bytes = await readFile(filename)
    sourceInputs.push({
      path: filename,
      logicalPath,
      bytes: bytes.length,
      sha256: hash(bytes),
    })
  }
  await save("BUILD_INPUTS.json", sourceInputs)
  await save("BUILD_METAFILE.json", bundle.metafile)
  const script = await readFile(path.join(output, "fixture.mjs")),
    stylesheet = await readFile(path.join(output, "fixture.css"))
  const publicRoot = path.join(sourceRoot, "packages/web/public")
  const types = {
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  }
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost")
      if (url.pathname === "/") {
        response.writeHead(200, { "content-type": "text/html" })
        response.end(
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh"><aside style="position:fixed;bottom:3px;left:4px;z-index:9999;background:#fff;color:#222;font:11px sans-serif;padding:3px">Synthetic component teams — no joined players</aside><div id="root" data-synthetic-component-data="true" style="position:relative;width:100vw;height:100vh;overflow:hidden;flex:none"></div><script type="module" src="/fixture.mjs"></script></body></html>',
        )
      } else if (
        url.pathname === "/fixture.mjs" ||
        url.pathname === "/fixture.css"
      ) {
        response.writeHead(200, {
          "content-type": types[path.extname(url.pathname)],
        })
        response.end(url.pathname === "/fixture.mjs" ? script : stylesheet)
      } else if (url.pathname === "/favicon.ico") {
        response.writeHead(204)
        response.end()
      } else {
        let filename = path.resolve(
          publicRoot,
          decodeURIComponent(url.pathname).slice(1),
        )
        assert(
          filename.startsWith(publicRoot + path.sep),
          "Asset path outside authorized fixture root",
        )
        try {
          await stat(filename)
        } catch {
          filename = path.resolve(
            publicFallbackRoot,
            decodeURIComponent(url.pathname).slice(1),
          )
          assert(
            filename.startsWith(publicFallbackRoot + path.sep),
            "Asset path outside retained asset fallback",
          )
        }
        const permitted = publicAssets.get(filename)
        assert(
          permitted && permitted.url === url.pathname,
          "Asset is outside the exact bound native fixture set",
        )
        const bytes = await readFile(filename)
        assert(
          hash(bytes) === permitted.sha256 && bytes.length === permitted.bytes,
          "Bound public asset changed",
        )
        report.assetRequests.push({
          url: url.pathname,
          path: filename,
          bytes: bytes.length,
          sha256: hash(bytes),
        })
        response.writeHead(200, {
          "content-type":
            types[path.extname(filename)] ?? "application/octet-stream",
        })
        response.end(bytes)
      }
    } catch (error) {
      report.requestsFailed.push({ url: request.url, message: error.message })
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  report.port = server.address().port
  const origin = "http://127.0.0.1:" + report.port

  for (const [engine, launcher] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    browser = await launcher.launch({ headless: true })
    report.browserVersions.push({ engine, version: browser.version() })
    const context = await browser.newContext()
    const page = await context.newPage()
    activePage = page
    page.setDefaultTimeout(5000)
    page.setDefaultNavigationTimeout(10000)
    page.on("pageerror", (error) =>
      report.errors.push({ engine, message: error.message }),
    )
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
        return route.continue()
      report.requestsFailed.push({
        url: route.request().url(),
        message: "External request outside isolated component origin",
      })
      return route.abort()
    })
    await page.goto(origin, { waitUntil: "load" })
    await page.waitForFunction(() => Boolean(window.big12QA))
    for (const locale of ["en", "he"])
      for (const [name, viewport, surface] of devices)
        await staticCase(page, engine, locale + "-" + name, viewport, surface, {
          locale,
        })
    if (mode === "candidate") {
      for (const [locale, title] of [
        ["en", "OUR STAR LIST"],
        ["he", "כוכבות האירוע"],
      ])
        await staticCase(
          page,
          engine,
          locale + "-editable-title-phone",
          devices[2][1],
          devices[2][2],
          { locale, title },
        )
      for (const guard of [
        "typography",
        "inherited",
        "absolute",
        "fill",
        "media",
        "layout",
        "other",
      ])
        await staticCase(
          page,
          engine,
          "guard-" + guard,
          devices[0][1],
          devices[0][2],
          { locale: "en", guard },
        )
      await staticCase(
        page,
        engine,
        "one-entry",
        devices[2][1],
        devices[2][2],
        { locale: "he", count: 1 },
      )
      await staticCase(
        page,
        engine,
        "separate-podium",
        devices[0][1],
        devices[0][2],
        { locale: "en", podium: true },
      )
    }
    await page.evaluate(() => window.big12QA.unmount())
    await context.close()
    if (mode === "candidate") await motionCase(browser, engine, origin)
    await browser.close()
    browser = null
  }
  const propRequests = report.assetRequests.filter((x) =>
    x.url.endsWith("/1.2.0/star-list-trophy.png"),
  )
  if (mode === "candidate")
    assert(
      propRequests.length > 0 &&
        propRequests.every(
          (x) =>
            x.sha256 ===
            "eff7814d4dcd4fe7c1de4ca7da2d4d12b6083a5122977bb5f1907a724ee4714b",
        ),
      "actual served original-derived asset identity",
    )
  const ribbonRequests = report.assetRequests.filter((x) =>
    x.url.endsWith("/1.3.0/star-list-ribbon.png"),
  )
  if (mode === "candidate")
    assert(
      ribbonRequests.length > 0 &&
        ribbonRequests.every(
          (x) =>
            x.sha256 ===
              "cb0d3108fa0ad25e291949d4a4b2987ce71cbb039bfc5188b3043f03cdd21b8b" &&
            x.bytes === 1161139,
        ),
      "actual served original-derived blank ribbon identity",
    )
  report.status =
    report.errors.length ||
    report.requestsFailed.length ||
    report.cases.some((x) => x.status !== "PASS")
      ? "FAIL"
      : "PASS"
} catch (error) {
  report.status = "FAIL"
  report.errors.push({ fatal: String(error?.stack ?? error) })
  if (activePage) await shot(activePage, "fatal-native-state").catch(() => {})
} finally {
  if (browser) await browser.close().catch(() => {})
  if (server) await new Promise((resolve) => server.close(resolve))
  report.finishedAt = new Date().toISOString()
  await save("NATIVE_REPORT.json", report)
  console.log(
    JSON.stringify({
      status: report.status,
      mode,
      cases: report.cases.length,
      screenshots: report.screenshotFiles.length,
      videos: report.videos.length,
      failures: report.cases
        .filter((x) => x.status === "FAIL")
        .map((x) => ({ label: x.label, failures: x.failures })),
      errors: report.errors,
    }),
  )
  process.exitCode = report.status === "PASS" ? 0 : 1
}
