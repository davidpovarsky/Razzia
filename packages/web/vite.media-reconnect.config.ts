import { defineConfig, mergeConfig } from "vite"
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import webConfig from "./vite.config"

const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)))
const rubik = realpathSync(
  fileURLToPath(
    new URL("./node_modules/@fontsource-variable/rubik", import.meta.url),
  ),
)

// The isolated fixture shares this immutable font package only. First-party
// source stays in the owned tree and Vite's filesystem boundary remains strict.
export default defineConfig(
  mergeConfig(webConfig, {
    server: { fs: { strict: true, allow: [root, rubik] } },
  }),
)
