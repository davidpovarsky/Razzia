import { expect, type Page } from "@playwright/test"

export type RuntimeLobbyRenderer =
  { kind: "native" } | { kind: "sandbox"; layout: string }

/** The complete QA package explicitly implements lobby for every public role. */
async function expectFixtureLobbyFrame(page: Page, layout: string) {
  expect(layout.length).toBeGreaterThan(0)
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-theme",
    `fixture-${layout}`,
  )
  const iframe = page.getByTestId("package-runtime-frame")
  await expect(iframe).toHaveCount(1)
  await expect(iframe).toBeVisible()
  await expect(iframe).toHaveAttribute("sandbox", "allow-scripts")
  await expect(iframe).toHaveAttribute("aria-busy", "false")
  await expect(iframe).toHaveAttribute("data-runtime-metadata", "3")
  await expect(page.getByTestId("package-runtime-fallback")).toHaveCount(0)
  const frame = page.frameLocator('[data-testid="package-runtime-frame"]')
  const main = frame.locator("main")
  await expect(main).toBeVisible()
  await expect(main).toHaveAttribute("data-theme-layout", layout)
  await expect(main).toHaveAttribute("data-phase", "lobby")
  await expect(main.locator(".answers button")).toHaveCount(0)
  await expect(main.locator(".answers [data-tadazz-answer]")).toHaveCount(0)
  await expect(main.locator('aside[aria-label="timer"]')).toHaveCount(0)

  return main
}

/** The engine owns joining; an explicitly declared slot may paint its public state. */
export async function expectRuntimeLobby(
  page: Page,
  inviteCode: string,
  renderer: RuntimeLobbyRenderer,
) {
  expect(inviteCode).toMatch(/^\d{6}$/u)
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "lobby",
  )

  if (renderer.kind === "native") {
    const lobby = page.getByTestId("tadazz-screen-lobby")
    await expect(lobby).toBeVisible()
    await expect(lobby.getByTestId("tadazz-lobby-pin")).toHaveText(inviteCode)
    await expect(page.getByTestId("package-runtime-frame")).toHaveCount(0)

    return
  }

  const main = await expectFixtureLobbyFrame(page, renderer.layout)
  await expect(page.getByTestId("tadazz-screen-lobby")).toHaveCount(0)
  const join = main.locator("[data-tadazz-room-join]")
  await expect(join).toBeVisible()
  const pin = join.locator("[data-tadazz-join-code]")
  await expect(pin).toHaveCount(1)
  await expect(pin).toBeVisible()
  await expect(pin).toHaveText(inviteCode)
  // This fixture has no phone/web lobby override. Do not manufacture join links.
  await expect(join.locator("[data-tadazz-join-phone], a[href]")).toHaveCount(0)
}

/** SHOW_ROOM remains player wait even when the declared SDK lobby paints it. */
export async function expectRuntimePlayerWait(
  page: Page,
  gameId: string,
  renderer: RuntimeLobbyRenderer,
) {
  await expect(page).toHaveURL(`http://127.0.0.1:3190/party/${gameId}`)
  const stage = page.getByTestId("tadazz-show")
  await expect(stage).toHaveAttribute("data-role", "player")
  await expect(stage).toHaveAttribute("data-show-scene", "wait")

  if (renderer.kind === "native") {
    const wait = page.getByTestId("tadazz-screen-wait")
    await expect(wait).toBeVisible()
    await expect(wait).toHaveText("Waiting for players")
    await expect(page.getByTestId("package-runtime-frame")).toHaveCount(0)

    return
  }

  const main = await expectFixtureLobbyFrame(page, renderer.layout)
  await expect(page.getByTestId("tadazz-screen-wait")).toHaveCount(0)
  // An admitted player is already in the room: no PIN, link, answer or timer.
  await expect(
    main.locator(
      "[data-tadazz-join-code], [data-tadazz-join-phone], [data-tadazz-room-join] a[href]",
    ),
  ).toHaveCount(0)
}
