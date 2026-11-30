import { describe, expect, it } from "vitest"
import { studioThumbnailFrame } from "./studio-theme-thumbnail-model"

describe("live Studio thumbnail chapters", () => {
  it.each([
    "quiz",
    "survey",
    "transition",
    "animation",
    "media",
    "leaderboard",
    "interimResults",
    "answerRecap",
    "countdown",
    "opening",
    "closing",
  ] as const)("uses the real authored chapter for %s", (kind) => {
    const frame = studioThumbnailFrame(
      { cards: [{ key: "one", kind, timeSeconds: 30 }] },
      "one",
      kind,
    )
    expect(frame.phase).toBe(
      kind === "quiz" || kind === "survey" ? "voting" : kind,
    )
    expect(frame.deadlineMs).toBe(
      kind === "quiz" || kind === "survey" ? 30_000 : null,
    )
  })

  it("uses the chosen card's saved duration and preserves unlimited time", () => {
    const source = {
      cards: [
        { key: "other", timeSeconds: 60 },
        { key: "one", timeSeconds: -1 },
      ],
    }
    expect(studioThumbnailFrame(source, "one", "quiz").deadlineMs).toBeNull()
    expect(
      studioThumbnailFrame(source, "missing", "quiz").deadlineMs,
    ).toBeNull()
    expect(studioThumbnailFrame(source, "other", "survey", "results")).toEqual({
      phase: "results",
      deadlineMs: 60_000,
    })
  })
})
