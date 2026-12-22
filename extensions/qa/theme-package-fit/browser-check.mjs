/**
 * Paint the opening, round and closing screens of the Staff Party and Office
 * theme packages, and fail if any words leave the screen or are cut off.
 *
 * QA_OUT=<folder outside the repository> node qa/theme-package-fit/browser-check.mjs [package@version ...]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"
import { build } from "esbuild"

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
)
const out = process.env.QA_OUT
if (!out) {
  throw new Error("Set QA_OUT to an evidence directory outside the repository")
}

const targets = process.argv.length > 2
  ? process.argv.slice(2)
  : ["staff-party-original@1.2.1", "office-plot-twist-original@1.0.2"]
const packages = path.join(root, "extensions/theme-packages")
const runtime = path.join(
  root,
  "extensions/src/presentation/package-runtime",
)
await mkdir(out, { recursive: true })

const long =
  "The end of term party for every single member of our wonderful school staff and their very patient families"
const titles = {
  short: ["The end of term party", "en"],
  long: [long, "en"],
  hebrew: ["מסיבת סוף השנה של צוות בית הספר", "he"],
  hebrewLong: [
    "מסיבת סוף השנה הגדולה של כל אנשי צוות בית הספר היסודי ובני המשפחות הסבלניות שלהם",
    "he",
  ],
  none: ["", "en"],
}
const film = (key) => ({
  mediaSlots: [{ key: `staff-motion:${key}`, type: "video", fit: "cover" }],
})
const staff = {}
for (const [name, [title, locale]] of Object.entries(titles)) {
  const opening = {
    phase: "opening",
    cardKind: "opening",
    title,
    cardTitle: title,
    locale,
  }
  const subtitle = "See who really knows the staff room best this year"
  staff[`cover-${name}`] = opening
  staff[`cover-${name}-subtitle`] = {
    ...opening,
    scene: { subtitle, description: "Have your phone ready." },
  }
  // The host supplies the film only on a stage at least this wide.
  staff[`film-${name}`] = { ...opening, ...film("opening") }
  staff[`film-${name}-subtitle`] = {
    ...opening,
    ...film("opening"),
    scene: { subtitle },
  }
  if (title) {
    staff[`film-round-${name}`] = {
      ...opening,
      ...film("round"),
      phase: "interlude",
      cardKind: "transition",
      scene: { roundNumber: 2 },
    }
  }
}
const office = Object.fromEntries(
  ["en", "he"].map((locale) => [
    `closing-${locale}`,
    { phase: "closing", cardKind: "closing", title: "Thank you", locale },
  ]),
)
const views = [
  [1280, 720],
  [1366, 768],
  [1920, 1080],
  [1024, 768],
  [844, 390],
  [667, 375],
  [390, 844],
  [360, 640],
  [768, 1024],
]

async function bundle(id, version) {
  const source = path.join(packages, id, version, "theme/src")
  const css = id.startsWith("staff-") ? `import "${source}/style.css"` : ""
  await build({
    absWorkingDir: root,
    nodePaths: [path.join(root, "extensions/node_modules")],
    stdin: {
      resolveDir: path.join(root, "extensions"),
      loader: "tsx",
      contents: `
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import "@fontsource-variable/rubik/index.css"
import Theme from "${source}/entry.tsx"
${css}
import { runtimeSnapshotSchema } from "${root}/extensions/src/core/packages/protocol"
import { ThemeRuntimeBoundary } from "${runtime}/sdk-components"
import { ThemeSDKProvider } from "${runtime}/sdk-context"
const root = createRoot(document.getElementById("root")!)
const no = () => {}
let n = 0
;(window as any).draw = (scene: any) => {
  n++
  const snapshot = runtimeSnapshotSchema.parse({ roomId: "r" + n, questionId: "q" + n, epoch: 1, sequence: 1, role: "spectator", locale: "en", reducedMotion: true, title: "", question: "", answers: [], leaders: [], personalResult: null, serverTime: 1000, deadline: null, remainingMs: 0, paused: true, canAnswer: false, phaseElapsedMs: 9000, labels: { submit: "Submit", waiting: "Wait", results: "Results" }, ...scene })
  const sdk: any = { snapshot, asset: (name: string) => "/asset/${id}/${version}/" + name, submitAnswer: no, submitEstimation: no, requestAudioCue: no, openJoinLink: no, resolveStoryTie: no, reportMediaLayout: no, selectElement: no }
  flushSync(() => root.render(<ThemeSDKProvider key={n} runtime={sdk}><ThemeRuntimeBoundary><Theme {...sdk} /></ThemeRuntimeBoundary></ThemeSDKProvider>))
}`,
    },
    outfile: path.join(out, "build", `${id}@${version}.js`),
    bundle: true,
    format: "esm",
    jsx: "automatic",
    platform: "browser",
    target: "es2022",
    logLevel: "error",
    alias: {
      "@tadazz/theme-sdk": `${runtime}/sdk.tsx`,
      "@razzia/extensions": path.join(root, "extensions/src"),
      "@razzia/common": path.join(root, "packages/common/src"),
      "@razzia/web": path.join(root, "packages/web/src"),
    },
    loader: {
      ".woff2": "dataurl",
      ".webp": "dataurl",
      ".png": "dataurl",
      ".svg": "dataurl",
    },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": "{}",
    },
  })
}

const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
}
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  const [, kind, ...rest] = decodeURIComponent(pathname).split("/")
  if (kind === "page") {
    response.writeHead(200, { "content-type": "text/html" })
    response.end(
      `<!doctype html><link rel="stylesheet" href="/build/${rest[0]}.css"><div id="root"></div><script type="module" src="/build/${rest[0]}.js"></script>`,
    )

    return
  }

  const base = kind === "build" ? path.join(out, "build") : packages
  const file = path.resolve(base, ...rest)
  try {
    if (!file.startsWith(base + path.sep)) {
      throw new Error("outside")
    }

    const body = await readFile(file)
    response.writeHead(200, {
      "content-type": types[path.extname(file)] ?? "application/octet-stream",
    })
    response.end(body)
  } catch {
    response.writeHead(404)
    response.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})

/** Runs in the page: every line of words, against the screen and its boxes. */
function measure() {
  const words = [
    ...document.querySelectorAll(
      ".sp-cover-title, .sp-opening-motion-title, .sp-round-motion-title, .sp-subtitle, .sp-cover-copy > p, .tadazz-outro strong, .tadazz-outro p, .tadazz-outro b, .atelier-music-credit span",
    ),
  ].filter((node) => !node.closest(".sp-sr-only"))
  const stage = document.querySelector(".stage")?.getBoundingClientRect()
  const bottom = stage?.bottom ?? innerHeight
  const problems = []
  for (const node of words) {
    const range = document.createRange()
    range.selectNodeContents(node)
    const box = range.getBoundingClientRect()
    const text = node.textContent.slice(0, 30)
    if (
      box.top < 0 ||
      box.left < 0 ||
      box.right > innerWidth ||
      box.bottom > bottom
    ) {
      problems.push(`off screen: ${text}`)
    }
    // The curtain has a gold fringe, and a projector may trim the edge.
    if (
      node.closest(".atelier-music-credit") &&
      bottom - box.bottom < stage.height * 0.05
    ) {
      problems.push(`too close to the bottom: ${text}`)
    }
    for (
      let parent = node;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      if (
        /auto|scroll|hidden/u.test(getComputedStyle(parent).overflowY) &&
        parent.scrollHeight > parent.clientHeight + 2
      ) {
        problems.push(`cut by its box: ${text}`)
        break
      }
    }
  }
  if (document.documentElement.scrollHeight > innerHeight + 1) {
    problems.push("the page scrolls")
  }

  return { words: words.length, problems }
}

