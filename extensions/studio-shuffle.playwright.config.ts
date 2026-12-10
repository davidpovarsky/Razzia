import { defineConfig, devices } from "@playwright/test"
import { join } from "node:path"
import base from "./site.playwright.config"

const evidence = process.env.TQL_STUDIO_EVIDENCE

if (
  !evidence?.includes(
    "independent-visual-bf9472e6-20261208/studio/shuffle-81539cfa",
  )
) {
  throw new Error("Owned private Shuffle evidence path required")
}

const servers = base.webServer

if (!Array.isArray(servers) || servers.length !== 2) {
  throw new Error("Original site server pair required")
}

export default defineConfig({
  ...base,
  testMatch: "studio-shuffle.spec.ts",
  outputDir: join(evidence, "test-results"),
  reporter: [
    ["list"],
    ["json", { outputFile: join(evidence, "playwright-report.json") }],
  ],
  workers: 1,
  fullyParallel: false,
  retries: 0,
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:45160",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      grep: /desktop/u,
    },
    {
      name: "android",
      use: { ...devices["Pixel 7"] },
      grep: /mobile/u,
    },
    {
      name: "webkit",
      use: {
        ...devices["iPad (gen 7) landscape"],
        actionTimeout: 30000,
      },
      grep: /ipad/u,
    },
  ],
  webServer: [
    {
      ...servers[0],
      url: "http://127.0.0.1:45161/api/health",
      env: { ...servers[0].env, SOCKET_PORT: "45161" },
    },
    {
      ...servers[1],
      url: "http://127.0.0.1:45160",
      env: { ...servers[1].env, SOCKET_PORT: "45161", WEB_PORT: "45160" },
    },
  ],
})
