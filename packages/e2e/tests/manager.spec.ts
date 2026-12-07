import { expect, test } from "@razzia/e2e/utils/fixtures"
import { t } from "@razzia/e2e/utils/i18n"
import { loginManagerWithPassword } from "@razzia/e2e/utils/manager"

test("refuses a wrong manager password", async ({ page }) => {
  await page.goto("/manager")
  await page.getByPlaceholder(t("manager:passwordPlaceholder")).fill("wrong")
  await page.getByRole("button", { name: t("common:submit") }).click()

  await expect(
    page.getByText(t("errors:manager.invalidPassword")),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/manager$/u)
})

test("keeps the manager logged in after a reload", async ({ page }) => {
  await loginManagerWithPassword(page)
  await page.reload()

  await expect(page.getByText(t("manager:configurationsTitle"))).toBeVisible()
})

test("logs the manager out", async ({ page }) => {
  await loginManagerWithPassword(page)
  await page.getByRole("button", { name: t("manager:logout") }).click()

  await expect(page).toHaveURL(/\/manager$/u)
  await expect(
    page.getByPlaceholder(t("manager:passwordPlaceholder")),
  ).toBeVisible()

  await page.goto("/manager/config")

  await expect(page).toHaveURL(/\/manager$/u)
})

test("switches the language and keeps it after a reload", async ({ page }) => {
  await page.goto("/game")
  await page.getByRole("combobox", { name: t("common:changeLanguage") }).click()
  await page.getByRole("option", { name: t("common:language.fr") }).click()

  await expect(page.getByText(t("game:pinLabel", { lng: "fr" }))).toBeVisible()
  const join = page.getByRole("button", {
    name: "Rejoindre le jeu",
    exact: true,
  })
  const heading = page.getByRole("heading", {
    name: "Rejoindre un jeu",
    exact: true,
  })
  await expect(join).toBeVisible()
  await expect(heading).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Accueil", exact: true }),
  ).toBeVisible()

  await page.reload()

  await expect(page.getByText(t("game:pinLabel", { lng: "fr" }))).toBeVisible()
  await expect(join).toBeVisible()
  await expect(heading).toBeVisible()
})
