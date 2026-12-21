import { defineConfig } from "@playwright/test"
import { createHmac } from "node:crypto"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

if (process.platform !== "linux" || process.env.TADAZZ_REMOTE_QA !== "1") {
  throw new Error("External parity QA requires an isolated Linux worktree")
}

const root = path.resolve(import.meta.dirname, "../..")
const evidence = path.join(root, ".parity-evidence")
const config = path.join(evidence, "config")
for (const name of ["quizz", "media", "extensions/quizzes", "runtime-tls"]) {
  fs.mkdirSync(path.join(config, name), { recursive: true })
}
const key = path.join(config, "runtime-tls/runtime.key")
const cert = path.join(config, "runtime-tls/runtime.crt")

if (!fs.existsSync(key) || !fs.existsSync(cert)) {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1",
    ],
    { stdio: "ignore", timeout: 30000 },
  )
  fs.chmodSync(key, 0o600)
}

const secret = "external-parity-qa-not-production-20261208"
const common = {
  CONFIG_PATH: config,
  TADAZZ_REMOTE_QA: "1",
  VITE_TADAZZ_INLINE_GAME_PREVIEW: "true",
  VITE_TADAZZ_THEME_BUILDER_ENABLED: "true",
  TADAZZ_ACCOUNTS_ENABLED: "true",
  TADAZZ_SITE_ENABLED: "true",
  TADAZZ_PACKAGE_INSTALLER_ENABLED: "true",
  TADAZZ_PACKAGE_RUNTIME_ENABLED: "true",
  TADAZZ_THEME_INSTALLER_ENABLED: "true",
  TADAZZ_INLINE_GAME_PREVIEW_ENABLED: "true",
  TADAZZ_APPLICATION_PREVIEW_DIR: path.join(
    root,
    "packages/web/dist/tadazz-application-runtime",
  ),
  TADAZZ_PACKAGE_PARENT_ORIGIN: "http://127.0.0.1:3290",
  TADAZZ_PACKAGE_RUNTIME_ORIGIN: "https://localhost:3292",
  JWT_SECRET: secret,
  SOCKET_PORT: "3291",
  SOCKET_HOST: "127.0.0.1",
  WEB_PORT: "3290",
  GAME_SPEED: "1",
  RESEND_API_KEY: "qa-no-network",
  TADAZZ_AUTH_EMAIL_FROM: "qa@example.invalid",
}

export default defineConfig({
  testDir: "tests",
  testMatch: "external-parity.spec.ts",
  outputDir: path.join(evidence, "browser"),
  timeout: 600000,
  expect: { timeout: 20000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(evidence, "browser-report.json") }],
  ],
  use: {
    baseURL: "http://127.0.0.1:3290",
    ignoreHTTPSErrors: true,
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 20000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 1000 },
        launchOptions: {
          executablePath:
            process.env.TADAZZ_CHROME ??
            (process.env.CI ? undefined : "/opt/credit-monitor/browser/chrome"),
          args: ["--no-sandbox"],
        },
      },
    },
    {
      name: "webkit-tablet",
      use: {
        browserName: "webkit",
        viewport: { width: 1024, height: 768 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command:
        "node --import tsx ../../scripts/qa/start-external-parity-server.ts",
      cwd: path.join(root, "packages/socket"),
      url: "http://127.0.0.1:3291/api/health",
      env: common,
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command:
        "node --experimental-strip-types node_modules/vite/bin/vite.js preview --config ../../extensions/site.vite.config.ts --configLoader runner --host 127.0.0.1 --port 3290 --strictPort",
      cwd: path.join(root, "packages/web"),
      url: "http://127.0.0.1:3290",
      env: common,
      reuseExistingServer: false,
    },
    {
      command:
        "node --import ./extensions/node_modules/tsx/dist/loader.mjs scripts/qa/external-parity-runtime.ts",
      cwd: root,
      url: "https://localhost:3292/health",
      ignoreHTTPSErrors: true,
      env: {
        ...common,
        TADAZZ_RUNTIME_CAPABILITY_SECRET: createHmac("sha256", secret)
          .update("tadazz-package-runtime-v1")
          .digest("hex"),
      },
      reuseExistingServer: false,
    },
  ],
})
