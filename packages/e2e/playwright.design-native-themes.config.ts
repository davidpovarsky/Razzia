import { defineConfig, type Project } from "@playwright/test"
import path from "node:path"
import externalParity from "./playwright.external-parity.config"
import {
  nativeThemeProfile,
  nativeThemeViewports,
} from "./tests/helpers/design-native-theme-profiles"

// This import reuses the genuine native account/API, Vite app and HTTPS renderer.
// It creates native config/TLS files. Do not import or list tests outside a granted
// runtime slot. A fresh isolated native config/store is required for every cell.
const profile = nativeThemeProfile(process.env.TADAZZ_DESIGN_THEME ?? "")
const run = process.env.TADAZZ_DESIGN_RUN_ID ?? ""
const selected = process.env.TADAZZ_DESIGN_PROJECT ?? ""
if (!/^[a-z0-9-]{8,80}$/u.test(run)) {
  throw new Error(
    "Set a unique TADAZZ_DESIGN_RUN_ID for this allocated QA slot",
  )
}
const evidence = path.resolve(
  import.meta.dirname,
  "../../.parity-evidence/design-native-themes",
  profile.key,
  run,
)
const projects: Project[] = []
for (const browserName of ["chromium", "webkit"] as const) {
  for (const locale of ["en", "he"] as const) {
    for (const [device, viewport] of Object.entries(nativeThemeViewports)) {
      const touchDevice =
        device.startsWith("phone-") || device.startsWith("tablet-")
      projects.push({
        name: browserName + "-" + locale + "-" + device,
        metadata: {
          designTheme: profile.key,
          designLocale: locale,
          device,
          physicalDevice: false,
          originalJourneySource: "398e0ae1806e288672bb1bbad952c3813a060043",
        },
        use: {
          browserName,
          viewport,
          locale: locale === "he" ? "he-IL" : "en-GB",
          isMobile: touchDevice,
          hasTouch: touchDevice,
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
    "Select one TADAZZ_DESIGN_PROJECT: " +
      projects.map((item) => item.name).join(", "),
  )
}

export default defineConfig({
  ...externalParity,
  testMatch: "design-native-themes.spec.ts",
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
    // Retain real motion by default. A separately identified accessibility cell
    // may request reduced motion through native browser preferences only.
    reducedMotion:
      process.env.TADAZZ_DESIGN_REDUCED_MOTION === "1"
        ? "reduce"
        : "no-preference",
    video: { mode: "on", size: { width: 960, height: 720 } },
    trace: "retain-on-failure",
    screenshot: "off",
  },
})
