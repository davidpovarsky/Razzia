import { expect, test } from "@playwright/test"

test("home hero plays all five scenes and keeps the existing primary actions", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.install()
  await page.goto("/?lng=en")
  const hero = page.locator(".homepage-show-preview")
  await expect(hero).toBeVisible()
  await expect(hero).toHaveAttribute("data-phase", "question")
  await expect(hero).toHaveAttribute("data-paused", "true")
  await expect(
    page.getByRole("heading", { name: "Make it a show." }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Find a game", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Create your own", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Try a free demo" }),
  ).toBeVisible()
  await expect(hero.locator(".homepage-show-number")).toHaveText([
    "01",
    "02",
    "03",
    "04",
  ])
  await expect(hero.locator(".is-correct")).toHaveCount(0)

  await hero.getByRole("button", { name: "Play gameshow preview" }).click()
  await page.clock.runFor(4200)
  await expect(hero).toHaveAttribute("data-phase", "timer")
  await expect(hero.locator(".is-correct")).toHaveCount(0)
  await page.clock.runFor(4000)
  await expect(hero).toHaveAttribute("data-phase", "answer")
  await expect(hero.locator(".is-correct")).toContainText("04")
  await expect(hero.locator(".is-correct")).toHaveCSS(
    "color",
    "rgb(23, 17, 43)",
  )
  await page.clock.runFor(3600)
  await expect(hero).toHaveAttribute("data-phase", "leaderboard")
  await expect(
    hero.locator(".homepage-show-row .homepage-show-fit"),
  ).toHaveText(["Sarah Cohen", "David Levy", "Rachel Green"])
  await expect(hero.locator(".homepage-show-score strong")).toHaveText([
    "1,250",
    "1,180",
    "940",
  ])
  await page.clock.runFor(2500)
  await expect(hero).toHaveAttribute("data-phase", "winner")
  await expect(hero.locator(".homepage-show-winner-name")).toHaveText(
    "SARAH COHEN!",
  )
  await expect(hero.locator(".homepage-show-winner-points")).toHaveText(
    "1,250 POINTS",
  )
  await page.clock.runFor(6000)
  await expect(hero).toHaveAttribute("data-phase", "question")

  await hero.getByRole("button", { name: "Pause gameshow preview" }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      hero.locator(".homepage-show-fit").evaluateAll((elements) =>
        elements.every((element) => {
          const text = element.querySelector("span")

          return (
            text !== null &&
            text.scrollHeight <= element.clientHeight + 1 &&
            text.scrollWidth <= element.clientWidth + 1
          )
        }),
      ),
    )
    .toBe(true)
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    )
    .toBe(true)
  await page.getByRole("button", { name: "Find a game", exact: true }).click()
  await expect(page).toHaveURL(/view=store/)
  await expect(hero).toHaveCount(0)
})
