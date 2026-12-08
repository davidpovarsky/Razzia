import { expect, test, type Page } from "@playwright/test"

const cases = [
  {
    path: "/login",
    title: ["Welcome back.", "שמחים שחזרתם."],
    next: ["Sign up free", "הרשמה בחינם"],
    nextPath: "/signup",
  },
  {
    path: "/signup",
    title: ["Create your account.", "צרו את החשבון שלכם."],
    next: ["Log in", "התחברות"],
    nextPath: "/login",
  },
  {
    path: "/forgot",
    title: ["Reset your password.", "אפסו את הסיסמה שלכם."],
    next: ["Back to login", "חזרה להתחברות"],
    nextPath: "/login",
  },
] as const

async function expectAccountForm(page: Page, title: string) {
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible()
  await expect(
    page.locator('.account-fields input[type="email"]'),
  ).toBeVisible()
  await expect(
    page.locator('.account-fields button[type="submit"]'),
  ).toBeEnabled()
  await expect(
    page.getByText("Something went wrong", { exact: true }),
  ).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(() =>
      Array.from(document.fonts).some(
        (font) => font.family.includes("Rubik") && font.status === "loaded",
      ),
    ),
  ).toBe(true)
}

for (const language of ["en", "he"] as const) {
  const index = language === "he" ? 1 : 0
  for (const scenario of cases) {
    test(`account return destination survives malformed input and preserves a valid destination: ${language} ${scenario.path}`, async ({
      page,
    }, testInfo) => {
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await page.setViewportSize(
        language === "he"
          ? { width: 390, height: 844 }
          : { width: 1363, height: 936 },
      )
      await page.goto(`${scenario.path}?returnTo=%2F%2F%5B&lng=${language}`)
      await expectAccountForm(page, scenario.title[index])
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        language === "he" ? "rtl" : "ltr",
      )
      await page.screenshot({
        path: testInfo.outputPath("malformed-return-form.png"),
      })
      await page.reload()
      await expectAccountForm(page, scenario.title[index])
      await page.screenshot({
        path: testInfo.outputPath("malformed-return-reload.png"),
      })
      await page
        .getByRole("button", { name: scenario.next[index], exact: true })
        .click()
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(scenario.nextPath)
      expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/studio")

      await page.goto(
        `${scenario.path}?returnTo=%2Fstudio%2Faccount&lng=${language}`,
      )
      await expectAccountForm(page, scenario.title[index])
      await page
        .getByRole("button", { name: scenario.next[index], exact: true })
        .click()
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(scenario.nextPath)
      expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
        "/studio/account",
      )
      expect(errors).toEqual([])
    })
  }
}
