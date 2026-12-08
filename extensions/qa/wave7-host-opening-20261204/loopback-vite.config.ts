import { resolve } from "node:path"
import { realpathSync } from "node:fs"
import { mergeConfig } from "vite"
import base from "../../../packages/web/vite.config"

const root = resolve(import.meta.dirname, "../../..")
const publicDir = process.env.TADAZZ_QA_PUBLIC_DIR

if (!publicDir || !publicDir.startsWith("/mnt/development/projects/")) {
  throw new Error("An existing development asset directory is required")
}

export default mergeConfig(base, {
  root: resolve(root, "packages/web"),
  publicDir,
  cacheDir: resolve(root, ".wave-evidence/wave7-native-attempt5/vite-cache"),
  resolve: { alias: { "@razzia/extensions": resolve(root, "extensions/src") } },
  server: {
    host: "127.0.0.1",
    port: 33761,
    strictPort: true,
    fs: { allow: [root, realpathSync(resolve(root, "node_modules"))] },
    proxy: {
      "/api": { target: "http://127.0.0.1:33762" },
      "/ws": { target: "http://127.0.0.1:33762", ws: true },
    },
  },
})
