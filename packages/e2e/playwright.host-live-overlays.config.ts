import { TZILA_PILOT_SECRET } from "./utils/constants"
import { defineConfig, devices } from "@playwright/test"
import fs from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "../..")
const configPath =
  process.env.HOST_OVERLAY_QA_CONFIG ?? join(root, "work/host-live-overlay-qa")
const webPort = process.env.HOST_OVERLAY_QA_WEB_PORT ?? "3268"
const socketPort = process.env.HOST_OVERLAY_QA_SOCKET_PORT ?? "3269"
fs.mkdirSync(join(configPath, "quizz"), { recursive: true })
const env = {
  CONFIG_PATH: configPath,
  MANAGER_PASSWORD: "e2e-password",
  JWT_SECRET: "host-overlay-test-isolated-secret-32-chars",
  SOCKET_PORT: socketPort,
  WEB_PORT: webPort,
  GAME_SPEED: "1",
  TADAZZ_ACCOUNTS_ENABLED: "false",
  SOCKET_HOST: "127.0.0.1",
  TADA_PILOT_SECRET: TZILA_PILOT_SECRET,
}

export default defineConfig({
  testDir: "tests",
  testMatch: [
    "host-live-room-overlays.spec.ts",
    "host-live-room-overlays-phone.spec.ts",
  ],
  outputDir:
    process.env.HOST_OVERLAY_QA_OUTPUT ?? "test-results/host-live-overlays",
  timeout: 120000,
  expect: { timeout: 20000 },
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: "node --import tsx src/index.ts",
      cwd: join(root, "packages/socket"),
      url: `http://127.0.0.1:${socketPort}/api/health`,
      timeout: 120000,
      reuseExistingServer: false,
      env,
    },
    {
      command: `node --experimental-strip-types node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${webPort} --strictPort`,
      cwd: join(root, "packages/web"),
      url: `http://127.0.0.1:${webPort}`,
      timeout: 120000,
      reuseExistingServer: false,
      env,
    },
  ],
})
