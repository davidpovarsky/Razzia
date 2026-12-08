/** Focused real-UI privacy disclosure check. Isolated loopback fixture only. */
import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const base = process.env.ACTIVITY_PRIVACY_BASE
const output = process.env.ACTIVITY_PRIVACY_OUTPUT

if (
  process.env.NODE_ENV !== "test" ||
  !base ||
  !/^http:\/\/127\.0\.0\.1:\d+$/u.test(base) ||
  !output ||
  !process.env.ACTIVITY_BROWSER_EXECUTABLE
) {
  throw new Error("Explicit isolated test URL, output and browser are required")
}

mkdirSync(output, { recursive: true })
const require = createRequire(
  new URL("../../extensions/package.json", import.meta.url),
)
const { chromium, expect } = require("@playwright/test")
const checks = [],
  pageErrors = [],
  screenshots = []
let browser = undefined,
  stage = "start",
  failed = undefined
const bounded = async (promise, label, ms = 12000) => {
  let timer = undefined

  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
const progress = (name) => {
  stage = name
  console.log(JSON.stringify({ stage, at: new Date().toISOString() }))
}
const capture = async (page, name) => {
  progress(`capture-${name}`)
  await bounded(
    page.evaluate(() => document.fonts.ready.then(() => true)),
    "font-ready-timeout",
  )
  await bounded(page.bringToFront(), "foreground-timeout")
  await page.screenshot({
    path: resolve(output, name),
    fullPage: false,
    animations: "disabled",
    timeout: 15000,
  })
  screenshots.push(name)
}

try {
  browser = await chromium.launch({
    executablePath: process.env.ACTIVITY_BROWSER_EXECUTABLE,
    headless: true,
    timeout: 30000,
  })
  {
    const localesToCheck = [
      {
        lng: "en",
        name: "Privacy preferences",
        link: "Privacy notice",
        decline: "Essential only",
        width: 1440,
        height: 1080,
        direction: "ltr",
      },
      {
        lng: "he",
        name: "העדפות פרטיות",
        link: "מדיניות פרטיות",
        decline: "חיוני בלבד",
        width: 390,
        height: 844,
        direction: "rtl",
      },
    ]
    async function checkNextLocale(localeIndex) {
      if (localeIndex >= localesToCheck.length) {
        return
      }

      const locale = localesToCheck[localeIndex]

      progress(`${locale.lng}-fresh-context`)
      const context = await browser.newContext({
        viewport: { width: locale.width, height: locale.height },
        locale: locale.lng === "he" ? "he-IL" : "en-GB",
        timezoneId: "Asia/Jerusalem",
      })
      let optionalPosts = 0
      const page = await context.newPage()
      page.setDefaultTimeout(15000)
      page.setDefaultNavigationTimeout(30000)
      page.on("pageerror", (error) => pageErrors.push(error.message))
      page.on("request", (request) => {
        if (
          new URL(request.url()).pathname === "/api/activity/collect" &&
          request.method() === "POST"
        ) {
          optionalPosts += 1
        }
      })
      await page.goto(`${base}/login?lng=${locale.lng}`, {
        waitUntil: "domcontentloaded",
      })
      const region = page.getByRole("region", {
        name: locale.name,
        exact: true,
      })
      await expect(region).toBeVisible()
      const link = region.getByRole("link", { name: locale.link, exact: true })
      await expect(link).toHaveAttribute(
        "href",
        "/?view=privacy#legal-privacy-activity-measurement",
      )
      const details = region.locator("details")
      const summary = details.locator("summary")
      await expect(summary).toBeVisible()
      await summary.focus()
      await expect(summary).toBeFocused()
      await page.keyboard.press("Enter")
      await expect(details).toHaveAttribute("open", "")
      await expect(details).toContainText("30")
      await expect(details).toContainText("90")
      await expect(details).toContainText("365")
      const language = await details.evaluate((element) => ({
        lang: element.closest("[lang]")?.getAttribute("lang"),
        dir: getComputedStyle(element).direction,
      }))
      expect(language.lang).toBe(locale.lng)
      expect(language.dir).toBe(locale.direction)
      const noticeBody = details.getByRole("region")
      await noticeBody.focus()
      await expect(noticeBody).toBeFocused()
      await page.keyboard.press("PageDown")
      await expect
        .poll(() => noticeBody.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0)
      await noticeBody.evaluate((element) => {
        element.scrollTop = 0
      })
      const fits = await region.evaluate((element) => {
        const box = element.getBoundingClientRect()

        return (
          box.left >= 0 &&
          box.right <= innerWidth + 1 &&
          box.top >= 0 &&
          box.bottom <= innerHeight + 1
        )
      })
      expect(fits).toBe(true)
      await capture(page, `synthetic-privacy-notice-${locale.lng}.png`)
      expect(optionalPosts).toBe(0)
      expect(
        (await context.cookies(base)).some(
          (cookie) => cookie.name === "tadazz_activity_session",
        ),
      ).toBe(false)
      checks.push(
        `${locale.lng}: translated notice expands and scrolls from the keyboard, uses the correct language/direction, fits the viewport and creates no optional event or cookie`,
      )

      progress(`${locale.lng}-published-policy-link`)
      await link.focus()
      await expect(link).toBeFocused()
      await page.keyboard.press("Enter")
      await expect(page).toHaveURL(
        /\?view=privacy#legal-privacy-activity-measurement$/u,
      )
      const policyHeading = page.locator("#legal-privacy-activity-measurement")
      await expect(policyHeading).toBeVisible()
      const policy = policyHeading.locator("..")
      await expect(policy).toContainText("30")
      await expect(policy).toContainText("90")
      await expect(policy).toContainText("365")
      expect(
        await policy.evaluate((element) =>
          element.closest("[lang]")?.getAttribute("lang"),
        ),
      ).toBe("en")
      const decline = page.getByRole("button", {
        name: locale.decline,
        exact: true,
      })
      await decline.click()
      await expect(
        page.getByRole("region", { name: locale.name, exact: true }),
      ).toHaveCount(0)
      expect(optionalPosts).toBe(0)
      expect(
        (await context.cookies(base)).some(
          (cookie) => cookie.name === "tadazz_activity_session",
        ),
      ).toBe(false)

      if (locale.lng === "en") {
        await policyHeading.scrollIntoViewIfNeeded()
        await capture(page, "synthetic-published-privacy-policy.png")
      }

      checks.push(
        `${locale.lng}: keyboard-activated policy link reaches the published anchored disclosure; choosing essential only still creates no optional event or identifier`,
      )
      await bounded(context.close(), "context-close-timeout")

      return checkNextLocale(localeIndex + 1)
    }
    await checkNextLocale(0)
  }
  expect(pageErrors).toEqual([])
} catch (error) {
  failed = { stage, error: String(error), checks, pageErrors, screenshots }
  writeFileSync(
    resolve(output, "failure.json"),
    `${JSON.stringify(failed, null, 2)}\n`,
  )
  console.error(JSON.stringify({ failed: true, stage, error: String(error) }))
} finally {
  if (browser) {
    try {
      await bounded(browser.close(), "browser-close-timeout")
    } catch (error) {
      failed ??= {
        stage: "browser-close",
        error: String(error),
        checks,
        pageErrors,
        screenshots,
      }
      writeFileSync(
        resolve(output, "failure.json"),
        `${JSON.stringify(failed, null, 2)}\n`,
      )
    }
  }
}

if (failed) {
  process.exitCode = 1
} else {
  const sourceHashes = Object.fromEntries(
    [
      "extensions/src/site/web/marketing/legal-policies.public.ts",
      "extensions/src/site/web/activity/ActivityPrivacy.tsx",
    ].map((name) => [
      name,
      createHash("sha256")
        .update(readFileSync(resolve(root, name)))
        .digest("hex"),
    ]),
  )
  writeFileSync(
    resolve(output, "result.json"),
    `${JSON.stringify(
      {
        mode: "synthetic_isolated_privacy_disclosure_acceptance",
        completedAt: new Date().toISOString(),
        checks,
        pageErrors,
        screenshots,
        sourceHashes,
      },
      null,
      2,
    )}\n`,
  )
  console.log(JSON.stringify({ passed: true, checks: checks.length }))
}
