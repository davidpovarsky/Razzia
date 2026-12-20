import { expect, test, type Locator, type Page } from "@playwright/test"

const assets = "/tadazz-show/celebrations/through-the-years/1.2.0"

async function chooseChapter(picker: Locator, title: RegExp) {
  const option = picker.getByRole("option", { name: title }).first()
  await expect(option).toBeAttached()
  const value = await option.getAttribute("value")
  expect(value).not.toBeNull()
  await picker.selectOption(value!)
  await expect(picker).toHaveValue(value!)
}

async function openPreview(page: Page) {
  await page.goto("/?view=preview&game=through-the-years&lng=en")
  const viewer = page.getByRole("dialog", { name: "Through the Years" })
  const picker = viewer.getByTestId("game-preview-slide-picker")
  const playback = viewer.getByTestId("game-preview-play-pause")
  await expect(picker).toBeEnabled()
  await expect(playback).toBeEnabled()
  if ((await playback.getAttribute("aria-label")) === "Pause") {
    await playback.click()
    await expect(playback).not.toHaveAttribute("aria-label", "Pause")
  }
  return { viewer, picker, playback }
}

test("Through the Years retains its opening cover and plays a themed round", async ({
  page,
}) => {
  const { viewer, picker, playback } = await openPreview(page)
  await chooseChapter(picker, /^1\. Through the Years · Opening$/u)
  const cover = viewer
    .locator('[data-preview-ready="true"][data-preview-phase="opening"]')
    .getByTestId("tadazz-custom-screen")
    .getByTestId("theme-opening-cover")
    .filter({ visible: true })
  await expect(cover).toHaveAttribute("data-opening-theme", "through-the-years")
  await expect(cover).toHaveAttribute("data-artwork-state", "ready")
  await expect(cover.locator('[data-studio-element="title"]')).toHaveText(
    "Through the Years",
  )

  await chooseChapter(picker, /Where It All Began · Transition$/u)
  const round = viewer
    .locator('[data-through-years-clip="round"]')
    .filter({ visible: true })
  await expect(round.locator('[data-studio-element="title"]')).toHaveText(
    "Where It All Began",
  )
  await expect(round.locator("img")).toHaveAttribute(
    "src",
    assets + "/motion/round.jpg",
  )
  const motion = page.waitForResponse(
    (response) =>
      response.url().endsWith(assets + "/motion/round.mp4") && response.ok(),
  )
  await playback.click()
  await motion
  await expect(round.locator("video")).toHaveAttribute(
    "data-video-ready",
    "true",
  )
})

test("Through the Years keeps the authored mobile cover and uses reduced-motion posters", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { viewer, picker } = await openPreview(page)
  await chooseChapter(picker, /^1\. Through the Years · Opening$/u)
  const cover = viewer
    .locator('[data-preview-ready="true"][data-preview-phase="opening"]')
    .getByTestId("tadazz-custom-screen")
    .getByTestId("theme-opening-cover")
    .filter({ visible: true })
  await expect(cover).toHaveAttribute("data-artwork-state", "ready")
  await expect
    .poll(async () => (await cover.boundingBox())?.width ?? 0)
    .toBeGreaterThan(150)
  await expect
    .poll(async () => (await cover.boundingBox())?.height ?? 0)
    .toBeGreaterThan(70)

  await chooseChapter(picker, /Where It All Began · Transition$/u)
  const round = viewer
    .locator('[data-through-years-clip="round"]')
    .filter({ visible: true })
  const poster = round.locator("img")
  await expect(poster).toHaveAttribute("src", assets + "/motion/round.jpg")
  await expect(poster).toHaveJSProperty("naturalWidth", 1920)
  await expect(round.locator("video")).toHaveCount(0)
})
