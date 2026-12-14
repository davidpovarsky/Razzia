import { describe, expect, it } from "vitest"
import { answerEntranceFrames } from "./answer-entrance-motion"
import {
  ANSWER_ENTRANCE_PRESETS,
  ANSWER_ENTRANCE_LIBRARY,
} from "../core/answer-entrances"

describe("shared answer entrance tracks", () => {
  it("lands all cards at their original transform and uses distinct starting directions", () => {
    const starts = new Set<string>()
    for (let i = 0; i < 5; i += 1) {
      const frames = answerEntranceFrames("cascade-drop", i, {
        width: 1920,
        height: 1080,
      })
      starts.add(String(frames[0].transform))
      expect(frames.at(-1)).toMatchObject({ transform: "none", opacity: 1 })
      expect(frames[3].transform).toContain("scale(1.035,.94)")
    }
    expect(starts.size).toBe(5)
  })
  it("uses alternating pivots for magnetic flip and a number-anchored clip for snap build", () => {
    expect(
      answerEntranceFrames("magnetic-flip", 0, { width: 1920, height: 1080 })[0]
        .transformOrigin,
    ).toBe("left center")
    expect(
      answerEntranceFrames("magnetic-flip", 1, { width: 1920, height: 1080 })[0]
        .transformOrigin,
    ).toBe("right center")
    expect(
      answerEntranceFrames("snap-build", 0, {
        width: 1920,
        height: 1080,
        badgeAnchor: 0.12,
      })[0].clipPath,
    ).not.toBe(
      answerEntranceFrames("snap-build", 0, {
        width: 1920,
        height: 1080,
        badgeAnchor: 0.85,
      })[0].clipPath,
    )
    for (const preset of ANSWER_ENTRANCE_PRESETS) {
      expect(ANSWER_ENTRANCE_LIBRARY[preset].staggerMs).toBeGreaterThan(0)
      expect(
        answerEntranceFrames(preset, 0, { width: 1920, height: 1080 }).at(-1)
          ?.opacity,
      ).toBe(1)
    }
  })
})
