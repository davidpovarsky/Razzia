import assert from "node:assert/strict"
import { lstatSync, realpathSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"
import { defineConfig } from "@playwright/test"
import { MANAGER_PASSWORD } from "./utils/constants"
import {
  prepareSchoolRun,
  writePrivateJson,
} from "./qa/school-native/owned-run"

// This is a new two-identity lane. The original tests/ directory, ordinary153
// routing, Tadazz six-case config and their timeout/retry policies stay intact.
assert.notEqual(process.env.TADAZZ_ORDINARY_AUTH_FIXTURE, "1")
assert.notEqual(process.env.TADAZZ_P0_AUTH_FIXTURE, "1")
const dist = process.env.TADAZZ_SCHOOL_NATIVE_DIST
assert(dist && isAbsolute(dist) && realpathSync(dist) === resolve(dist))
assert(lstatSync(dist).isDirectory() && !lstatSync(dist).isSymbolicLink())
assert(lstatSync(join(dist, "index.html")).isFile())
const owned = prepareSchoolRun()
const root = join(import.meta.dirname, "../..")

if (process.env.TEST_WORKER_INDEX === undefined) {
  writePrivateJson(join(owned.evidence, "configuration.json"), {
    kind: "new-school-native-two-engine-lane",
    original153Modified: false,
    originalTadazzSixModified: false,
    caseTimeoutMs: 180_000,
    expectTimeoutMs: 20_000,
    retries: 0,
    workers: 1,
    gameSpeed: 1,
    questionSeconds: 25,
    projects: ["chromium", "webkit-ipad"],
    dist,
    config: owned.config,
    buildAdmission:
      "Outer runner must bind this complete SITE=false output to the frozen candidate before launch",
    cleanupOwner:
      "Outer runner after actual Playwright/server termination; retain originals before removing only owned config",
  })
}

export default defineConfig({
  testDir: "qa/school-native",
  testMatch: "school-native.spec.ts",
  globalSetup: "./qa/school-native/global-setup.ts",
  outputDir: join(owned.evidence, "test-results"),
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [
    ["list"],
    ["json", { outputFile: join(owned.evidence, "playwright-report.json") }],
  ],
  use: {
    baseURL: "http://127.0.0.1:3010",
    locale: "en-US",
    actionTimeout: 20_000,
    navigationTimeout: 20_000,
    trace: "on",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", viewport: { width: 1920, height: 1080 } },
    },
    {
      name: "webkit-ipad",
      use: { browserName: "webkit", viewport: { width: 1194, height: 834 } },
    },
  ],
  webServer: [
    {
      command: "node --import tsx src/index.ts",
      cwd: join(root, "packages/socket"),
      url: "http://127.0.0.1:3011/api/health",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        CONFIG_PATH: owned.config,
        TADAZZ_ACCOUNTS_ENABLED: "false",
        MANAGER_PASSWORD,
        SOCKET_PORT: "3011",
        JWT_SECRET: "e2e-school-native-secret-at-least-32-chars",
        GAME_SPEED: "1",
        TADAZZ_REMOTE_QA: "1",
      },
    },
    {
      command:
        'node node_modules/vite/bin/vite.js preview --port 3010 --strictPort --outDir "$TADAZZ_SCHOOL_NATIVE_DIST"',
      cwd: join(root, "packages/web"),
      url: "http://127.0.0.1:3010",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        CONFIG_PATH: owned.config,
        TADAZZ_SCHOOL_NATIVE_DIST: dist,
        TADAZZ_ACCOUNTS_ENABLED: "false",
        NODE_OPTIONS: "--experimental-strip-types",
        WEB_PORT: "3010",
        SOCKET_PORT: "3011",
      },
    },
  ],
})
