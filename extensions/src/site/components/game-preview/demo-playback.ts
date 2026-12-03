import type { PreviewChapter, PreviewSource } from "./contracts"

/**
 * A gallery demonstration supplies a presenter for manual milestones.
 * Authored durations remain unchanged. Readonly rehearsals may explicitly
 * opt into simulated manual milestones; live game controls are unaffected.
 */
export function demoPlaybackDuration(
  source: Pick<PreviewSource, "kind">,
  chapter: Pick<PreviewChapter, "phase" | "duration">,
  hasMedia: boolean,
  fullPlayback = false,
): number | null {
  if (chapter.duration.kind === "known") {
    return chapter.duration.milliseconds
  }

  if (source.kind !== "published-demo" && !fullPlayback) {
    return null
  }

  // A video owns its end. A still scene has no media end event to await.
  if (chapter.duration.kind === "unknown" && hasMedia) {
    return null
  }

  if (chapter.phase === "voting") {
    return 12_000
  }

  if (chapter.phase === "answerCards" || chapter.phase === "voteLocked") {
    return 750
  }

  if (chapter.phase === "results") {
    return 4_500
  }

  if (chapter.phase === "leaderboard" || chapter.phase === "closing") {
    return 6_000
  }

  return 5_000
}
