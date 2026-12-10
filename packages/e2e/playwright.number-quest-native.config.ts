import { defineConfig, type Project } from "@playwright/test"
import path from "node:path"
import externalParity from "./playwright.external-parity.config"

// Reuse the actual account server, native Vite preview and isolated HTTPS renderer.
// Each invocation admits one matrix cell so the shared QA host stays serial.
const run = process.env.TADAZZ_NQ_RUN_ID ?? ""
const selected = process.env.TADAZZ_NQ_PROJECT ?? ""
if (!/^[a-z0-9-]{8,80}$/u.test(run)) {
  throw new Error("Set a unique TADAZZ_NQ_RUN_ID for this allocated QA slot")
}
const evidence = path.resolve(
  import.meta.dirname,
  "../../.parity-evidence/number-quest",
  run,
)
const projects: Project[] = []
for (const browserName of ["chromium", "webkit"] as const) {
  for (const locale of ["en", "he"] as const) {
    for (const [device, viewport] of Object.entries({
      phone: { width: 390, height: 844 },
      tablet: { width: 1024, height: 1366 },
      projector: { width: 1920, height: 1080 },
    })) {
      projects.push({
        name: `${browserName}-${locale}-${device}`,
        metadata: { nqLocale: locale, device, physicalDevice: false },
        use: {
          browserName,
          viewport,
          locale: locale === "he" ? "he-IL" : "en-GB",
          isMobile: device !== "projector",
          hasTouch: device !== "projector",
          ...(browserName === "chromium"
            ? {
                launchOptions: {
                  executablePath:
                    process.env.TADAZZ_CHROME ??
                    "/opt/credit-monitor/browser/chrome",
                  args: ["--no-sandbox"],
                },
              }
            : {}),
        },
      })
    }
  }
}
const project = projects.find((item) => item.name === selected)
if (!project) {
  throw new Error(
    `Select one TADAZZ_NQ_PROJECT: ${projects.map((item) => item.name).join(", ")}`,
  )
}

export default defineConfig({
  ...externalParity,
  testMatch: "number-quest-native.spec.ts",
  outputDir: path.join(evidence, "browser"),
  timeout: 600_000,
  globalTimeout: 660_000,
  workers: 1,
  retries: 0,
  projects: [project],
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(evidence, "browser-report.json") }],
  ],
  use: {
    ...externalParity.use,
    // Retain actual motion. Capture does not rewrite native theme CSS or CSP.
    reducedMotion: "no-preference",
    video: { mode: "on", size: { width: 960, height: 720 } },
    trace: "retain-on-failure",
    screenshot: "off",
  },
})
