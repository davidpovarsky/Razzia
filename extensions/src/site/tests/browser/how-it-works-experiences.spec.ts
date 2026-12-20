import { expect, test } from "@playwright/test"

const quizCopy =
  "Everyone votes or answers questions using their phone. Watch the live results unfold, discover surprising answers and compete for the winning spot in scored games."
const storyCopy =
  "Everyone votes to decide who the characters are, what goes wrong and what happens next. Using the winning choices, your group creates and tells its own hilarious, unpredictable story."

for (const width of [390, 820, 1363]) {
  test(`explains the two experiences at ${width}px after the join instructions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 936 })
    await page.goto("/?view=how&lng=en")
    const experience = page.getByRole("region", { name: "Two ways to play" })
    const cards = experience.getByRole("article")

    await expect(cards).toHaveCount(2)
    await expect(cards.nth(0)).toHaveText(
      new RegExp(quizCopy.replaceAll(".", "\\."), "u"),
    )
    await expect(cards.nth(1)).toHaveText(
      new RegExp(storyCopy.replaceAll(".", "\\."), "u"),
    )
    await expect(cards.nth(1)).toContainText(
      "Same game. A different story every time.",
    )
    const instructions = page.getByText(
      "Guests call the displayed number and enter the room PIN, or join with their smartphones. You control the show.",
      { exact: true },
    )
    await expect(instructions).toBeVisible()
    expect(
      await instructions.evaluate((lastStep) =>
        Boolean(
          lastStep.compareDocumentPosition(
            (lastStep.getRootNode() as Document | ShadowRoot).querySelector(
              ".two-ways-to-play",
            )!,
          ) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
    ).toBe(true)

    const [first, second] = await Promise.all(
      [0, 1].map((index) => cards.nth(index).boundingBox()),
    )
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    if (first && second) {
      expect(Math.abs(first.width - second.width)).toBeLessThan(2)
      if (width <= 600) {
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height)
      } else {
        expect(Math.abs(first.y - second.y)).toBeLessThan(2)
        expect(second.x).toBeGreaterThanOrEqual(first.x + first.width)
      }
    }
    const images = experience.locator("img")
    await expect(images).toHaveCount(6)
    for (let index = 0; index < 6; index += 1) {
      const image = images.nth(index)
      await image.scrollIntoViewIfNeeded()
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0)
    }
    await expect(experience.getByRole("link")).toHaveCount(0)
  })
}

test("localizes the explanation in RTL without duplicating it on the home page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.goto("/?view=how&lng=he")
  const experience = page.getByRole("region", { name: "שתי דרכים לשחק" })
  await expect(experience).toHaveCSS("direction", "rtl")
  await expect(experience).toContainText("חידונים ומשחקי מסיבה")
  await expect(experience).toContainText("משחקי יצירת סיפורים")
  await expect(experience).toContainText("אותו משחק. בכל פעם סיפור אחר.")
  await page.goto("/?lng=he")
  await expect(experience).toHaveCount(0)
})
