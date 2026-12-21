import { defineConfig, devices } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "../..")
const config = join(root, "packages/e2e/.config")
mkdirSync(join(config, "quizz"), { recursive: true })

export default defineConfig({
  testDir: "tests",
  testMatch: "quality-lab-golden.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  outputDir: "../../docs/quality-lab/evidence/golden/artifacts",
  reporter: [
    ["list"],
    [
      "json",
      { outputFile: "../../docs/quality-lab/evidence/golden/results.json" },
    ],
  ],
  use: {
    baseURL: "http://127.0.0.1:39511",
    locale: "en-US",
    screenshot: "only-on-failure",
    trace: "on",
    video: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command:
        "node extensions/node_modules/tsx/dist/cli.mjs extensions/qa/site-fixture-server.ts",
      cwd: root,
      url: "http://127.0.0.1:39512/api/health",
      reuseExistingServer: false,
      env: {
        CONFIG_PATH: config,
        MANAGER_PASSWORD: "e2e-password",
        JWT_SECRET: "quality-lab-isolated-native-engine-secret-only",
        SOCKET_PORT: "39512",
        GAME_SPEED: "1",
        TADAZZ_ACCOUNTS_ENABLED: "true",
        RESEND_API_KEY: "isolated-qa-mail-capture-only",
        TADAZZ_AUTH_EMAIL_FROM: "test@example.invalid",
        TADAZZ_BILLING_ENABLED: "false",
      },
    },
    {
      command:
        "node packages/web/node_modules/vite/bin/vite.js preview --config extensions/site.vite.config.ts --host 127.0.0.1 --port 39511 --strictPort",
      cwd: root,
      url: "http://127.0.0.1:39511",
      reuseExistingServer: false,
      env: {
        CONFIG_PATH: config,
        SOCKET_PORT: "39512",
        WEB_PORT: "39511",
        TADAZZ_SITE_ENABLED: "true",
      },
    },
  ],
})
