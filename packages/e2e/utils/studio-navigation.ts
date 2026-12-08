import { expect, type Locator, type Page } from "@playwright/test"

/** Follow the original header's More menu before using its mounted settings item. */
export async function openStudioSettings(page: Page) {
  await page.getByTestId("studio-navigation-menu").click()
  await page.getByTestId("studio-tab-settings").click()
  await expect(page.getByTestId("show-theme-settings")).toBeVisible()
}

/** Return through More without changing the selected card or authored values. */
export async function openStudioQuestions(page: Page) {
  await page.getByTestId("studio-navigation-menu").click()
  await page.getByTestId("studio-tab-questions").click()
  await expect(page.getByTestId("editor-workspace-canvas")).toBeVisible()
}

/** Resolve from the retained control, including locators scoped to its ancestors. */
export async function openSceneAdvancedOptions(_page: Page, control: Locator) {
  const advanced = control.locator("xpath=ancestor::details[1]")
  await expect(advanced).toHaveCount(1)
  await expect(advanced).toHaveClass(/\bux-advanced-options\b/u)

  if ((await advanced.getAttribute("open")) === null) {
    await advanced.locator(":scope > summary").click()
  }

  await expect(control).toBeVisible()
}

/** Saving stays in the editor; wait for its real durable write, not old navigation. */
export async function saveStudioQuiz(page: Page, quizId: string) {
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${quizId}`,
    ),
    page.getByTestId("editor-save-btn").click(),
  ])
  expect(saved.status()).toBe(200)
  await expect(page).toHaveURL(
    new URL(`/manager/quizz/${quizId}`, page.url()).href,
  )
}