const failures = []
let checked = 0
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] })
try {
  for (const target of targets) {
    const [id, version] = target.split("@")
    await bundle(id, version)
    const scenes = id.startsWith("staff-") ? staff : office
    for (const [width, height] of views) {
      const page = await browser.newPage({ viewport: { width, height } })
      page.on("pageerror", (error) => failures.push(`${target}: ${error}`))
      await page.goto(
        `http://127.0.0.1:${server.address().port}/page/${target}`,
      )
      await page.waitForFunction(() => Boolean(window.draw))
      for (const [name, scene] of Object.entries(scenes)) {
        if (name.startsWith("film-") && width / height < 1.34) {
          continue
        }
        await page.evaluate((next) => window.draw(next), scene)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(120)
        const { words, problems } = await page.evaluate(measure)
        checked++
        const label = `${target} ${width}x${height} ${name}`
        if (!words && name !== "cover-none") {
          problems.push("no words found")
        }
        failures.push(...problems.map((problem) => `${label}: ${problem}`))
        if (process.env.QA_SHOTS) {
          await page.screenshot({
            path: path.join(out, `${label.replaceAll(" ", "-")}.jpg`),
            type: "jpeg",
            quality: 72,
          })
        }
      }
      await page.close()
    }
  }
} finally {
  await browser.close()
  server.close()
}
await writeFile(path.join(out, "failures.json"), JSON.stringify(failures))
console.log(`${checked} screens, ${failures.length} problems`)
for (const failure of failures) {
  console.log(failure)
}
process.exitCode = failures.length ? 1 : 0
