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
          const { x, width } = field.getBoundingClientRect()
          return { x, width }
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
