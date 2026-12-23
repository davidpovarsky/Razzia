/**
 * Staff Party turns to its tall phone layout in a narrow frame. A phone shows
 * the catalogue preview in a small wide box, where that layout hid the answers,
 * so such a box holds the shared screen drawn at 1280x720 or more and scaled.
 */
export function smallStageScale(
  themeId: string,
  width: number,
  height: number,
): number {
  if (
    themeId !== "staff-party-original" ||
    !height ||
    width >= 1000 ||
    width / height < 1.34
  ) {
    return 1
  }

  return Math.min(width / 1280, height / 720)
}
