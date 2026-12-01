import { expect, test } from "@playwright/test"
import { join } from "node:path"

test("merged homepage FAQs, localized controls and responsive show stay usable", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const playLabels = {
    en: "Play gameshow preview",
    fr: "Lancer l’aperçu du jeu",
    de: "Spielvorschau starten",
    es: "Reproducir la vista previa del concurso",
    it: "Avvia l’anteprima del gioco",
    ja: "ゲームショーのプレビューを再生",
    tr: "Yarışma önizlemesini oynat",
    vi: "Phát bản xem trước chương trình",
    he: "הפעלת התצוגה המקדימה של המופע",
  }
  for (const [locale, label] of Object.entries(playLabels)) {
    await page.goto(`/?lng=${locale}`)
    await expect(
      page
        .locator(".homepage-show-preview")
        .getByRole("button", { name: label, exact: true }),
    ).toBeVisible()
    await expect(page.locator(".ux-faq details")).toHaveCount(5)
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
      .toBe(true)
  }
  await page.goto("/?lng=en")
  const faqs = page.locator(".ux-faq")
  await faqs.locator("summary").nth(1).click()
  await expect(
    faqs.getByRole("link", { name: "Browse ready-made games" }),
  ).toHaveAttribute("href", /view=store/)
  await faqs.locator("summary").nth(2).click()
  await expect(faqs.getByRole("link", { name: "My Games" })).toHaveAttribute(
    "href",
    "/studio/games",
  )
  await faqs.locator("summary").nth(4).click()
  await expect(
    faqs.getByRole("link", { name: "Create a game" }),
  ).toHaveAttribute("href", /(?:studio|returnTo)/)
  await page.screenshot({
    path: join(info.outputDir, "homepage-desktop.png"),
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    )
    .toBe(true)
  await page.screenshot({
    path: join(info.outputDir, "homepage-mobile.png"),
    fullPage: true,
  })
})
