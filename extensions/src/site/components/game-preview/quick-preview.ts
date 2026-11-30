import type { PreviewChapter } from "./contracts"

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
