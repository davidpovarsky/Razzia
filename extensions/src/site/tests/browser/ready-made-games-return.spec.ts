import { expect, test, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)

async function expectReturnedFilters(page: Page) {
  const gallery = page.getByRole("region", { name: "Ready-made games" })
  await expect(gallery).toBeVisible()
  await expect(gallery.getByLabel("Occasion")).toHaveValue("family")
  await expect(
    gallery.getByRole("button", { name: "Quiz & Party Games" }),
  ).toHaveAttribute("aria-pressed", "true")
  await expect(
    gallery.getByRole("searchbox", { name: "Search games" }),
  ).toHaveValue("Guess")
  const trigger = gallery.locator(".catalogue-filter-trigger")
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  await trigger.click()
  await expect(gallery.getByLabel("Duration", { exact: true })).toHaveValue(
    "short",
  )
  await expect(gallery.getByLabel("Who is playing?")).toHaveValue("Families")
  await expect(gallery.getByLabel("Game format")).toHaveValue("Trivia")
  await expect(gallery.locator("[data-catalogue-card]")).toHaveCount(1)
  await expect(
    gallery.locator('[data-catalogue-card="great-guessoff"]'),
  ).toBeVisible()
}

test("public catalogue preserves same-visit filters on product and preview return, then clears a new visit", async ({
  page,
}) => {
  const errors: string[] = []
  page.on("pageerror", (error) => {
    errors.push(error.message)
  })
  await page.setViewportSize({ width: 1363, height: 936 })
  await page.goto("/?view=store&occasion=family&lng=en")
  const gallery = page.getByRole("region", { name: "Ready-made games" })
  await expect(gallery).toBeVisible()
  await gallery.getByRole("button", { name: "Quiz & Party Games" }).click()
  await gallery.getByRole("searchbox", { name: "Search games" }).fill("Guess")
  await gallery.locator(".catalogue-filter-trigger").click()
  await gallery.getByLabel("Duration", { exact: true }).selectOption("short")
  await gallery.getByLabel("Who is playing?").selectOption("Families")
  await gallery.getByLabel("Game format").selectOption("Trivia")
  const card = gallery.locator('[data-catalogue-card="great-guessoff"]')
  await expect(gallery.locator("[data-catalogue-card]")).toHaveCount(1)
  await expect(card).toBeVisible()
  await card.locator(".catalogue-title-link").click()
  await expect(page).toHaveURL(/\?view=product&game=great-guessoff$/u)
  await page.getByRole("button", { name: "Games", exact: true }).click()
  await expect(page).toHaveURL(/\?view=store&occasion=family$/u)
  await expectReturnedFilters(page)

  await gallery.locator('[data-catalogue-preview="great-guessoff"]').click()
  await expect(page).toHaveURL(/\?view=preview&game=great-guessoff$/u)
  await expect(page.getByTestId("marketing-native-demo")).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\?view=store&occasion=family$/u)
  await expectReturnedFilters(page)

  await page
    .locator(".site-header")
    .getByRole("button", { name: "How it works", exact: true })
    .click()
  await expect(page).toHaveURL(/\?view=how$/u)
  await page
    .locator(".site-header")
    .getByRole("button", { name: "Ready-made games", exact: true })
    .click()
  await expect(page).toHaveURL(/\?view=store$/u)
  await expect(gallery).toBeVisible()
  await expect(gallery.getByLabel("Occasion")).toHaveValue("")
  await expect(
    gallery.getByRole("button", { name: "All games", exact: true }),
  ).toHaveAttribute("aria-pressed", "true")
  await expect(
    gallery.getByRole("searchbox", { name: "Search games" }),
  ).toHaveValue("")
  await expect(gallery.locator(".filter-count")).toHaveCount(0)
  await gallery.locator(".catalogue-filter-trigger").click()
  await expect(gallery.getByLabel("Duration", { exact: true })).toHaveValue("")
  await expect(gallery.getByLabel("Who is playing?")).toHaveValue("")
  await expect(gallery.getByLabel("Game format")).toHaveValue("")
  expect(errors).toEqual([])
})

