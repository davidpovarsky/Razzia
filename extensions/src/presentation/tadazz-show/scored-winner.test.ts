import { describe, expect, it } from "vitest"
import { scoredWinnerFromSnapshot } from "./scored-winner"

const leaders = [
  { label: "Nava", rank: 1, score: 90 },
  { label: "Ana", rank: 2, score: 90 },
  { label: "Tomer", rank: 3, score: 60 },
]

describe("scored winner scene", () => {
  it("recognizes all tied positive winners at authoritative closing", () => {
    expect(
      scoredWinnerFromSnapshot({
        phase: "closing",
        cardKind: "finale",
        leaders,
      }),
    ).toEqual({ names: ["Nava", "Ana"], score: 90 })
  })

  it("waits until a winner stage and preserves the branded cinematic ending", () => {
    expect(
      scoredWinnerFromSnapshot({
        phase: "leaderboard",
        cardKind: "leaderboard",
        finalLeaderboard: true,
        leaders,
      }),
    ).toBeNull()
    expect(
      scoredWinnerFromSnapshot({
        phase: "closing",
        cardKind: "closing",
        media: {
          key: "outro",
          url: "https://example.test/outro.mp4",
          type: "video",
          fit: "cover",
        },
        leaders,
      }),
    ).toBeNull()
  })

  it("leaves empty and zero-point story endings without a winner", () => {
    expect(
      scoredWinnerFromSnapshot({
        phase: "closing",
        cardKind: "closing",
        leaders: [],
      }),
    ).toBeNull()
    expect(
      scoredWinnerFromSnapshot({
        phase: "closing",
        cardKind: "closing",
        leaders: [{ ...leaders[0], score: 0 }],
      }),
    ).toBeNull()
  })

  it("recognizes the completed scored grand finale and leaves ordinary interludes alone", () => {
    const snapshot = {
      phase: "interlude" as const,
      cardKind: "animation",
      scene: { preset: "grand-finale" },
      leaders,
    }
    expect(scoredWinnerFromSnapshot(snapshot)).toBeNull()
    expect(
      scoredWinnerFromSnapshot({ ...snapshot, finalLeaderboard: true }),
    ).toEqual({
      names: ["Nava", "Ana"],
      score: 90,
    })
  })
})
