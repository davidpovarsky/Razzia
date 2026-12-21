import { defineConfig, devices } from "@playwright/test"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import base from "./site.playwright.config"

const evidence = join(
  fileURLToPath(new URL("..", import.meta.url)),
  "work/quality-lab/studio-question-export/browser",
)

if (
  process.env.TQL_STUDIO_QUESTION_EXPORT_CI !== "1" ||
  process.env.TQL_STUDIO_EVIDENCE !== evidence
) {
  throw new Error("Owned question-export CI evidence path required")
}

const servers = base.webServer

if (!Array.isArray(servers) || servers.length !== 2) {
  throw new Error("Original site server pair required")
}

export default defineConfig({
  ...base,
  testMatch: "studio-question-export.spec.ts",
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
    trace: "on",
    screenshot: "on",
    video: "on",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      grep: /desktop|mobile/u,
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, grep: /ipad/u },
  ],
  webServer: [
    {
      ...servers[0],
      url: "http://127.0.0.1:45161/api/health",
      env: {
        ...servers[0].env,
        SOCKET_PORT: "45161",
        TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED: "true",
      },
    },
    {
      ...servers[1],
      url: "http://127.0.0.1:45160",
      env: { ...servers[1].env, SOCKET_PORT: "45161", WEB_PORT: "45160" },
    },
  ],
})
