import { expect, type Page } from "@playwright/test"
import { t } from "@razzia/e2e/utils/i18n"

export const typePin = async (page: Page, pin: string) => {
  await page.goto("/game")
  await page
    .getByRole("textbox", { name: t("game:pinDigit", { position: 1 }) })
    .click()
  await page.keyboard.type(pin)
}

export const enterPin = async (page: Page, pin: string) => {
  await typePin(page, pin)
  await page
    .getByRole("button", {
      name: t("Join game", { ns: "tadazzSite", defaultValue: "Join game" }),
      exact: true,
    })
    .click()
}

export const joinGame = async (page: Page, pin: string, username: string) => {
  await page.goto(`/?pin=${pin}`)
  await page.getByPlaceholder(t("game:usernamePlaceholder")).fill(username)
  await page.getByRole("button", { name: t("common:submit") }).click()
  await expect(page.getByText(t("game:waitingForPlayers"))).toBeVisible()
}

export const answer = async (page: Page, label: string) => {
  const choices = Array.from({ length: 5 }, (_, index) => {
    const number = index + 1
    const photoCaption = page
      .getByTestId(`photo-card-caption-${index}`)
      .or(page.locator("span.sr-only"))
      .and(page.getByText(label, { exact: true }))
    const photoChoice = page
      .getByTestId(`photo-card-choice-${index}`)
      .and(page.getByRole("button"))
      .filter({ has: photoCaption })

    return page
      .getByRole("button", { name: `${number} ${label}`, exact: true })
      .or(
        page.getByRole("button", { name: `${number}. ${label}`, exact: true }),
      )
      .or(photoChoice)
  })
  await choices.reduce((matches, choice) => matches.or(choice)).click()
}

export const confirm = async (page: Page) => {
  await page.getByRole("button", { name: t("game:confirm") }).click()
}

export const expectPoints = async (page: Page, points: number) => {
  await expect(page.getByText(String(points), { exact: true })).toBeVisible()
}
