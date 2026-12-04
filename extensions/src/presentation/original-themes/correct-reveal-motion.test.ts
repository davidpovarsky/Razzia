import { describe, expect, it } from "vitest"
import { correctRevealFrames } from "./correct-reveal-motion"
import {
  RESULT_PERCENTAGE_MS,
  RESULT_CORRECT_EMPHASIS_MS,
  resultPercentageProgress,
} from "../reveal-timeline"

describe("phased verdict choreography", () => {
  it("allocates three seconds for percentages and two for the verdict", () => {
    expect(RESULT_PERCENTAGE_MS).toBe(3000)
    expect(RESULT_CORRECT_EMPHASIS_MS).toBe(2000)
    expect([0, 1500, 2999, 3000, 5000].map(resultPercentageProgress)).toEqual([
      0,
      0.5,
      2999 / 3000,
      1,
      1,
    ])
  })

  it("uses distinct effects for every native theme and restores baseline", () => {
    const frames = (
      [
        "family-mixup",
        "royal-quiz",
        "neon-arcade",
        "retro-tv",
        "magic-storybook",
        "crystal-future",
        "carnival-pop",
        "sports-arena",
        "mystery-noir",
        undefined,
      ] as const
    ).map(correctRevealFrames)
    expect(new Set(frames.map((f) => JSON.stringify(f))).size).toBe(10)
    for (const profile of frames) {
      expect(profile.at(-1)?.filter).toBe("none")
      expect(profile.at(-1)?.transform ?? "none").toBe("none")
    }
    expect(frames[0][1].transform).toContain("scale(1.14)")
    expect(frames[0][2].transform).toBe(frames[0][1].transform)
  })
})
