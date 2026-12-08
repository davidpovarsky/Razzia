import { expect, test, type Page } from "@playwright/test"

const viewports = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 820, height: 1180 },
  { width: 1363, height: 936 },
]

async function expectFaqBelowHeader(page: Page) {
  const heading = page.locator(".ux-faq > .section-title")
  await expect(heading).toBeVisible()
  await expect
    .poll(async () => {
      const target = await heading.boundingBox()
      const header = await page.locator(".site-header").boundingBox()

      return target && header ? target.y - header.y - header.height : -1
    })
    .toBeGreaterThanOrEqual(0)
  await expect(heading).toBeInViewport({ ratio: 1 })
}

const faqLinkLabels = { en: "View all FAQs", he: "לכל השאלות הנפוצות" }

for (const language of ["en", "he"] as const) {
  for (const viewport of viewports) {
    const label = `${language} ${viewport.width}x${viewport.height}`

    test(`FAQ destination is visible after site navigation and reload: ${label}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport)
      await page.goto(`/?lng=${language}`)
      const link = page.getByRole("link", {
        name: faqLinkLabels[language],
        exact: true,
      })
      await expect(link).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      expect(
        await page.evaluate(() =>
          Array.from(document.fonts).some(
            (font) => font.family.includes("Rubik") && font.status === "loaded",
          ),
        ),
      ).toBe(true)
      const href = await link.getAttribute("href")

      if (href === null) {
        throw new Error("The FAQ link did not render an href")
      }

      const destination = new URL(href, page.url())
      expect(destination.searchParams.get("faq")).toBe("1")
      await link.click()
      await expect(page).toHaveURL(/\?view=how&faq=1$/)
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        language === "he" ? "rtl" : "ltr",
      )
      await expectFaqBelowHeader(page)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: testInfo.outputPath("faq-navigation.png") })

      await page.reload()
      await expectFaqBelowHeader(page)
      await page.screenshot({ path: testInfo.outputPath("faq-reload.png") })
    })
  }
}
