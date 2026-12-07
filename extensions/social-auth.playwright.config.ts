import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { defineConfig, devices } from "@playwright/test"

const root = fileURLToPath(new URL("..", import.meta.url))
const runner = process.env.TADAZZ_TEST_NODE ?? process.execPath

export default defineConfig({
  testDir: "src/site/tests/browser",
  testMatch: ["social-login.spec.ts", "oauth-login.spec.ts"],
  outputDir: "../docs/extensions/qa-evidence/social-auth-20261129/browser",
  timeout: 120000,
  expect: { timeout: 15000 },
  workers: 1,
  fullyParallel: false,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile:
          "../docs/extensions/qa-evidence/social-auth-20261129/browser-results.json",
      },
    ],
  ],
  use: {
    baseURL: "http://127.0.0.1:4316",
    locale: "en-US",
    trace: "retain-on-failure",
    actionTimeout: 15000,
  },
  projects: [
    {
      name: "edge-chromium",
      use: { ...devices["Desktop Chrome"], channel: "msedge" },
    },
  ],
  webServer: [
    {
      command: `"${runner}" --import tsx qa/site-fixture-server.ts`,
      cwd: join(root, "extensions"),
      url: "http://127.0.0.1:4317/api/health",
      reuseExistingServer: false,
      env: {
        CONFIG_PATH: join(root, "extensions/.site-test-config"),
        SOCKET_PORT: "4317",
        TADAZZ_ACCOUNTS_ENABLED: "true",
        TADAZZ_PACKAGE_INSTALLER_ENABLED: "true",
        TADAZZ_PACKAGE_RUNTIME_ENABLED: "true",
        JWT_SECRET: "isolated-social-browser-secret-at-least-32-characters",
        RESEND_API_KEY: "local-test-mail-only",
        TADAZZ_AUTH_EMAIL_FROM: "test@example.invalid",
        GAME_SPEED: "10",
        TADAZZ_GOOGLE_CLIENT_ID: "",
        TADAZZ_APPLE_CLIENT_ID: "",
      },
    },
    {
      command: `"${runner}" --experimental-strip-types node_modules/vite/bin/vite.js --config ../../extensions/site.vite.config.ts --host 127.0.0.1 --port 4316 --strictPort`,
      cwd: join(root, "packages/web"),
      url: "http://127.0.0.1:4316",
      reuseExistingServer: false,
      env: {
        TADAZZ_SITE_ENABLED: "true",
        SOCKET_PORT: "4317",
        WEB_PORT: "4316",
      },
    },
  ],
})
