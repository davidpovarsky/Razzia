import { defineConfig, devices } from "@playwright/test"
import fs from "node:fs"
import { join } from "node:path"
import { MANAGER_PASSWORD } from "./utils/constants"

// Each worktree owns its state. No customer seed, account, or deployment is used.
const root = join(import.meta.dirname, "../..")
const configPath = join(
  import.meta.dirname,
  "test-results/media-reconnect-state",
)
const webPort = process.env.TQL_MEDIA_WEB_PORT ?? "39771"
const socketPort = process.env.TQL_MEDIA_SOCKET_PORT ?? "39772"
const outputDir =
  process.env.TQL_MEDIA_OUTPUT_DIR ?? "test-results/media-reconnect"

if (!process.env.TEST_WORKER_INDEX) {
  fs.rmSync(configPath, { recursive: true, force: true })
  for (const directory of ["quizz", "extensions/quizzes", "media"]) {
    fs.mkdirSync(join(configPath, directory), { recursive: true })
  }
}

export default defineConfig({
  testDir: "tests",
  testMatch: /cinematic-video-overlays\.spec\.ts$/,
  grep: /TQL09-MEDIA-PAUSED-RECONNECT/,
  outputDir,
  timeout: 120_000,
  globalTimeout: 210_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["json", { outputFile: join(outputDir, "results.json") }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    locale: "en-US",
    trace: "on",
    video: "on",
    screenshot: "on",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node --import tsx src/index.ts",
      cwd: join(root, "packages/socket"),
      url: `http://127.0.0.1:${socketPort}/api/health`,
      reuseExistingServer: false,
      timeout: 90_000,
      env: {
        CONFIG_PATH: configPath,
        TADAZZ_ACCOUNTS_ENABLED: "false",
        TADAZZ_BILLING_ENFORCEMENT_ENABLED: "false",
        MANAGER_PASSWORD,
        SOCKET_PORT: socketPort,
        JWT_SECRET: "e2e-media-reconnect-isolated-not-production",
        GAME_SPEED: "1",
      },
    },
    {
      command: `node --experimental-strip-types node_modules/vite/bin/vite.js --config vite.media-reconnect.config.ts --host 127.0.0.1 --port ${webPort} --strictPort`,
      cwd: join(root, "packages/web"),
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: false,
      timeout: 90_000,
      env: {
        CONFIG_PATH: configPath,
        TADAZZ_ACCOUNTS_ENABLED: "false",
        WEB_PORT: webPort,
        SOCKET_PORT: socketPort,
      },
    },
  ],
})