test("returning from a game restores the public gallery's scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 650 })
  await page.goto("/?view=store&lng=en")
  const titles = page.locator(".store-grid .catalogue-title-link")
  const title = titles.last()
  await title.scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(200)
  await title.click()
  await expect(page).toHaveURL(/view=product/u)
  await page.getByRole("button", { name: "Games", exact: true }).click()
  await expect(page).toHaveURL(/view=store/u)
  await expect
    .poll(async () =>
      Math.abs((await page.evaluate(() => window.scrollY)) - before),
    )
    .toBeLessThan(30)
  await expect(title).toBeInViewport()
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
]) {
  test(`experience filters remain visible and operable at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.goto("/?view=store&lng=en")
    const gallery = page.getByRole("region", { name: "Ready-made games" })
    const stories = gallery.getByRole("button", {
      name: "Story-Building Games",
    })
    await expect(stories).toBeVisible()
    await stories.focus()
    await page.keyboard.press("Enter")
    await expect(stories).toHaveAttribute("aria-pressed", "true")
    await expect(gallery.locator("[data-catalogue-card]")).toHaveCount(2)
    await gallery.getByLabel("Occasion").selectOption("staff")
    const office = gallery.locator('[data-catalogue-card="office-plot-twist"]')
    await expect(office).toBeVisible()
    await expect(office.getByRole("button", { name: "Preview" })).toBeVisible()
    await expect(
      office.getByRole("button", { name: "Use this game" }),
    ).toBeVisible()
    await expect(gallery.locator("[data-catalogue-card]")).toHaveCount(1)
    await gallery.getByRole("button", { name: "Quiz & Party Games" }).click()
    await expect(
      gallery.locator('[data-catalogue-card="staff-party"]'),
    ).toBeVisible()
    await expect(gallery.locator("[data-catalogue-card]")).toHaveCount(1)
  })
}

test("public and Studio galleries share the order, experience filters and dedicated cover", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const gallery = page.getByRole("region", { name: "Ready-made games" })
  const cards = gallery.locator("[data-catalogue-card]")
  const ids = () =>
    cards.evaluateAll((entries) =>
      entries.map((entry) => entry.getAttribute("data-catalogue-card")),
    )
  const cover = gallery.locator('[data-catalogue-cover="great-guessoff"] img')
  const coverUrl = "/tadazz-show/great-guessoff/cover.webp"

  await page.goto("/?view=store&lng=en")
  await expect(
    gallery.getByRole("button", { name: "All games", exact: true }),
  ).toHaveAttribute("aria-pressed", "true")
  await expect(cover).toHaveAttribute("src", coverUrl)
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  const publicOrder = await ids()
  const throughYears = publicOrder.indexOf("through-the-years")
  expect(throughYears).toBeGreaterThanOrEqual(0)
  expect(publicOrder.slice(throughYears, throughYears + 3)).toEqual([
    "through-the-years",
    "office-plot-twist",
    "the-big-12",
  ])

  const email = `catalogue-layout-${randomUUID()}@example.invalid`
  const password = "Local-only-catalogue-password-2026"
  const account = { email, password }
  const registration = await request.post("/api/accounts/register", {
    data: account,
  })
  expect(registration.ok()).toBe(true)
  const { code } = (
    JSON.parse(readFileSync(mail, "utf8")) as Record<string, { code: string }>
  )[email]
  const verification = await request.post("/api/accounts/verify", {
    data: { ...account, code },
  })
  expect(verification.ok()).toBe(true)
  const login = await request.post("/api/accounts/login", { data: account })
  expect(login.ok()).toBe(true)
  const { token } = (await login.json()) as { token: string }
  await page.addInitScript(
    (value) => localStorage.setItem("token", value),
    token,
  )

  await page.goto("/studio/create?lng=en")
  await page
    .getByRole("link", { name: "Story-Building Games", exact: true })
    .click()
  await expect(page).toHaveURL(/\/studio\/explore\?experience=story$/u)
  await expect(
    gallery.getByRole("button", { name: "Story-Building Games", exact: true }),
  ).toHaveAttribute("aria-pressed", "true")
  await expect(cards).toHaveCount(2)
  expect(new Set(await ids())).toEqual(new Set(["story", "office-plot-twist"]))
  await expect(cards.locator('[data-game-experience="story"]')).toHaveText([
    "Story-Building Games",
    "Story-Building Games",
  ])

  await gallery.getByRole("button", { name: "All games", exact: true }).click()
  await expect.poll(ids).toEqual(publicOrder)
  await expect(cover).toHaveAttribute("src", coverUrl)
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
})
