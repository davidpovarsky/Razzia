import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

const fixtureDirectory = fileURLToPath(new URL(".", import.meta.url))
const webDirectory = fileURLToPath(
  new URL("../../../packages/web", import.meta.url),
)
const viteConfig =
  "../../extensions/qa/studio-autosave-committed-render/vite.config.ts"

export default defineConfig({
  testDir: fixtureDirectory,
  testMatch: "committed-autosave.spec.ts",
  outputDir: fileURLToPath(new URL("./test-results", import.meta.url)),
  fullyParallel: false,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  maxFailures: 1,
  timeout: 30_000,
  expect: { timeout: 5000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:45720",
    browserName: "chromium",
    headless: true,
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: {
    cwd: webDirectory,
    command:
      "node --experimental-strip-types node_modules/vite/bin/vite.js build --config " +
      viteConfig +
      " && node node_modules/vite/bin/vite.js preview --config " +
      viteConfig,
    url: "http://127.0.0.1:45720",
    reuseExistingServer: false,
    env: { NODE_OPTIONS: "--experimental-strip-types" },
    timeout: 120_000,
  },
})
