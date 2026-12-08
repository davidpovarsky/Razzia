import { ACCEPTED_MEDIA_TYPES } from "@razzia/common/src/constants.ts"
import { resolveMediaByteRange } from "@razzia/common/src/media-byte-range.ts"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import fs from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { fileURLToPath } from "url"
import { defineConfig, type Plugin } from "vite"
import packageJson from "../../package.json" with { type: "json" }
import {
  createPrivateMediaProxy,
  usesPrivateMediaRoutes,
} from "./vite/private-media"

const configDir = (name: string) => {
  const customConfig = process.env.CONFIG_PATH

  if (customConfig) {
    return path.resolve(customConfig, name)
  }

  return fileURLToPath(new URL(`../../config/${name}`, import.meta.url))
}

const brandingMimeTypes: Record<string, string> = {
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".css": "text/css",
  ".woff2": "font/woff2",
}

const mediaMimeTypes: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(ACCEPTED_MEDIA_TYPES).map(([mime, { ext }]) => [ext, mime]),
  ),
  ".json": "application/json; charset=utf-8",
}

export const serveDir =
  (prefix: string, dir: string, mimeTypes: Record<string, string>) =>
  (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (!req.url?.startsWith(prefix)) {
      next()

      return
    }

    const [relative] = req.url.slice(prefix.length).split("?")
    const filePath = path.join(dir, relative)

    const isInsideDir = filePath.startsWith(dir + path.sep)

    if (
      !isInsideDir ||
      !fs.existsSync(filePath) ||
      !fs.statSync(filePath).isFile()
    ) {
      res.statusCode = 404
      res.end()

      return
    }

    res.setHeader(
      "Content-Type",
      mimeTypes[path.extname(filePath)] ?? "application/octet-stream",
    )

    const { size } = fs.statSync(filePath)
    const range = resolveMediaByteRange(req.headers.range, size)
    res.setHeader("Accept-Ranges", "bytes")

    if (range.status === 416) {
      res.statusCode = 416
      res.setHeader("Content-Range", `bytes */${size}`)
      res.setHeader("Content-Length", "0")
      res.end()

      return
    }

    res.statusCode = range.status
    res.setHeader("Content-Length", String(range.end - range.start + 1))

    if (range.status === 206) {
      res.setHeader(
        "Content-Range",
        `bytes ${range.start}-${range.end}/${size}`,
      )
    }

    if (req.method === "HEAD" || size === 0) {
      res.end()

      return
    }

    fs.createReadStream(filePath, { start: range.start, end: range.end }).pipe(
      res,
    )
  }

const serveBranding = serveDir(
  "/branding/",
  configDir("branding"),
  brandingMimeTypes,
)

const serveMedia = serveDir("/media/", configDir("media"), mediaMimeTypes)

/** Serves the `config/branding` and `config/media` folders in `vite dev` and `vite preview` (nginx does this in prod). */
const configServer = (): Plugin => ({
  name: "razzia-config-server",
  configureServer(server) {
    server.middlewares.use(serveBranding)

    if (!usesPrivateMediaRoutes()) {
      server.middlewares.use(serveMedia)
    }
  },
  configurePreviewServer(server) {
    server.middlewares.use(serveBranding)

    if (!usesPrivateMediaRoutes()) {
      server.middlewares.use(serveMedia)
    }
  },
})

const webPort = Number(process.env.WEB_PORT) || 3000
const socketUrl = `http://localhost:${Number(process.env.SOCKET_PORT) || 3001}`

const serverOptions = {
  port: webPort,
  host: "0.0.0.0",
  proxy: {
    ...createPrivateMediaProxy(socketUrl),
    "/ws": {
      target: socketUrl,
      ws: true,
    },
    "/api": {
      target: socketUrl,
    },
  },
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  plugins: [
    tanstackRouter({
      target: "react",
      routeToken: "layout",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
    }),
    react(),
    tailwindcss(),
    configServer(),
  ],
  resolve: {
    alias: {
      "@razzia/web": fileURLToPath(new URL("./src", import.meta.url)),
      "@razzia/common": fileURLToPath(
        new URL("../common/src", import.meta.url),
      ),
      "@razzia/socket": fileURLToPath(
        new URL("../socket/src", import.meta.url),
      ),
    },
  },
  server: serverOptions,
  preview: serverOptions,
  build: {
    chunkSizeWarningLimit: 2000,
  },
})
