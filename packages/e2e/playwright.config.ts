import { defineConfig, devices } from "@playwright/test"
import {
  CONFIG_PATH,
  MANAGER_PASSWORD,
  TZILA_PILOT_SECRET,
} from "@razzia/e2e/utils/constants"
import fs from "fs"
import { join } from "path"

const root = join(import.meta.dirname, "../..")

// Game/editor scenarios share one genuine login; password behavior has explicit cases.
process.env.TADAZZ_ORDINARY_AUTH_FIXTURE = "1"

if (!process.env.TEST_WORKER_INDEX) {
  fs.rmSync(CONFIG_PATH, { recursive: true, force: true })
  fs.mkdirSync(join(CONFIG_PATH, "quizz"), { recursive: true })
  fs.cpSync(
    join(import.meta.dirname, "fixtures/quizz"),
    join(CONFIG_PATH, "quizz"),
    { recursive: true },
  )
}

export default defineConfig({
  globalSetup: "./utils/seed-legacy-manager.ts",
  testDir: "tests",
  // These journeys require their dedicated server/account fixtures and configs.
  testIgnore: [
    "**/external-parity.spec.ts",
    "**/native-family-entrance.spec.ts",
    "**/theme-lab.spec.ts",
    "**/quality-lab-golden.spec.ts",
    "**/managed-client-native-preview.spec.ts",
    "**/managed-client-preview.spec.ts",
    "**/staff-template-flow.spec.ts",
  ],
  outputDir: "test-results",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node --import tsx src/index.ts",
      cwd: join(root, "packages/socket"),
      url: "http://localhost:3001/api/health",
      reuseExistingServer: false,
      env: {
        CONFIG_PATH,
        MANAGER_PASSWORD,
        TADA_PILOT_SECRET: TZILA_PILOT_SECRET,
        JWT_SECRET: "e2e-secret-that-is-at-least-32-characters",
        GAME_SPEED: "10",
        TADAZZ_ACCOUNTS_ENABLED: "false",
      },
    },
    {
      command:
        "node --experimental-strip-types node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --strictPort",
      cwd: join(root, "packages/web"),
      url: "http://localhost:3000",
      reuseExistingServer: false,
      env: {
        CONFIG_PATH,
        NODE_OPTIONS: "--experimental-strip-types",
      },
    },
  ],
})
