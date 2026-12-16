import { expect, test, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const password = "Local-only-catalogue-password-2026"
const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const verificationCode = (email: string) =>
  (JSON.parse(readFileSync(mail, "utf8")) as Record<string, { code: string }>)[
    email
  ].code

async function selectGame(page: Page, catalogueId: string, title: string) {
  await page.goto(`/?view=product&game=${catalogueId}&lng=en`)
  await page.getByRole("button", { name: "Use this game", exact: true }).click()
  await expect(page).toHaveURL(/\/signup\?/u)
  await expect(page.locator(".account-selected-game")).toContainText(title)
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    `/?view=product&game=${catalogueId}&intent=edit`,
  )
}

async function expectEditableCopy(
  page: Page,
  {
    title,
    question,
    theme,
  }: { title: string; question: string; theme: string },
) {
  await expect(page).toHaveURL(/\/manager\/quizz\/[A-Za-z0-9_-]+$/u)
  const id = new URL(page.url()).pathname.split("/").at(-1)
  const token = await page.evaluate(() => localStorage.getItem("token"))
  const headers = { Authorization: `Bearer ${token}` }
  const native = await page.request.get(`/api/extensions/studio-games/${id}`, {
    headers,
  })
  expect(native.ok()).toBe(true)
  const { authoredShowJson } = (await native.json()) as {
    authoredShowJson: string
  }
  expect(JSON.parse(authoredShowJson)).toMatchObject({
    title,
    defaults: {
      showTheme: {
        id: theme,
        version: expect.stringMatching(/^\d+\.\d+\.\d+$/u),
      },
    },
  })
  expect(authoredShowJson).toContain(question)

  return id
}

test("an existing account resumes the selected game after a refresh interrupts the install response", async ({
  page,
  request,
}) => {
  const email = `catalogue-${randomUUID()}@example.invalid`
  expect(
    (
      await request.post("/api/accounts/register", {
        data: { email, password },
      })
    ).ok(),
  ).toBe(true)
  expect(
    (
      await request.post("/api/accounts/verify", {
        data: { email, password, code: verificationCode(email) },
      })
    ).ok(),
  ).toBe(true)

  const title = "The Great Family Mix-Up!"
  const copies: Array<{ quizzId: string; created: boolean }> = []
  const paused = Promise.withResolvers<undefined>()
  await page.route(
    "**/api/extensions/catalogue/family-mixup/install",
    async (route) => {
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      const copy = (await response.json()) as (typeof copies)[number]
      copies.push(copy)

      if (copies.length === 1) {
        // The server saved the game, but the browser has not received its receipt.
        // End the original request only after the user refreshes.
        await paused.promise
        await route.abort().catch(() => undefined)

        return
      }

      await route.fulfill({ response })
    },
  )

  await selectGame(page, "family-mixup", title)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page.getByLabel("Email address", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Log in and continue", exact: true })
    .click()

  try {
    await expect.poll(() => copies.length).toBe(1)
    await page.reload({ waitUntil: "domcontentloaded" })
  } finally {
    paused.resolve(undefined)
  }

  const id = await expectEditableCopy(page, {
    title,
    question: "What is this extremely zoomed-in object?",
    theme: "family-mixup",
  })
  expect(copies).toEqual([
    expect.objectContaining({ quizzId: id, created: true }),
    expect.objectContaining({ quizzId: id, created: false }),
  ])
})

test("verification opens the exact game selected by a new account", async ({
  page,
}) => {
  const title = "The Great Guess-off"
  const email = `catalogue-${randomUUID()}@example.invalid`
  await selectGame(page, "great-guessoff", title)
  await page.getByLabel("Email address", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Check your inbox." }),
  ).toBeVisible()
  await page.getByLabel("Six-digit code").fill(verificationCode(email))
  await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await expectEditableCopy(page, {
    title,
    question: "Which of these is actually a berry?",
    theme: "tadazz-classic",
  })
})
