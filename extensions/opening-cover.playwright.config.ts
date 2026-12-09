import { defineConfig, devices } from "@playwright/test"
import { join } from "node:path"
import base from "./site.playwright.config"
const evidence = process.env.TQL_COVER_EVIDENCE

if (!evidence?.includes("opening-cover-e17-20261209")) {
  throw new Error("Owned cover evidence required")
}

const servers = base.webServer

if (!Array.isArray(servers) || servers.length !== 2) {
  throw new Error("Original site server pair required")
}

export default defineConfig({
  ...base,
  testMatch: "opening-cover.spec.ts",
  timeout: 120000,
  workers: 1,
  retries: 0,
  fullyParallel: false,
  outputDir: join(evidence, "test-results"),
  reporter: [
    ["list"],
    ["json", { outputFile: join(evidence, "playwright-report.json") }],
  ],
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:45220",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      ...servers[0],
      url: "http://127.0.0.1:45221/api/health",
      env: {
        ...servers[0].env,
        SOCKET_PORT: "45221",
        TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED: "true",
        TADAZZ_INLINE_GAME_PREVIEW_ENABLED: "true",
      },
    },
    {
      ...servers[1],
      timeout: 180000,
      url: "http://127.0.0.1:45220",
      env: { ...servers[1].env, SOCKET_PORT: "45221", WEB_PORT: "45220" },
    },
  ],
})
