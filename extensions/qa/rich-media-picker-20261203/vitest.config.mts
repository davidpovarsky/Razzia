import { defineConfig } from "vitest/config"
import config from "../../vitest.config.ts"

export default defineConfig({
  ...config,
  cacheDir: new URL("./.vite-cache", import.meta.url).pathname,
  test: { ...config.test, maxWorkers: 2 },
})
