import { expect, type Page } from "@playwright/test"
import type { PackageReceipt } from "../../../web/src/features/manager/components/packages/package-api"

export type NativeThemeInspectionManifest = PackageReceipt["manifest"]

/**
 * The native Studio is opened with lng=en by these journeys; the later game
 * locale is independent. A theme-only package uses PackageThemeProbe, whose
 * phase controls live in GameViewer Details, not the full-game player.
 */
export async function openNativeThemeInspection({
  page,
  manifest,
  themeId,
}: {
  page: Page
  manifest: NativeThemeInspectionManifest
  themeId: string
}) {
  expect(manifest.contents.filter((item) => item.kind === "game")).toHaveLength(
    0,
  )
  expect(manifest.contents).toEqual([
    expect.objectContaining({ id: themeId, kind: "sandboxed-react-theme" }),
  ])

  const preview = page.getByTestId("package-preview")
  await expect(preview).toHaveAttribute(
    "data-package-preview-kind",
    "theme-inspection",
  )
  const viewer = preview.getByTestId("game-viewer-dialog")
  const details = viewer.locator("details.game-viewer-details")
  const summary = details.locator(":scope > summary")
  await expect(details).toHaveCount(1)
  await summary.click()
  await expect(details).toHaveAttribute("open", "")

  const opening = details.getByRole("button", {
    name: "Opening",
    exact: true,
  })
  await opening.click()
  await expect(opening).toHaveAttribute("aria-pressed", "true")
  await expect(viewer.getByRole("status")).toHaveText("Opening")

  // Leave the real phase selected and restore the normal unobstructed stage.
  // Each caller keeps its exact sandbox scene, artwork and geometry assertions.
  await summary.click()
  await expect(details).not.toHaveAttribute("open", "")
  return preview
}

/** Open the actual saved account game and exercise its native full-game player. */
export async function openInstalledGamePreviewControls({
  page,
  quizId,
}: {
  page: Page
  quizId: string
}) {
  await page.goto("/studio/games?lng=en")
  const game = page.locator(`[data-game-id="${quizId}"]`)
  await expect(game).toBeVisible()
  await game.getByRole("button", { name: "Preview", exact: true }).click()
  const viewer = game
    .locator(".ux-owned-preview")
    .getByTestId("game-viewer-dialog")
  await expect(viewer).toBeVisible()
  await expect(viewer).toHaveAttribute("data-modal", "true")
  await expect(
    viewer.locator('.game-preview-bottom[data-rehearsal="true"]'),
  ).toBeVisible()

  const playback = viewer.getByTestId("game-preview-play-pause")
  await expect(playback).toBeVisible()
  if ((await playback.getAttribute("aria-label")) === "Pause")
    await playback.click()
  await expect(playback).toHaveAttribute("aria-label", "Resume")
  await playback.click()
  await expect(playback).toHaveAttribute("aria-label", "Pause")
  await playback.click()
  await expect(playback).toHaveAttribute("aria-label", "Resume")

  const chapters = viewer.getByRole("slider", {
    name: "Chapters",
    exact: true,
  })
  await expect(chapters).toBeEnabled()
  await chapters.press("Home")
  await expect(chapters).toHaveValue("0")
  await expect(chapters).toHaveAttribute("aria-busy", "false")
  // Seek away first so the final Home proves an actual native transition.
  await chapters.press("ArrowRight")
  await expect(chapters).toHaveValue("1")
  await expect(chapters).toHaveAttribute("aria-busy", "false")
  await chapters.press("Home")
  await expect(chapters).toHaveValue("0")
  await expect(chapters).toHaveAttribute("aria-busy", "false")
  return viewer
}
