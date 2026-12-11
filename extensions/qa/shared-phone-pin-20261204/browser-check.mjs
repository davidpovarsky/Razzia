import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
const repo = fileURLToPath(new URL("../../../", import.meta.url))
const evidence = path.join(repo, ".shared-pin-evidence/browser-final")
fs.mkdirSync(evidence, { recursive: true })
const webRequire = createRequire(path.join(repo, "packages/web/package.json"))
const extRequire = createRequire(path.join(repo, "extensions/package.json"))
const { createServer } = await import(webRequire.resolve("vite"))
const react = (await import(webRequire.resolve("@vitejs/plugin-react"))).default
const tailwind = (await import(webRequire.resolve("@tailwindcss/vite"))).default
const playwright = await import(extRequire.resolve("@playwright/test"))
const { chromium } = playwright.default ?? playwright
const dependencies = path.dirname(
  fs.realpathSync(path.join(repo, "node_modules")),
)
const server = await createServer({
  configFile: false,
  root: repo,
  logLevel: "error",
  publicDir: path.join(dependencies, "packages/web/public"),
  cacheDir: path.join(evidence, "vite-cache"),
  plugins: [react(), tailwind()],
  resolve: {
    alias: {
      "@razzia/common": path.join(repo, "packages/common/src"),
      "@razzia/extensions": path.join(repo, "extensions/src"),
      "@razzia/web": path.join(repo, "packages/web/src"),
      "@razzia/socket": path.join(repo, "packages/socket/src"),
    },
  },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo, dependencies] } },
})
const results = [],
  errors = []
let browser = undefined

try {
  await server.listen()
  const port = server.httpServer.address().port
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())

    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
      return route.abort()
    }

    return route.continue()
  })
  await page.goto(
    "http://127.0.0.1:" +
      port +
      "/extensions/qa/shared-phone-pin-20261204/fixture.html",
    { waitUntil: "domcontentloaded", timeout: 30000 },
  )
  await page.waitForFunction(
    () => typeof window.renderPinFixture === "function",
    { timeout: 30000 },
  )
  const themes = await page.evaluate(() => window.pinThemes)
  const inspect = async (config) => {
    const projected = await page.evaluate(
      (qaConfig) => window.renderPinFixture(qaConfig),
      config,
    )
    await page.waitForTimeout(40)
    const actual = await page.evaluate(() => {
      const phone = document.querySelector(
        '[data-testid="tadazz-lobby-phone"], [data-testid="room-dial-number"]',
      )
      const pin = document.querySelector(
        '[data-testid="tadazz-lobby-pin"], [data-testid="room-pin"]',
      )
      const card = document.querySelector(".tz-phone-lobby-card")
      const details = document.querySelector(
        '[data-testid="tadazz-phone-lobby-details"]',
      )
      const bounds = (node) =>
        node
          ? {
              x: node.getBoundingClientRect().x,
              y: node.getBoundingClientRect().y,
              right: node.getBoundingClientRect().right,
              bottom: node.getBoundingClientRect().bottom,
              width: node.getBoundingClientRect().width,
              height: node.getBoundingClientRect().height,
            }
          : null

      return {
        phone: phone?.textContent?.trim(),
        pin: pin?.textContent?.trim(),
        phoneBounds: bounds(phone),
        pinBounds: bounds(pin),
        cardBounds: bounds(card),
        detailsBounds: bounds(details),
        width: innerWidth,
        height: innerHeight,
        pinCount: document.querySelectorAll(
          '[data-testid="tadazz-lobby-pin"], [data-testid="room-pin"]',
        ).length,
      }
    })
    const expectedPin = config.locked ? "######" : "246810"
    const geometry =
      actual.phoneBounds &&
      actual.pinBounds &&
      actual.pinBounds.y >= actual.phoneBounds.bottom - 1 &&
      actual.pinBounds.width > 0 &&
      actual.pinBounds.height > 0 &&
      actual.pinBounds.x >= -1 &&
      actual.pinBounds.right <= actual.width + 1 &&
      actual.pinBounds.y >= 0 &&
      actual.pinBounds.bottom <= actual.height + 1
    const readable = actual.width > 390 || actual.pinBounds?.height >= 14
    const separateRoster =
      !config.roster ||
      Boolean(
        actual.cardBounds &&
        actual.detailsBounds &&
        actual.detailsBounds.y >= actual.cardBounds.bottom,
      )
    const passed =
      readable &&
      separateRoster &&
      actual.pin === expectedPin &&
      actual.pinCount === 1 &&
      projected.directory.pinRequired === true &&
      projected.directory.showPin === true &&
      Boolean(geometry)
    const result = {
      ...config,
      passed,
      actual,
      directory: projected.directory,
    }
    results.push(result)

    return result
  }
  for (const theme of themes) {
    for (const role of ["manager", "spectator"]) {
      for (const mode of ["phone-only", "both"]) {
        await inspect({ ...theme, role, mode })
      }
    }
  }
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    for (const id of ["family-mixup", "razzia-native", "classic"]) {
      const theme = themes.find(
        (item) =>
          item.id === id ||
          (id === "razzia-native" && item.rendererId === "razzia-native-stage"),
      )

      if (!theme) {
        continue
      }

      for (const mode of ["phone-only", "both"]) {
        const result = await inspect({
          ...theme,
          role: "spectator",
          mode,
          language: "he",
          region: "il",
        })

        if (mode === "phone-only") {
          const file = "pin-" + theme.id + "-" + viewport.width + ".jpg"
          await page.screenshot({
            path: path.join(evidence, file),
            type: "jpeg",
            quality: 70,
          })
          result.screenshot = file
        }
      }
    }
  }
  const theme = themes.find((item) => item.id === "family-mixup") ?? themes[0]
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const role of ["manager", "spectator"]) {
    await inspect({ ...theme, role, mode: "phone-only", roster: true })
  }
  await inspect({
    ...theme,
    role: "spectator",
    mode: "phone-only",
    locked: true,
  })
  await page.evaluate(
    (qaTheme) =>
      window.renderPinFixture({
        ...qaTheme,
        role: "manager",
        mode: "phone-only",
        settings: true,
      }),
    theme,
  )
  const checkbox = page.getByRole("checkbox", {
    name: "Show room PIN",
    exact: true,
  })
  const disabled = await checkbox.isDisabled(),
    checked = await checkbox.isChecked()
  results.push({
    kind: "settings-legacy-false",
    passed: disabled && checked,
    disabled,
    checked,
  })
  const receipt = {
    sourceBase: "0bbde3f0ed0cddb74112b71ac9d187f3c7ad315e",
    scope:
      "Synthetic real presentation components; no actual PSTN or authenticated room",
    browser: await browser.version(),
    themes,
    tests: results.length,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed),
    pageErrors: errors,
    results,
  }
  fs.writeFileSync(
    path.join(evidence, "browser-results.json"),
    JSON.stringify(receipt, null, 2) + "\n",
  )
  console.log(
    JSON.stringify({
      tests: receipt.tests,
      passed: receipt.passed,
      themes: themes.length,
      failures: receipt.failed,
      pageErrors: errors,
    }),
  )

  if (receipt.failed.length || errors.length) {
    process.exitCode = 1
  }
} catch (error) {
  fs.writeFileSync(
    path.join(evidence, "browser-error.json"),
    JSON.stringify(
      { error: String(error), stack: error.stack, pageErrors: errors, results },
      null,
      2,
    ) + "\n",
  )
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  await server.close()
}
