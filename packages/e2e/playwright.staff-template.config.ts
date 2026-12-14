import { defineConfig } from "@playwright/test"
import { join } from "node:path"
import { readStaffAdmission } from "./utils/staff-template-acceptance"

const root = join(import.meta.dirname, "../..")
const admission = readStaffAdmission(root)

// This must precede the dynamic import: the original config creates its private
// state directories and local TLS pair at module evaluation time.
process.env.TADAZZ_PACKAGE_QA_CONFIG_PATH = admission.runtime.configPath

// Preserve the genuine server/account/runtime setup. No mock routes or separate
// renderer are introduced. The TLS helper owns the fourth listener, port 3194.
const { default: original } =
  await import("./playwright.package-runtime.config")

export default defineConfig({
  ...original,
  testDir: join(import.meta.dirname, "tests"),
  testMatch: ["staff-template-flow.spec.ts"],
  outputDir: join(admission.runtime.outputRoot, "test-results"),
  globalTimeout: 600_000,
  timeout: 240_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: join(
          admission.runtime.outputRoot,
          "playwright-report.json",
        ),
      },
    ],
  ],
  use: {
    ...original.use,
    actionTimeout: 20_000,
    trace: "off",
    video: "off",
    screenshot: "off",
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 1365, height: 768 },
        locale: "en-US",
      },
    },
    {
      name: "webkit",
      use: {
        browserName: "webkit",
        viewport: { width: 1024, height: 768 },
        locale: "he-IL",
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})
