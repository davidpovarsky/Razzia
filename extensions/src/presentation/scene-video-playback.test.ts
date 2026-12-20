import { describe, expect, it } from "vitest"
import { shouldLoopSceneVideo } from "./scene-video-playback"

describe("scene video playback", () => {
  it.each(["join", "question", "media", "transition", "results", "winner"])(
    "loops an active %s without advancing the scene",
    (scene) => expect(shouldLoopSceneVideo(scene)).toBe(true),
  )

  it.each(["opening", "closing"])("plays %s once", (scene) => {
    expect(shouldLoopSceneVideo(scene)).toBe(false)
  })

  it("preserves authoritative advance on media completion", () => {
    expect(shouldLoopSceneVideo("media", true)).toBe(false)
  })
})
