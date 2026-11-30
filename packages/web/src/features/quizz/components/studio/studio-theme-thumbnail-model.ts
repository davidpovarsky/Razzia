import type { TimelineItemKind } from "@razzia/extensions/core"

/** Thumbnail chapters follow the same authored chapter names as the full player. */
export function studioThumbnailFrame(
  source: unknown,
  authoredKey: string,
  kind: TimelineItemKind,
  phase?: string,
) {
  const isQuestion = kind === "quiz" || kind === "survey"
  const cards =
    source &&
    typeof source === "object" &&
    "cards" in source &&
    Array.isArray(source.cards)
      ? source.cards
      : []
  const card: unknown = cards.find(
    (candidate: unknown) =>
      candidate !== null &&
      typeof candidate === "object" &&
      "key" in candidate &&
      candidate.key === authoredKey,
  )
  const seconds =
    card &&
    typeof card === "object" &&
    "timeSeconds" in card &&
    typeof card.timeSeconds === "number" &&
    Number.isFinite(card.timeSeconds)
      ? card.timeSeconds
      : null

  return {
    phase: phase ?? (isQuestion ? "voting" : kind),
    // This is configured duration at elapsed zero, never a new running timer.
    deadlineMs:
      isQuestion && seconds !== null && seconds > 0 ? seconds * 1000 : null,
  }
}
