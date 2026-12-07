import { defineConfig } from "@playwright/test"
import fs from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dirname, "../..")

if (process.env.TADAZZ_REMOTE_QA !== "1") {
  throw new Error(
    "Run this game/browser suite only in the isolated remote QA container",
  )
}

// Never reuse .config, operational data, another worktree or a running server.
const configPath =
  process.env.TADAZZ_CLEANUP_TEST_CONFIG ??
  fs.mkdtempSync(join(tmpdir(), "tadazz-ui-fidelity-"))
process.env.TADAZZ_CLEANUP_TEST_CONFIG = configPath
for (const directory of ["quizz", "media", "extensions/quizzes"]) {
  fs.mkdirSync(join(configPath, directory), { recursive: true })
}
fs.copyFileSync(
  join(root, "packages/web/public/tadazz-show/v4/tadazz-brand-logo.png"),
  join(configPath, "media/theme-answer.png"),
)

for (const [source, destination] of [
  ["demos/cosmic/v2/opening.webm", "native-preview.webm"],
  ["demos/cosmic/v2/opening.json", "native-overlay.json"],
]) {
  fs.copyFileSync(
    join(root, "packages/web/public/tadazz-show", source),
    join(configPath, "media", destination),
  )
}

export default defineConfig({
  globalSetup: "./utils/seed-legacy-manager.ts",
  testDir: "tests",
  testMatch: ["ui-fidelity.spec.ts"],
  outputDir: "test-results/ui-fidelity",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/ui-fidelity-report.json" }],
  ],
  use: {
    actionTimeout: 30_000,
    baseURL: "http://127.0.0.1:3190",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", viewport: { width: 1366, height: 768 } },
    },
    {
      name: "webkit-ipad",
      use: {
        browserName: "webkit",
        viewport: { width: 1024, height: 768 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command: "node --import tsx src/index.ts",
      cwd: join(root, "packages/socket"),
      url: "http://127.0.0.1:3191/api/health",
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        CONFIG_PATH: configPath,
        MANAGER_PASSWORD: "e2e-password",
        JWT_SECRET: "cleanup-test-only-at-least-32-characters",
        SOCKET_PORT: "3191",
        TADAZZ_ACCOUNTS_ENABLED: "false",
        GAME_SPEED: "1",
        TADAZZ_DEMO_CATALOG_ENABLED: "true",
        TADAZZ_THEME_INSTALLER_ENABLED: "false",
      },
    },
    {
      command:
        "node --experimental-strip-types node_modules/vite/bin/vite.js preview --port 3190 --strictPort",
      cwd: join(root, "packages/web"),
      url: "http://127.0.0.1:3190",
      reuseExistingServer: false,
      timeout: 180_000,
      env: { CONFIG_PATH: configPath, WEB_PORT: "3190", SOCKET_PORT: "3191" },
    },
  ],
})
