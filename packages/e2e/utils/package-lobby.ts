import { expect, type Page } from "@playwright/test"

/** The shared host/projector lobby owns joining even for installed packages. */
export async function expectRuntimeLobby(page: Page, inviteCode: string) {
  expect(inviteCode).toMatch(/^\d{6}$/u)
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "lobby",
  )
  const lobby = page.getByTestId("tadazz-screen-lobby")
  await expect(lobby).toBeVisible()
  await expect(lobby.getByTestId("tadazz-lobby-pin")).toHaveText(inviteCode)
  await expect(page.getByTestId("package-runtime-frame")).toHaveCount(0)
}

/** SHOW_ROOM has always kept an admitted player in the native wait scene. */
export async function expectRuntimePlayerWait(page: Page, gameId: string) {
  await expect(page).toHaveURL(`http://127.0.0.1:3190/party/${gameId}`)
  const stage = page.getByTestId("tadazz-show")
  await expect(stage).toHaveAttribute("data-role", "player")
  await expect(stage).toHaveAttribute("data-show-scene", "wait")
  const wait = page.getByTestId("tadazz-screen-wait")
  await expect(wait).toBeVisible()
  await expect(wait).toHaveText("Waiting for players")
  await expect(page.getByTestId("package-runtime-frame")).toHaveCount(0)
}
