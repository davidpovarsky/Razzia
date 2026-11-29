import { describe, expect, it } from "vitest"
import { quickPreviewChapters } from "../components/game-preview/quick-preview"
import type { PreviewChapter } from "../components/game-preview/contracts"
const chapter = (
  id: string,
  phase: string,
  seek: PreviewChapter["seek"] = "chapter-only",
): PreviewChapter => ({
  id,
  phase,
  seek,
  authoredKey: id,
  title: id,
  duration: { kind: "manual" },
})
describe("quick show tour", () => {
  it("uses actual admitted opening, first question/result and final closing in source order", () => {
    const chapters = [
      chapter("intro", "opening"),
      chapter("q1", "question"),
      chapter("vote", "voting"),
      chapter("r1", "results"),
      chapter("q2", "question"),
      chapter("r2", "results"),
      chapter("end", "closing"),
    ]
    expect(quickPreviewChapters(chapters).map((c) => c.id)).toEqual([
      "intro",
      "q1",
      "r1",
      "end",
    ])
    expect(quickPreviewChapters(chapters)[0]).toBe(chapters[0])
  })
  it("does not create missing scenes or seek unavailable chapters", () => {
    expect(
      quickPreviewChapters([
        chapter("blocked", "question", "unavailable"),
        chapter("story", "interlude"),
        chapter("end", "closing"),
      ]).map((c) => c.id),
    ).toEqual(["end"])
    expect(quickPreviewChapters([])).toEqual([])
  })
})
