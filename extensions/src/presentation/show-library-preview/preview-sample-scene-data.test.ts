import { describe, expect, it } from "vitest"
import { previewSampleSceneData } from "./preview-sample-scene-data"

describe("readonly sample scores", () => {
  it("keeps the celebration scoreboard, podium, winner and closing distinct", () => {
    const board = previewSampleSceneData(
      "leaderboard",
      undefined,
      "en",
      "leaderboard",
    )
    const podium = previewSampleSceneData(
      "leaderboard",
      undefined,
      "en",
      "podium",
    )
    const winner = previewSampleSceneData(
      "animation",
      undefined,
      "en",
      "winner",
    )

    expect(board?.leaderboard).toMatchObject({
      isFinal: false,
      revealFromRank: 5,
    })
    expect(board?.leaderboard?.entries).toHaveLength(5)
    expect(podium?.leaderboard).toMatchObject({
      isFinal: true,
      revealFromRank: 3,
    })
    expect(podium?.leaderboard?.entries.map(({ rank }) => rank)).toEqual([
      1, 2, 3,
    ])
    expect(winner?.leaderboard).toMatchObject({
      isFinal: true,
      entries: [{ rank: 1, points: 1480 }, {}, {}, {}],
    })
    expect(
      previewSampleSceneData("closing", undefined, "en", "closing"),
    ).toBeUndefined()
    expect(previewSampleSceneData("animation", podium, "en", "winner")).toBe(
      podium,
    )
  })

  it("shows ranked sample players on an empty leaderboard and final winner scene", () => {
    expect(
      previewSampleSceneData("leaderboard", undefined, "en")?.leaderboard,
    ).toMatchObject({
      isFinal: false,
      entries: [
        { rank: 1, displayName: "Sample player 1", points: 1480 },
        { rank: 2 },
        { rank: 3 },
        { rank: 4 },
      ],
    })
    expect(
      previewSampleSceneData("closing", undefined, "he")?.leaderboard,
    ).toMatchObject({
      isFinal: true,
      entries: [{ displayName: "שחקן לדוגמה 1" }, {}, {}, {}],
    })
  })
  it("keeps actual entries unchanged and never adds scores to question scenes", () => {
    const data = {
      leaderboard: {
        entries: [{ rank: 1, displayName: "Actual player", points: 25 }],
      },
    }
    expect(previewSampleSceneData("leaderboard", data, "en")).toBe(data)
    expect(previewSampleSceneData("question", undefined, "en")).toBeUndefined()
  })
})
