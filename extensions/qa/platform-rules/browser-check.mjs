/** Paint every registered native theme and measure the shared answer rules. */
import { createServer } from "node:http"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, webkit } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../../..")
const out = process.env.QA_OUT
if (!out) {
  throw new Error("Set QA_OUT to an evidence directory outside the repository")
}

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
    "@razzia/socket": path.join(root, "packages/socket/src"),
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
const publicRoot = path.join(root, "packages/web/public")
const types = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  if (pathname === "/") {
    response.writeHead(200, { "content-type": "text/html" })
    response.end(
      '<html><head><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;background:#111"><div id="root" style="width:100vw;height:100vh;position:relative"></div><script type="module" src="/fixture.mjs"></script></body></html>',
    )

    return
  }

  const generated = pathname.startsWith("/fixture.")
  const base = generated ? out : publicRoot
  const file = path.resolve(base, decodeURIComponent(pathname).slice(1))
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
const texts = {
  short: ["Yes", "No", "Maybe", "Never"],
  mixed: [
    "Rome",
    "The very first surprise birthday party in the garden",
    "Extraordinarily",
    "Two words",
  ],
  hebrew: ["כן", "מסיבת ההפתעה הראשונה בגינה של סבתא", "אולי", "לא בטוח"],
  five: ["Red", "Blue", "Green", "A longer yellow answer", "Purple"],
}
const layouts = [
  { layout: "text" },
  { layout: "image", imageAnswers: true },
  { layout: "photo", photo: true },
]
const engine = process.env.QA_BROWSER === "webkit" ? webkit : chromium
const only = process.env.QA_THEME?.split(",")
const shots = process.env.QA_SHOTS?.split(",") ?? []
const rows = []
const errors = []
const launch = async () => {
  const browser = await engine.launch(
    engine === chromium ? { args: ["--disable-dev-shm-usage"] } : {},
  )
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => Boolean(window.platformRules))

  return { browser, page }
}

async function inspect({ id, version }) {
  const { browser, page } = await launch()
  const measured = []
  try {
    for (const { layout, ...flags } of layouts) {
      for (const [length, titles] of Object.entries(texts)) {
        const row = { theme: id, version, layout, length }
        for (const scene of ["countdown", "survey-results"]) {
          await page.evaluate((next) => window.platformRules.load(next), {
            theme: id,
            version,
            scene,
            titles,
            ...flags,
          })
          row[scene] = await page.evaluate(() => window.platformRules.measure())
          if (shots.includes(`${layout}-${length}`)) {
            await page.screenshot({
              path: path.join(
                out,
                `${id}-${version}-${layout}-${length}-${scene}.jpg`,
              ),
              type: "jpeg",
              quality: 70,
            })
          }
        }
        measured.push(row)
      }
    }
  } finally {
    await browser.close()
  }

  return measured
}

try {
  const first = await launch()
  const catalog = (
    await first.page.evaluate(() => window.platformRules.catalog)
  ).filter(({ id, version }) => !only || only.includes(id) || only.includes(`${id}@${version}`))
  await first.browser.close()
  // One browser per design releases its decoded full-stage artwork.
  for (const theme of catalog) {
    const started = Date.now()
    try {
      rows.push(...(await inspect(theme)))
    } catch (error) {
      console.log(`${theme.id}@${theme.version}: retry after ${String(error).split("\n")[0]}`)
      rows.push(...(await inspect(theme)))
    }
    console.log(`${theme.id}@${theme.version} ${Date.now() - started} ms`)
    await writeFile(path.join(out, "rows.json"), JSON.stringify(rows))
  }
} finally {
  server.close()
}

const failures = []
for (const row of rows) {
  const name = `${row.theme}@${row.version} ${row.layout}/${row.length}`
  const sizes = new Set()
  for (const scene of ["countdown", "survey-results"]) {
    const { answers, glows } = row[scene]
    if (answers.length !== texts[row.length].length) {
      failures.push(`${name} ${scene}: ${answers.length} fitted answers`)
    }

    for (const answer of answers) {
      sizes.add(answer.font)
      if (answer.clipped) {
        failures.push(`${name} ${scene}: clipped "${answer.text}"`)
      }

      if (answer.collisions.length) {
        failures.push(
          `${name} ${scene}: "${answer.text}" overlaps ${answer.collisions.join(", ")}`,
        )
      }
    }

    for (const glow of glows) {
      failures.push(`${name} ${scene}: glow ${glow}`)
    }
  }

  if (sizes.size > 1) {
    failures.push(`${name}: answer sizes ${[...sizes].join(", ")}`)
  }
}

await writeFile(
  path.join(out, "receipt.json"),
  JSON.stringify({ rows, failures, errors }, null, 1),
)
console.log(`${rows.length} cases, ${failures.length} failures, ${errors.length} page errors`)
console.log(failures.slice(0, 60).join("\n"))
process.exitCode = failures.length || errors.length ? 1 : 0
