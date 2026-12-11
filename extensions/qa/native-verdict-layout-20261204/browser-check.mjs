import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const colorBaseline = false
const engine = process.env.QA_BROWSER ?? "chromium",
  baseline = process.env.QA_BASELINE === "1",
  phasePrefix = baseline ? "before-" : "after-"
const out = path.join(
  root,
  ".presentation-themes-evidence",
  "native-verdict-layout",
  (colorBaseline ? "before-color-" : phasePrefix) + engine,
)
await mkdir(out, { recursive: true })
await build({
  absWorkingDir: root,
  nodePaths: [path.join(root, "extensions/node_modules")],
  entryPoints: [path.join(here, "fixture.tsx")],
  outfile: path.join(out, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: {
    "@razzia/extensions": path.join(root, "extensions/src"),
    "@razzia/common": path.join(root, "packages/common/src"),
    "@razzia/web": path.join(root, "packages/web/src"),
    zod: path.join(root, "extensions/node_modules/zod/index.js"),
  },
  plugins: [
    {
      name: "inline-css",
      setup(b) {
        b.onResolve({ filter: /\.css\?inline$/ }, (a) => ({
          path: path.resolve(a.resolveDir, a.path.slice(0, -7)),
          namespace: "inline-css",
        }))
        b.onLoad({ filter: /.*/, namespace: "inline-css" }, async (a) => ({
          contents: await readFile(a.path, "utf8"),
          loader: "text",
        }))
      },
    },
  ],
  external: ["/tadazz-show/*", "/fonts/*"],
  loader: {
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
})
const js = await readFile(path.join(out, "fixture.mjs")),
  css = await readFile(path.join(out, "fixture.css")),
  errors = [],
  missing = [],
  checks = [],
  observations = []
const publicRoot = path.join(root, "packages/web/public")
const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://localhost")

  if (u.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" })
    res.end(
      '<html><head><style>.contents{display:contents}</style><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  if (u.pathname === "/fixture.mjs") {
    res.writeHead(200, { "content-type": "text/javascript" })
    res.end(js)

    return
  }

  if (u.pathname === "/fixture.css") {
    res.writeHead(200, { "content-type": "text/css" })
    res.end(css)

    return
  }

  if (u.pathname === "/favicon.ico") {
    res.writeHead(204)
    res.end()

    return
  }

  const f = path.resolve(publicRoot, decodeURIComponent(u.pathname).slice(1))

  if (!f.startsWith(publicRoot + path.sep)) {
    res.writeHead(403)
    res.end()

    return
  }

  try {
    const bytes = await readFile(f)
    res.writeHead(200, {
      "content-type":
        {
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".webp": "image/webp",
          ".woff2": "font/woff2",
        }[path.extname(f)] ?? "application/octet-stream",
    })
    res.end(bytes)
  } catch {
    missing.push(u.pathname)
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => {
  server.listen(0, "127.0.0.1", r)
})
let browser = undefined,
  failure = undefined

try {
  browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "webkit"
      ? { headless: true }
      : {
          headless: true,
          executablePath: "/opt/credit-monitor/browser/chrome",
          args: ["--no-sandbox"],
        },
  )
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  })
  page.on("pageerror", (e) => errors.push(String(e.stack ?? e)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.badgeQA))
  const sample = () => page.evaluate(() => window.badgeQA.sample())
  const call = (method, ...args) =>
    page.evaluate(
      ({ method: fixtureMethod, args: fixtureArgs }) =>
        new Promise((resolve) => {
          resolve(window.badgeQA[fixtureMethod](...fixtureArgs))
        }),
      { method, args },
    )
  const overlaps = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1
  const assertLayout = (s) => {
    assert.equal(s.cards.length, 5)
    assert(s.cards.every((c) => c.source === "razzia"))
    assert.equal(s.overflow, false)
    const [, c] = s.cards
    assert(c.correct)
    assert.equal(c.badgePosition, "absolute")
    assert(["inline-flex", "flex"].includes(c.badgeDisplay))
    assert.equal(c.badgeParent, "DIV")
    for (const [name, b] of Object.entries({
      answer: c.title,
      percentage: c.percentage,
      bar: c.bar,
      number: c.number,
    })) {
      assert(!overlaps(c.badge, b), `verdict badge overlaps ${name}`)
    }
    assert(c.label.width > 0 && c.label.height > 0)
    assert(
      c.label.x >= c.badge.x - 1 &&
        c.label.right <= c.badge.right + 1 &&
        c.label.y >= c.badge.y - 1 &&
        c.label.bottom <= c.badge.bottom + 1,
      "label is clipped",
    )
    assert(
      parseFloat(c.titleSize) >= parseFloat(s.cards[0].titleSize) - 1,
      "winner answer shrinks",
    )
  }
  const before = await call("load", { elapsedMs: 3200, paused: true })
  observations.push({
    test: "first reveal with actual platform Button",
    state: before,
  })

  if (baseline) {
    assert.equal(before.cards[1].badgePosition, "static")
    assert(
      parseFloat(before.cards[1].titleSize) <
        parseFloat(before.cards[0].titleSize),
    )
    checks.push(
      "reproduced in-flow verdict label and shrunken winner text under the native Button wrapper",
    )
    await page.screenshot({ path: path.join(out, "five-answer-before.png") })
  } else {
    assertLayout(before)
    checks.push(
      "five-answer Family first emphasis uses absolute neon pill, readable title and separated percentage/bar",
    )
    await page.screenshot({ path: path.join(out, "five-answer-start.png") })
    for (const [dir, reduced] of [
      ["ltr", false],
      ["rtl", false],
      ["ltr", true],
    ]) {
      let s = await call("load", {
        elapsedMs: 2999,
        paused: true,
        dir,
        reduced,
      })
      assert(
        s.cards.every(
          (c) =>
            !c.correct &&
            c.badgeHidden === "true" &&
            c.badgeVisibility === "hidden",
        ),
      )
      for (const elapsedMs of [3200, 4200, 5000]) {
        s = await call("patch", { elapsedMs })
        assertLayout(s)
        observations.push({
          test: `${dir} ${reduced ? "reduced" : "normal"} at ${elapsedMs}`,
          state: s,
        })
      }
      await page.screenshot({
        path: path.join(
          out,
          `five-answer-${dir}-${reduced ? "reduced" : "normal"}-end.png`,
        ),
      })
      checks.push(
        `${dir} ${
          reduced ? "reduced" : "normal"
        } embargo at 2999 and readable non-overlapping badge at 3200/4200/5000`,
      )
    }
    await call("load", { elapsedMs: 3000, paused: true })
    await call("patch", { paused: false })
    await page.waitForTimeout(350)
    const moving = await sample()
    assertLayout(moving)
    assert.notEqual(moving.cards[1].cardTransform, "none")
    await page.waitForTimeout(1900)
    const settled = await sample()
    assertLayout(settled)
    observations.push({
      test: "natural two-second choreography",
      moving,
      settled,
    })
    checks.push(
      "original two-second enlargement and return complete naturally with one native result clock",
    )
    const survey = await call("load", {
      elapsedMs: 3500,
      paused: true,
      survey: true,
    })
    assert(survey.cards.every((c) => !c.correct))
    assert.equal(survey.cards[1].badgePosition, "absolute")
    assert(survey.cards[1].labelText.includes("Audience"))
    checks.push("survey exposes audience favourite without correctness")
    await call("unmount")
    assert.equal(
      await page.evaluate(
        () =>
          document.getAnimations().filter((a) => a.playState === "running")
            .length,
      ),
      0,
    )
    checks.push("unmount leaves no running animation")
  }

  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  checks.push("zero JavaScript errors and missing assets")
} catch (e) {
  failure = String(e.stack ?? e)
} finally {
  await browser?.close()
  await new Promise((r) => {
    server.close(r)
  })
}

const sourcePaths = [
  "extensions/src/presentation/tadazz-v4/tadazz-v4.css",
  "extensions/src/presentation/family-mixup/family-mixup.css",
  "packages/web/src/components/Button.tsx",
  "extensions/src/presentation/platform-controls.tsx",
  "extensions/src/presentation/package-runtime/use-package-reveal.ts",
  "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
  "extensions/src/presentation/tadazz-v4/motion.ts",
]
const sourceHashes = Object.fromEntries(
  await Promise.all(
    sourcePaths.map(async (p) => [
      p,
      createHash("sha256")
        .update(await readFile(path.join(root, p)))
        .digest("hex"),
    ]),
  ),
)
const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  engine,
  baseline,
  colorBaseline,
  head: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  sourceHashes,
  fixtureSha256: createHash("sha256").update(js).digest("hex"),
  checks,
  observations,
  errors,
  missing,
  failure,
}
await writeFile(
  path.join(out, "receipt.json"),
  JSON.stringify(receipt, null, 2),
)
console.log(
  JSON.stringify({
    engine,
    baseline,
    status: receipt.status,
    checks: checks.length,
    failure,
  }),
)

if (failure) {
  process.exitCode = 1
}
