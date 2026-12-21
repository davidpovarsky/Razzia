import assert from "node:assert/strict"
import { isAbsolute, join } from "node:path"
import { defineConfig } from "@playwright/test"

assert.equal(process.env.TADAZZ_REMOTE_QA, "1")
const mode = process.env.TADAZZ_LOGIN_PROBE_MODE
assert(mode === "fixture" || mode === "account")
const evidence = process.env.TADAZZ_LOGIN_PROBE_EVIDENCE
assert(typeof evidence === "string" && isAbsolute(evidence))
process.umask(0o077)
process.env.TADAZZ_ORDINARY_AUTH_FIXTURE = mode === "fixture" ? "1" : "0"
process.env.TADAZZ_P0_AUTH_FIXTURE = "0"

// Supplemental fault controls against an already running original loopback app.
// This config creates no server/build and is outside the ordinary case ledger.
export default defineConfig({
  globalSetup:
    mode === "fixture" ? "./utils/seed-legacy-manager.ts" : undefined,
  testDir: "qa",
  testMatch:
    mode === "fixture"
      ? "login-bootstrap-fixture.spec.ts"
      : "native-account-session-race.spec.ts",
  outputDir: join(evidence, "artifacts"),
  reporter: [
    ["list"],
    ["json", { outputFile: join(evidence, "results.json") }],
  ],
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  fullyParallel: false,
  use: {
    baseURL: "http://localhost:3000",
    locale: "en-US",
    trace: "on",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", viewport: { width: 1440, height: 900 } },
    },
  ],
})
