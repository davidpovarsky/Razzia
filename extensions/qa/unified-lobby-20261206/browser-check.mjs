import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
const repo = fileURLToPath(new URL("../../../", import.meta.url))
const evidence = path.join(repo, ".unified-lobby-v4-evidence")
fs.mkdirSync(evidence, { recursive: true })
const webRequire = createRequire(path.join(repo, "packages/web/package.json"))
const extRequire = createRequire(path.join(repo, "extensions/package.json"))
const { createServer } = await import(webRequire.resolve("vite"))
const react = (await import(webRequire.resolve("@vitejs/plugin-react"))).default
const tailwind = (await import(webRequire.resolve("@tailwindcss/vite"))).default
const playwright = await import(extRequire.resolve("@playwright/test"))
const { chromium } = playwright.default ?? playwright
const dependencies = repo
const fontRoot = path.dirname(
  extRequire.resolve("@fontsource-variable/rubik/wght.css"),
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
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo, fontRoot] } },
})
const results = [],
  errors = []
let browser = undefined

try {
  await server.listen()
  const { port } = server.httpServer.address()
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  })
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on("response", (response) => {
    if (response.url().includes(".woff2") && response.status() >= 400) {
      errors.push(`Font HTTP ${response.status()}`)
    }
  })
  await page.route(
    "**/*",
    (route) =>
      new Promise((resolve) => {
        const url = new URL(route.request().url())

        if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
          resolve(route.abort())

          return
        }

        resolve(route.continue())
      }),
  )
  await page.goto(
    `http://127.0.0.1:${
      port
    }/extensions/qa/unified-lobby-20261206/fixture.html`,
    { waitUntil: "domcontentloaded", timeout: 30000 },
  )
  await page.waitForFunction(
    () => typeof window.renderPinFixture === "function",
    { timeout: 30000 },
  )
  const themes = await page.evaluate(() => window.pinThemes)
  const inspect = async (config) => {
    const projected = await page.evaluate(
      (fixtureConfig) => window.renderPinFixture(fixtureConfig),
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
      const website = document.querySelector('[data-testid="tadazz-lobby-url"]')
      const qr = document.querySelector("[data-qr-url]")
      const lines = Array.from(
        phone?.querySelectorAll("[data-room-dual-phone] bdi") ?? [],
      )
      const card = document.querySelector(
        ".tz-unified-lobby .tz-lobby-join, .fm-join-panel, .tdz-native-join-panel",
      )
      const details = document.querySelector(
        '[data-testid="tadazz-phone-lobby-details"], .fm-lobby > .tdz-live-lobby',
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
        phoneColor: phone && getComputedStyle(phone).color,
        pinColor: pin && getComputedStyle(pin).color,
        website: website?.textContent?.trim(),
        websiteBounds: bounds(website),
        qr: qr?.getAttribute("data-qr-url"),
        qrUrls: Array.from(document.querySelectorAll("[data-qr-url]"), (node) =>
          node.getAttribute("data-qr-url"),
        ),
        qrBounds: bounds(qr),
        lines: lines.map((n) => ({ text: n.textContent, bounds: bounds(n) })),
        background: card && getComputedStyle(card).background,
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
    const pinInBounds =
      actual.pinBounds &&
      actual.pinBounds.width > 0 &&
      actual.pinBounds.height > 0 &&
      actual.pinBounds.x >= -1 &&
      actual.pinBounds.right <= actual.width + 1 &&
      actual.pinBounds.y >= 0 &&
      actual.pinBounds.bottom <= actual.height + 1
    const geometry =
      pinInBounds &&
      (config.mode === "web-only" ||
        (actual.phoneBounds &&
          actual.pinBounds.y >= actual.phoneBounds.bottom - 1 &&
          actual.phoneBounds.x >= -1 &&
          actual.phoneBounds.right <= actual.width + 1))
    const readable = actual.width > 390 || actual.pinBounds?.height >= 14
    const separateRoster =
      !config.roster ||
      Boolean(
        actual.cardBounds &&
        actual.detailsBounds &&
        actual.detailsBounds.y >= actual.cardBounds.bottom,
      )
    const center = (b) => b.x + b.width / 2
    const noPhone = config.mode === "web-only"
    const dualAligned =
      actual.lines.length === 2 &&
      actual.lines[0].bounds &&
      actual.lines[1].bounds &&
      actual.phoneBounds &&
      actual.pinBounds &&
      Math.abs(
        center(actual.lines[0].bounds) - center(actual.lines[1].bounds),
      ) < 2 &&
      Math.abs(center(actual.phoneBounds) - center(actual.pinBounds)) < 2
    const singleAligned =
      actual.phoneBounds &&
      actual.pinBounds &&
      Math.abs(center(actual.phoneBounds) - center(actual.pinBounds)) < 2
    const aligned =
      noPhone || (config.singleRegion ? singleAligned : dualAligned)
    const formatOK =
      noPhone ||
      (config.singleRegion
        ? actual.phone ===
          (config.region === "il" ? "079-555-0000" : "020 7946 0000")
        : actual.lines.length === 2 &&
          actual.lines[0].text.startsWith("+972") &&
          actual.lines[1].text.startsWith("+44"))
    const qrExpected =
      config.mode !== "phone-only" && config.showQr !== false && !config.locked
    const qrOK = qrExpected
      ? actual.qrUrls.length >= 1 &&
        actual.qrUrls.every(
          (url) => url === "https://tadazz.com/game?pin=246810",
        )
      : actual.qrUrls.length === 0
    const websiteOK =
      config.mode === "phone-only"
        ? !actual.websiteBounds
        : actual.website === "tadazz.com/game" &&
          actual.websiteBounds &&
          actual.pinBounds &&
          Math.abs(center(actual.pinBounds) - center(actual.websiteBounds)) <
            2 &&
          actual.websiteBounds.y >= actual.pinBounds.bottom - 1
    const colorOK =
      noPhone ||
      (actual.phoneColor &&
        actual.pinColor &&
        actual.phoneColor !== actual.pinColor)
    const passed = Boolean(
      formatOK &&
      aligned &&
      qrOK &&
      websiteOK &&
      colorOK &&
      readable &&
      separateRoster &&
      actual.pin === expectedPin &&
      actual.pinCount === 1 &&
      geometry &&
      (noPhone
        ? !actual.phoneBounds && projected.directory.pinRequired !== true
        : projected.directory.pinRequired === true) &&
      projected.directory.showPin === true,
    )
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
    for (const region of ["il", "uk"]) {
      const single = await inspect({
        ...theme,
        role: "spectator",
        mode: "phone-only",
        region,
        singleRegion: true,
      })
      single.screenshot = `${theme.id}--single-${region}.jpg`
      await page.screenshot({
        path: path.join(evidence, single.screenshot),
        type: "jpeg",
        quality: 88,
      })
    }
    for (const mode of ["phone-only", "both", "web-only"]) {
      const result = await inspect({ ...theme, role: "spectator", mode })
      const file = `${theme.id}--${mode}.jpg`
      await page.screenshot({
        path: path.join(evidence, file),
        type: "jpeg",
        quality: 88,
      })
      result.screenshot = file
      console.log(theme.id, mode, result.passed)
    }
    const noqr = await inspect({
      ...theme,
      role: "spectator",
      mode: "both",
      showQr: false,
    })
    const withqr = results.find(
      (r) => r.id === theme.id && r.mode === "both" && r.showQr === undefined,
    )
    noqr.passed =
      noqr.passed && noqr.actual.background === withqr.actual.background
    await page.screenshot({
      path: path.join(evidence, `${theme.id}--no-qr.jpg`),
      type: "jpeg",
      quality: 88,
    })
  }
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    for (const id of ["family-mixup", "razzia-native", "tadazz-classic"]) {
      const theme = themes.find(
        (item) =>
          item.id === id ||
          (id === "razzia-native" && item.rendererId === "razzia-native-stage"),
      )

      if (!theme) {
        continue
      }

      for (const mode of ["phone-only", "both", "web-only"]) {
        const result = await inspect({
          ...theme,
          role: "spectator",
          mode,
          language: "he",
          region: "il",
        })

        if (mode === "phone-only") {
          const file = `pin-${theme.id}-${viewport.width}.jpg`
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
    (fixtureTheme) =>
      window.renderPinFixture({
        ...fixtureTheme,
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
    sourceBase: execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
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
    `${JSON.stringify(receipt, null, 2)}\n`,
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
    `${JSON.stringify(
      { error: String(error), stack: error.stack, pageErrors: errors, results },
      null,
      2,
    )}\n`,
  )
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  await server.close()
}
