import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import packageJson from "../../../package.json" with { type: "json" }

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  publicDir: false,
  envDir: false,
  cacheDir: fileURLToPath(new URL("./.cache/vite", import.meta.url)),
  define: { __APP_VERSION__: JSON.stringify(packageJson.version) },
  plugins: [react()],
  resolve: {
    dedupe: ["react", "react-dom"],
    tsconfigPaths: true,
    alias: {
      "@razzia/web": fileURLToPath(
        new URL("../../../packages/web/src", import.meta.url),
      ),
      "@razzia/common": fileURLToPath(
        new URL("../../../packages/common/src", import.meta.url),
      ),
      "@razzia/socket": fileURLToPath(
        new URL("../../../packages/socket/src", import.meta.url),
      ),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "esnext",
  },
  preview: {
    host: "127.0.0.1",
    port: 45720,
    strictPort: true,
  },
})
