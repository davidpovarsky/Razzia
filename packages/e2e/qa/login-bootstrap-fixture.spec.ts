import { writeFile } from "node:fs/promises"
import { test, expect } from "@playwright/test"
import { loginManager } from "../utils/manager"
import { readSeededLegacyManagerToken } from "../utils/seed-legacy-manager"
import { t } from "../utils/i18n"
import {
  createRealGuestGate,
  storedRole,
  tokenEquals,
} from "./real-guest-response-gate"

test("genuine seeded login survives the original guest-response race", async ({
  page,
}, info) => {
  const gate = await createRealGuestGate(page, info)
  const token = readSeededLegacyManagerToken()
  const originalGoto = page.goto.bind(page)
  const originalReload = page.reload.bind(page)
  const scheduling = {
    firstDocumentGuestObserved: false,
    managerStoredBeforeGuestRelease: false,
    originalGuestAppliedBeforeReload: false,
    reloadCalls: 0,
  }

  // Fault scheduling only: let the original app issue its anonymous request
  // before the old helper continues, then deliver that real response after its
  // token write and before its real reload. No auth response is fabricated.
  page.goto = async (...args) => {
    const response = await originalGoto(...args)

    if ((await storedRole(page)) !== "manager") {
      await gate.waitForGuest()
      scheduling.firstDocumentGuestObserved = true
    }

    return response
  }
  page.reload = async (...args) => {
    scheduling.reloadCalls += 1
    scheduling.managerStoredBeforeGuestRelease = await tokenEquals(page, token)
    expect(scheduling.managerStoredBeforeGuestRelease).toBe(true)
    await gate.deliver()
    await expect.poll(() => gate.isOriginalGuestStored()).toBe(true)
    scheduling.originalGuestAppliedBeforeReload = true

    return originalReload(...args)
  }

  try {
    await loginManager(page)
    await expect(page).toHaveURL(/\/manager\/config$/u)
    expect(await tokenEquals(page, token)).toBe(true)
    expect(gate.observation.guestRequests).toBe(0)
    expect(scheduling.reloadCalls).toBe(0)
  } finally {
    page.goto = originalGoto
    page.reload = originalReload
    await gate.dispose()
    await writeFile(
      info.outputPath("sanitized-observations.json"),
      JSON.stringify({ gate: gate.observation, scheduling }, null, 2),
      { mode: 0o600, flag: "wx" },
    )
  }
})

test("seed initialization stays removed after original logout and document reload", async ({
  page,
}) => {
  await loginManager(page)
  await expect(page).toHaveURL(/\/manager\/config$/u)
  const loggedOut = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/auth/logout" &&
      response.request().method() === "POST",
  )
  await page.getByTitle(t("manager:logout"), { exact: true }).click()
  expect((await loggedOut).status()).toBe(200)
  await expect(
    page.getByPlaceholder(t("manager:passwordPlaceholder")),
  ).toBeVisible()
  // The original logout can leave no stored token after an in-flight
  // protected query returns 401. Neither state may resurrect manager access.
  expect([null, "player"]).toContain(await storedRole(page))
  expect(await tokenEquals(page, readSeededLegacyManagerToken())).toBe(false)
  await page.reload()
  await expect(page).toHaveURL(/\/manager$/u)
  await expect(
    page.getByPlaceholder(t("manager:passwordPlaceholder")),
  ).toBeVisible()
  await expect.poll(() => storedRole(page)).toBe("player")
  expect(await tokenEquals(page, readSeededLegacyManagerToken())).toBe(false)
})
