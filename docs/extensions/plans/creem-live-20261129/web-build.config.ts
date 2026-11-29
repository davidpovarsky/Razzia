import { mergeConfig } from "vite"
import base from "../../../../extensions/site.vite.config"

// Unchanged public assets already exist in the pinned base image. Build only
// application output and overlay it; never delete the base image's public data.
export default mergeConfig(base, {
  publicDir: false,
  build: {
    outDir: "../../docs/extensions/plans/creem-live-20261129/evidence/web",
    sourcemap: false,
  },
})
