import {
  RESULT_PERCENTAGE_MS,
  RESULT_CORRECT_EMPHASIS_MS,
} from "../../../presentation/reveal-timeline"
import type { PreviewChapter, PreviewSource } from "./contracts"

interface DemoPlaybackOptions {
  hasMedia: boolean
  fullPlayback?: boolean
}

/**
 * A gallery demonstration supplies a presenter for manual milestones.
 * Authored timing is preserved except that automatic results must finish both
 * platform reveal phases before leaving. Readonly rehearsals may explicitly
 * opt into simulated manual milestones; live game controls are unaffected.
 */
export function demoPlaybackDuration(
  source: Pick<PreviewSource, "kind">,
  chapter: Pick<PreviewChapter, "phase" | "duration">,
  { hasMedia, fullPlayback = false }: DemoPlaybackOptions,
): number | null {
  const resultDuration = RESULT_PERCENTAGE_MS + RESULT_CORRECT_EMPHASIS_MS

  if (chapter.duration.kind === "known") {
    return chapter.phase === "results"
      ? Math.max(chapter.duration.milliseconds, resultDuration)
      : chapter.duration.milliseconds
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
    return resultDuration
  }

  if (chapter.phase === "leaderboard" || chapter.phase === "closing") {
    return 6_000
  }

  return 5_000
}

// Authored foreground media is distinct from theme loops and backing music.
// Fixed auto timing remains intentional; an ordinary private manual preview
// never advances. A simulated presenter waits for real completion.
//
export function foregroundPlaybackPolicy(
  card: {
    kind: string
    mediaUrl?: string
    mediaType?: "image" | "video" | "audio"
    durationMs?: number
    advance?: "auto" | "manual" | "onMediaEnd"
    loop?: boolean
  },
  source: Pick<PreviewSource, "kind">,
  fullPlayback = false,
): {
  followsMedia: boolean
  advanceOnEnd: boolean
  durationMs: number | null
} | null {
  if (
    !["media", "opening", "closing"].includes(card.kind) ||
    !card.mediaUrl ||
    !(
      card.mediaType === "video" ||
      card.mediaType === "audio" ||
      (!card.mediaType &&
        /\.(mp4|webm|mov|m4v|mp3|wav|ogg|m4a)(?:[?#].*)?$/iu.test(
          card.mediaUrl,
        ))
    )
  ) {
    return null
  }

  if (card.advance === "auto") {
    return null
  }

  const simulated = source.kind === "published-demo" || fullPlayback
  const auto = card.advance === "onMediaEnd" || simulated

  if (card.loop) {
    return {
      followsMedia: false,
      advanceOnEnd: false,
      durationMs: auto ? (card.durationMs ?? 5000) : null,
    }
  }

  return { followsMedia: true, advanceOnEnd: auto, durationMs: null }
}
