import { defineConfig, devices } from "@playwright/test"
import { join } from "node:path"
import base from "./site.playwright.config"
const evidence = process.env.TADAZZ_RESPONSIVE_EVIDENCE

if (
  !evidence?.startsWith(
    "/mnt/development/projects/tadazz-responsive-e17-20261209-evidence/",
  )
) {
  throw new Error("Owned responsive evidence required")
}

const servers = base.webServer

if (!Array.isArray(servers) || servers.length !== 2) {
  throw new Error("Original fixture server pair required")
}

export default defineConfig({
  ...base,
  testMatch: "responsive-recovery.spec.ts",
  timeout: 110000,
  expect: { timeout: 15000 },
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
    baseURL: "http://127.0.0.1:45180",
    trace: "on",
    screenshot: "on",
    video: "on",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      grep: /chromium-/u,
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, grep: /webkit-/u },
  ],
  webServer: [
    {
      ...servers[0],
      url: "http://127.0.0.1:45181/api/health",
      env: {
        ...servers[0].env,
        SOCKET_PORT: "45181",
        TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED: "true",
        TADAZZ_INLINE_GAME_PREVIEW_ENABLED: "true",
      },
    },
    {
      ...servers[1],
      url: "http://127.0.0.1:45180",
      env: {
        ...servers[1].env,
        SOCKET_PORT: "45181",
        WEB_PORT: "45180",
        VITE_TADAZZ_INLINE_GAME_PREVIEW: "true",
      },
    },
  ],
})
