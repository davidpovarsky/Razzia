import { describe, expect, it } from "vitest"
import { previewSampleSceneData } from "./preview-sample-scene-data"

describe("readonly sample scores", () => {
  it("keeps the celebration scoreboard, podium, winner and closing distinct", () => {
    const board = previewSampleSceneData("leaderboard", undefined, {
      locale: "en",
      celebration: "leaderboard",
    })
    const podium = previewSampleSceneData("leaderboard", undefined, {
      locale: "en",
      celebration: "podium",
    })
    const winner = previewSampleSceneData("animation", undefined, {
      locale: "en",
      celebration: "winner",
    })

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
      previewSampleSceneData("closing", undefined, {
        locale: "en",
        celebration: "closing",
      }),
    ).toBeUndefined()
    expect(
      previewSampleSceneData("animation", podium, {
        locale: "en",
        celebration: "winner",
      }),
    ).toBe(podium)
  })

  it("shows ranked sample players on an empty leaderboard and final winner scene", () => {
    expect(
      previewSampleSceneData("leaderboard", undefined, { locale: "en" })
        ?.leaderboard,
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
      previewSampleSceneData("closing", undefined, { locale: "he" })
        ?.leaderboard,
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
    expect(previewSampleSceneData("leaderboard", data, { locale: "en" })).toBe(
      data,
    )
    expect(
      previewSampleSceneData("question", undefined, { locale: "en" }),
    ).toBeUndefined()
  })
})

it("does not fabricate leaderboard entries for unscored game previews", () => {
  expect(
    previewSampleSceneData("closing", undefined, {
      locale: "en",
      scored: false,
    }),
  ).toBeUndefined()
  expect(
    previewSampleSceneData("animation", undefined, {
      locale: "he",
      scored: false,
      celebration: "winner",
    }),
  ).toBeUndefined()
})
