/**
 * The unanswered measurement notice is pinned over the lower corner, exactly
 * where a game preview keeps Previous, Next and the screen picker. Hold it back
 * until the preview closes. Nothing optional is recorded before an answer, and
 * a visitor who opens the preference deliberately still sees it.
 */
export function activityNoticeYieldsToPreview(
  modalDialog: Pick<Element, "classList"> | null | undefined,
  openedByVisitor: boolean,
) {
  return (
    !openedByVisitor &&
    modalDialog?.classList.contains("game-viewer-dialog") === true
  )
}
