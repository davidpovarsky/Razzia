import {
  PackageStore,
  readConfiguredPublicRuntime,
  readPublicPackageRuntime,
  readRuntimeAccess,
  sandboxDocument,
} from "../src/server/packages/index"
import { mcpPreviewAncestors } from "../src/server/packages/mcp-preview-access"
/* oxlint-disable no-await-in-loop -- Startup waits for only this isolated store, with a fixed timeout. */
/** Dedicated cookie-free origin; no auth/game/private API is mounted here. */
import { Hono } from "hono"
import { serve } from "@hono/node-server"
import path from "node:path"
import fs from "node:fs"
const root = process.env.TADAZZ_PACKAGE_STORE
const secret = process.env.TADAZZ_RUNTIME_CAPABILITY_SECRET
const parentOrigin = process.env.TADAZZ_PACKAGE_PARENT_ORIGIN
const runtimeOrigin = process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN
declare const __TADAZZ_PACKAGE_CAPTURE_SOURCE__: string | undefined
const trustedCaptureSource =
  typeof __TADAZZ_PACKAGE_CAPTURE_SOURCE__ === "string"
    ? __TADAZZ_PACKAGE_CAPTURE_SOURCE__
    : ""

if (
  !root ||
  !secret ||
  !parentOrigin ||
  !runtimeOrigin ||
  new URL(parentOrigin).origin === new URL(runtimeOrigin).origin
) {
  throw new Error("Dedicated runtime configuration required")
}

for (
  let i = 0;
  i < 60 && !fs.existsSync(path.join(root, "packages.sqlite"));
  i += 1
) {
  await new Promise((r) => {
    setTimeout(r, 1000)
  })
}
const store = new PackageStore(
  root,
  secret,
  (tenant) => path.resolve(root, "../../tenants", tenant),
  { readOnly: true },
)
// When the canvas changes size, the browser can defer a layout notification
// to the next paint. The Office SDK treats every window error as fatal.
// Leave actual exceptions and all other themes on their usual error path.
function captureSourceForTheme(id: string | undefined) {
  if (id !== "office-plot-twist-atelier") return trustedCaptureSource

  return `window.addEventListener("error",function(event){
    if(event instanceof ErrorEvent && event.isTrusted && !event.error &&
       event.message==="ResizeObserver loop completed with undelivered notifications."){
      event.stopImmediatePropagation();
    }
  });
${trustedCaptureSource}`
}

const app = new Hono()
app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store")
  c.header("X-Content-Type-Options", "nosniff")
  c.header("Referrer-Policy", "no-referrer")
  c.header(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), autoplay=()",
  )

  if (c.req.header("host") !== new URL(runtimeOrigin).host) {
    return c.body(null, 404)
  }

  await next()
})
app.get("/render", (c) => {
  try {
    const publicationDigest = c.req.query("publication")

    if (publicationDigest !== undefined) {
      const url = new URL(c.req.url)

      if (
        [...url.searchParams.keys()].length !== 2 ||
        url.searchParams.getAll("publication").length !== 1 ||
        url.searchParams.getAll("theme").length !== 1
      ) {
        return c.body(null, 403)
      }

      const publication = readConfiguredPublicRuntime(publicationDigest)
      const theme = publication
        ? readPublicPackageRuntime(publication, c.req.query("theme") ?? "")
        : null

      if (!theme) {
        return c.body(null, 404)
      }

      const doc = sandboxDocument(
        theme.js,
        theme.css,
        new URL(parentOrigin).origin,
        undefined,
        captureSourceForTheme(c.req.query("theme")),
      )
      c.header("Content-Security-Policy", doc.csp)

      return c.html(doc.html)
    }

    const access = readRuntimeAccess(
      store,
      c.req.query("ticket") ?? "",
      secret,
      new URL(parentOrigin).protocol === "https:"
        ? mcpPreviewAncestors(new URL(parentOrigin).origin)
        : undefined,
    )
    const theme = access.bundle[c.req.query("theme") ?? ""]

    if (!theme) {
      return c.body(null, 404)
    }

    const doc = sandboxDocument(
      theme.js,
      theme.css,
      new URL(parentOrigin).origin,
      "ancestors" in access ? access.ancestors : undefined,
      captureSourceForTheme(c.req.query("theme")),
    )
    c.header("Content-Security-Policy", doc.csp)

    return c.html(doc.html)
  } catch {
    return c.body(null, 403)
  }
})
app.get("/health", (c) => c.json({ status: "ok" }))
serve({
  fetch: app.fetch,
  hostname: "0.0.0.0",
  port: Number(process.env.TADAZZ_PACKAGE_RUNTIME_PORT ?? 3192),
})
