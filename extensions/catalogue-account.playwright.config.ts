import { defineConfig } from "@playwright/test"
import siteConfig from "./site.playwright.config"

process.env.TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED = "true"

export default defineConfig({
  ...siteConfig,
  testDir: "src/site/tests/catalogue-account",
  outputDir: "../work/catalogue-account/traces",
  reporter: [
    ["list"],
    ["json", { outputFile: "../work/catalogue-account/browser-results.json" }],
  ],
})
