import { defineConfig } from "@playwright/test"
import path from "node:path"
import base from "./playwright.external-parity.config"

const root = path.resolve(import.meta.dirname, "../..")

export default defineConfig({
  ...base,
  testMatch: "native-family-entrance.spec.ts",
  outputDir: path.join(root, ".parity-evidence/family-entrance-browser"),
  timeout: 150000,
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: path.join(
          root,
          ".parity-evidence/family-entrance-report.json",
        ),
      },
    ],
  ],
  projects: base.projects?.filter((project) => project.name === "chromium"),
})
