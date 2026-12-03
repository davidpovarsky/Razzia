import { requireLibraryValue } from "../../../core/show-library/required"
import type { GamePreviewSession, PreviewChapter } from "./contracts"

/** A short tour seeks only real, admitted chapters; it never invents a stage. */
export function quickPreviewChapters(chapters: readonly PreviewChapter[]) {
  const available = chapters.filter((chapter) => chapter.seek !== "unavailable")
  const selected = new Set([
    available.find((chapter) => chapter.phase === "opening")?.id,
    available.find((chapter) => chapter.phase === "question")?.id,
    available.find((chapter) => chapter.phase === "results")?.id,
    [...available].reverse().find((chapter) => chapter.phase === "closing")?.id,
  ])

  return available.filter((chapter) => selected.has(chapter.id))
}

/** A deliberate sound gesture promotes only an active, silent gallery tour. */
export async function setPreviewSound({
  session,
  enabled,
  signal,
  quickTour,
  stopQuickTour,
}: {
  session: GamePreviewSession
  enabled: boolean
  signal: AbortSignal
  quickTour: boolean
  stopQuickTour: () => void
}) {
  signal.throwIfAborted()
  const startPlayback =
    enabled && quickTour && session.source.kind === "published-demo"

  // Cancel the scheduled seek synchronously, before an asynchronous sound update.
  if (startPlayback) {
    stopQuickTour()
  }

  await requireLibraryValue(session.setSoundEnabled?.bind(session))(
    enabled,
    signal,
  )
  signal.throwIfAborted()

  if (startPlayback) {
    await session.play(signal)
  }
}
