/** Synthetic cookie-free HTTPS runtime; the production document and ticket readers are reused. */
import { createServer } from "node:https"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { createRequire } from "node:module"
import {
  PackageStore,
  readRuntimeAccess,
  sandboxDocument,
} from "../../extensions/src/server/packages/index"

const root = resolve(import.meta.dirname, "../..")
const config = process.env.CONFIG_PATH
const secret = process.env.TADAZZ_RUNTIME_CAPABILITY_SECRET
const parent = process.env.TADAZZ_PACKAGE_PARENT_ORIGIN

if (
  process.env.TADAZZ_REMOTE_QA !== "1" ||
  config !== resolve(root, ".parity-evidence/config") ||
  !secret ||
  parent !== "http://127.0.0.1:3290"
) {
  throw new Error("Isolated parity runtime configuration required")
}

const extensionsRequire = createRequire(
  resolve(root, "extensions/package.json"),
)
const compilerRequire = createRequire(extensionsRequire.resolve("vite"))
const buildCaptureBridge = extensionsRequire(
  resolve(root, "extensions/deployment/package-runtime/build-capture.cjs"),
) as (compiler: unknown, sourceRoot: string) => Promise<{ source: string }>
const captureBridge = await buildCaptureBridge(compilerRequire("esbuild"), root)

let store: PackageStore | undefined = undefined
const server = createServer(
  {
    key: readFileSync(resolve(config, "runtime-tls/runtime.key")),
    cert: readFileSync(resolve(config, "runtime-tls/runtime.crt")),
    minVersion: "TLSv1.2",
  },
  (request, response) => {
    response.setHeader("Cache-Control", "private, no-store")
    response.setHeader("X-Content-Type-Options", "nosniff")
    response.setHeader("Referrer-Policy", "no-referrer")
    response.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), autoplay=()",
    )

    if (request.headers.host !== "localhost:3292") {
      response.writeHead(404).end()

      return
    }

    const url = new URL(request.url ?? "/", "https://localhost:3292")

    if (url.pathname === "/health") {
      response
        .writeHead(200, { "Content-Type": "application/json" })
        .end('{"status":"ok"}')

      return
    }

    if (url.pathname !== "/render") {
      response.writeHead(404).end()

      return
    }

    try {
      store ??= new PackageStore(
        resolve(config, "extensions/packages"),
        secret,
        (tenant) => resolve(config, "tenants", tenant),
        { readOnly: true },
      )
      const { bundle } = readRuntimeAccess(
        store,
        url.searchParams.get("ticket") ?? "",
        secret,
      )
      const theme = bundle[url.searchParams.get("theme") ?? ""]

      if (!theme) {
        response.writeHead(404).end()

        return
      }

      const document = sandboxDocument(
        theme.js,
        theme.css,
        parent,
        undefined,
        captureBridge.source,
      )
      response
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": document.csp,
        })
        .end(document.html)
    } catch {
      response.writeHead(403).end()
    }
  },
)
server.listen(3292, "127.0.0.1")
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.closeAllConnections()
    server.close(() => process.exit(0))
  })
}
