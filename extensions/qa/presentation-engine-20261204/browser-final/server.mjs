import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { existsSync, appendFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { build } from "esbuild"

const here = path.dirname(fileURLToPath(import.meta.url))
const source = process.env.SOURCE_ROOT || "/mnt/development/projects/tadazz-wave6-integration-20261204-44c78323"
const site = process.env.SITE_ROOT || "/mnt/development/projects/tadazz-wave6-assets-20261204-44c78323/site"
const revision = process.env.SOURCE_REVISION || "6aea3009f019180069131b42bc3530f964d6dec8"
const runtime = process.env.RUNTIME_ROOT || path.join(source, "extensions/dist/application-preview")
const hash = value => createHash("sha256").update(value).digest("hex")
assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: source, encoding: "utf8" }).trim(), revision)
const pinFile = path.join(source, "extensions/src/core/show-library/application-preview-build.json")
const pin = JSON.parse(await readFile(pinFile, "utf8"))
assert.equal(pin.available, true)
const runtimes = new Map()
for (const item of pin.files) {
  assert(["renderer.mjs", "renderer.css"].includes(item.name))
  const file = path.join(runtime, item.name), bytes = await readFile(file)
  assert.equal(bytes.length, item.bytes); assert.equal(hash(bytes), item.sha256)
  runtimes.set(`/api/extensions/preview/public-runtime/${item.sha256}/${item.name}`, file)
}
const aliases = {
  "zod": path.join(source, "extensions/node_modules/zod/index.js"),
  "@qa-source": path.join(source, "extensions/src"),
  "@razzia/extensions": path.join(source, "extensions/src"),
  "@razzia/web": path.join(source, "packages/web/src"),
  "@razzia/common": path.join(source, "packages/common/src"),
  "@razzia/socket": path.join(source, "packages/socket/src"),
}
const browserBuild = await build({
  entryPoints: [path.join(here, "fixture.ts")], outfile: path.join(here, "fixture.js"),
  bundle: true, format: "esm", platform: "browser", target: "es2022", jsx: "automatic", metafile: true,
  alias: aliases,
  loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl", ".webp": "dataurl", ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": '{"DEV":false,"PROD":true}' },
})
await writeFile(path.join(here, "metafile.json"), JSON.stringify(browserBuild.metafile, null, 2))
await build({
  entryPoints: [path.join(here, "public-export.ts")], outfile: path.join(here, "public-export.cjs"),
  bundle: true, format: "cjs", platform: "node", target: "node22", alias: aliases,
})
const publicValues = JSON.parse(execFileSync("node", [path.join(here, "public-export.cjs")], { maxBuffer: 10_000_000, encoding: "utf8" }))
const publicResponses = new Map(), publicSources = []
await mkdir(path.join(here, "public-sources"), { recursive: true })
for (const [id, value] of Object.entries(publicValues)) {
  assert.equal(value.source.kind, "published-demo"); assert.equal(value.source.catalogueId, id)
  const bytes = Buffer.from(JSON.stringify(value))
  assert(bytes.length <= 262144)
  await writeFile(path.join(here, "public-sources", id + ".json"), bytes)
  publicResponses.set("/api/extensions/preview/public/" + id, bytes)
  publicSources.push({ id, title: value.show.title, immutableRevision: value.source.immutableRevision, sha256: hash(bytes), bytes: bytes.length, cards: value.show.cards.length, questions: value.show.cards.filter(card => ["quiz", "survey"].includes(card.kind)).length })
}
const sourceFiles = []
for (const name of Object.keys(browserBuild.metafile.inputs)) {
  if (name.startsWith("<") && name.endsWith(">")) continue
  const file = path.resolve(name)
  if (file.startsWith(source + path.sep) && !file.includes("/node_modules/")) {
    sourceFiles.push({ path: path.relative(source, file), sha256: hash(await readFile(file)) })
  }
}
const state = {
  pid: process.pid, startedAt: new Date().toISOString(), revision, source, site, runtime,
  renderer: pin.files, pinSha256: hash(await readFile(pinFile)),
  publicSourceOrigin: "Exact frozen source-controlled public projection readPublicPreviewSource; no live/private account fetch and no fixture edits",
  publicSources, sourceFiles, methods: ["GET", "HEAD"], servedFiles: [], origin: null,
}
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;background:#090d18;color:#fff;font-family:system-ui}header{height:60px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px}button{font:inherit}#status{font-size:11px}#stage{width:100%;height:min(calc(100vh - 60px),56.25vw);position:relative;overflow:hidden}main{width:100%;display:grid;place-items:center}
</style></head><body><header><button id="play">Play</button><button id="pause">Pause</button><button id="replay">Replay</button><button id="sound">Enable sound</button><button id="mute">Mute</button><button id="close">Close</button><span id="status">Opening public provider…</span></header><main><div id="stage"></div></main><script type="module" src="/fixture.js"></script></body></html>`
const mime = { ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".mp3": "audio/mpeg", ".oga": "audio/ogg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".mp4": "video/mp4", ".woff2": "font/woff2" }
const served = new Set()
const server = createServer(async (req, res) => {
  let pathname = ""
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname)
    res.on("finish", () => appendFileSync(path.join(here, "requests.jsonl"), JSON.stringify({ at: Date.now(), method: req.method, path: pathname, status: res.statusCode }) + "\n"))
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405); res.end(); return }
    let bytes, type, file
    if (pathname === "/__qa_status") { bytes = Buffer.from(JSON.stringify(state)); type = "application/json" }
    else if (pathname === "/") { bytes = Buffer.from(html); type = "text/html" }
    else if (publicResponses.has(pathname)) { bytes = publicResponses.get(pathname); type = "application/json" }
    else if (runtimes.has(pathname)) file = runtimes.get(pathname)
    else if (pathname === "/fixture.js") file = path.join(here, "fixture.js")
    else if (pathname.startsWith("/api/")) { res.writeHead(404); res.end(); return }
    else {
      for (const base of [site, path.join(source, "packages/web/public")]) {
        const candidate = path.resolve(base, "." + pathname)
        if (candidate.startsWith(base + path.sep) && existsSync(candidate)) { file = candidate; break }
      }
    }
    if (file) {
      bytes = await readFile(file); type = mime[path.extname(file)] || "application/octet-stream"
      if (!served.has(file)) {
        served.add(file); state.servedFiles.push({ path: pathname, file, bytes: bytes.length, sha256: hash(bytes) })
        await writeFile(path.join(here, "candidate-server.json"), JSON.stringify(state, null, 2))
      }
    }
    if (!bytes) { res.writeHead(404); res.end(); return }
    const headers = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Tadazz-Candidate-Revision": revision }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "")
    if (range) {
      const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1)
      if (start > end) { res.writeHead(416, { "Content-Range": "bytes */" + bytes.length }); res.end(); return }
      res.writeHead(206, { ...headers, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${bytes.length}` })
      res.end(req.method === "HEAD" ? undefined : bytes.subarray(start, end + 1)); return
    }
    res.writeHead(200, { ...headers, "Content-Length": bytes.length }); res.end(req.method === "HEAD" ? undefined : bytes)
  } catch (error) { console.error(pathname, error); if (!res.headersSent) res.writeHead(500); res.end() }
})
await new Promise(resolve => server.listen(Number(process.env.QA_PORT || 0), "127.0.0.1", resolve))
state.origin = "http://127.0.0.1:" + server.address().port
await writeFile(path.join(here, "candidate-server.json"), JSON.stringify(state, null, 2))
console.log(JSON.stringify({ ready: true, pid: process.pid, origin: state.origin, revision, publicSources }))
