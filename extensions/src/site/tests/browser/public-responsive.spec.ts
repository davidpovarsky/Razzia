import { expect, test } from "@playwright/test"

for (const language of ["he", "en"]) {
  for (const width of [390, 820, 1024, 1440]) {
    test(`public layout: ${language} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/?view=custom&lng=${language}`)
      const form = page.locator(".site-contact-form")
      await expect(form).toBeVisible()
      const bounds = await form.locator(".tds-input").evaluateAll((fields) =>
        fields.map((field) => {
          const { x, width: fieldWidth } = field.getBoundingClientRect()

          return { x, width: fieldWidth }
        }),
      )
      expect(bounds.length).toBeGreaterThan(3)
      for (const field of bounds) {
        expect(Math.abs(field.x - bounds[0].x)).toBeLessThanOrEqual(1)
        expect(Math.abs(field.width - bounds[0].width)).toBeLessThanOrEqual(1)
      }
      const header = page.locator(".site-header")

      if (width <= 1200) {
        await header.locator(".mobile-menu").click()
        await expect(header.locator(".mobile-nav")).toBeVisible()
        await expect(header.locator('a[href="/login"]:visible')).toHaveCount(1)
        await expect(header.locator(".mobile-signup")).toBeVisible()
        const signup = await header.locator(".mobile-signup").boundingBox()
        expect(signup!.width).toBeLessThan(width - 32)
      }

      const footer = page.locator(".site-footer")
      await expect(footer).toBeVisible()
      await expect(footer.locator(".site-policy-links")).toHaveCount(1)

      if (language === "he") {
        await expect(
          footer.getByText("חיבורי AI", { exact: true }),
        ).toBeVisible()
        await expect(
          footer.getByText("מדיניות פרטיות", { exact: true }),
        ).toBeVisible()
      }

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1)
    })
  }
}

for (const language of ["he", "en"]) {
  for (const width of [390, 820]) {
    test(`privacy layout and choice: ${language} ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 })
      const requests: string[] = []
      await page.route("**/api/activity/collect", async (route) => {
        const method = route.request().method()
        requests.push(method)
        await route.fulfill({
          status: 200,
          json:
            method === "GET"
              ? { enabled: true, consentRequired: true, allowedCampaigns: [] }
              : {},
        })
      })
      await page.goto(`/?lng=${language}`)
      const card = page.locator(".activity-privacy-card")
      await expect(card).toBeVisible()
      const bounds = (await card.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1)

      if (width === 390) {
        expect(900 - bounds.y - bounds.height).toBeGreaterThanOrEqual(75)
      }

      await page.screenshot({ path: testInfo.outputPath("consent.png") })
      await card
        .getByRole("button", {
          name: language === "he" ? "חיוני בלבד" : "Essential only",
          exact: true,
        })
        .click()
      await expect(card).toHaveCount(0)
      await expect(page.locator(".activity-privacy-trigger")).toHaveCount(0)
      expect(
        await page.evaluate(() =>
          localStorage.getItem("tadazz.activity.preference.v1"),
        ),
      ).toBe("denied")
      await expect.poll(() => requests.includes("DELETE")).toBe(true)
      expect(requests).not.toContain("POST")
      const preference = page.locator(".site-footer .footer-privacy-preference")
      await expect(preference).toBeVisible()
      await preference.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath("footer.png") })
      await preference.click()
      await expect(card).toBeVisible()
      await card
        .getByRole("button", {
          name: language === "he" ? "סגירה" : "Close",
          exact: true,
        })
        .click()
      await expect(card).toHaveCount(0)
    })
  }
}

test("measurement notice waits until a game preview closes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route("**/api/activity/collect", (route) =>
    route.fulfill({
      status: 200,
      json: { enabled: true, consentRequired: true, allowedCampaigns: [] },
    }),
  )
  await page.goto("/?view=store&lng=en")
  const card = page.locator(".activity-privacy-card")
  await expect(card).toBeVisible()
  await page
    .locator('[data-catalogue-card="great-guessoff"]')
    .getByRole("button", { name: "Preview" })
    .click()

  const picker = page.getByTestId("game-preview-slide-picker")
  await expect(picker).toBeEnabled({ timeout: 60_000 })
  await expect(card).toHaveCount(0)
  await picker.selectOption({ index: 3 })
  await expect(picker).toBeEnabled()
  const chosen = Number(await picker.inputValue())
  // A real pointer click: anything covering the control makes this fail.
  await page.getByTestId("game-preview-next").click()
  await expect
    .poll(async () => Number(await picker.inputValue()))
    .toBeGreaterThan(chosen)

  await page.keyboard.press("Escape")
  await expect(card).toBeVisible()
})
