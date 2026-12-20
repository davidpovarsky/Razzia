import { expect, test } from "@playwright/test"

test("contact availability waits for the active request and never submits on load", async ({
  page,
}) => {
  let allowResponse!: () => void
  const pending = new Promise<void>((resolve) => {
    allowResponse = resolve
  })
  let submissions = 0
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 401, json: {} }),
  )
  await page.route("**/api/activity/collect", (route) =>
    route.fulfill({ status: 204 }),
  )
  await page.route("**/api/contact**", async (route) => {
    if (route.request().method() !== "GET") {
      submissions++
      return route.abort()
    }
    await pending
    await route.fulfill({ json: { available: true } })
  })
  const send = page.getByRole("button", { name: "Send enquiry" })
  const unavailable = page.getByText(/Online enquiries are temporarily unavailable/)
  try {
    await page.goto("/?view=custom&lng=en", { waitUntil: "domcontentloaded" })
    await expect(send).toBeVisible()
    await expect(send).toBeDisabled()
    await expect(page.getByText("Please wait…", { exact: true })).toBeVisible()
    await expect(unavailable).toHaveCount(0)
  } finally {
    allowResponse()
  }
  await expect(send).toBeEnabled()
  await expect(unavailable).toHaveCount(0)
  await page.route("**/api/contact/config", (route) =>
    route.fulfill({ status: 503, json: { available: false } }),
  )
  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(unavailable).toBeVisible()
  await expect(send).toBeDisabled()
  expect(submissions).toBe(0)
})
