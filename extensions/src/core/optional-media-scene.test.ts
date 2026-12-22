import { describe, expect, it } from "vitest"
import { TimelineRunner } from "../gameplay/timeline-runner"
import { isUnconfiguredMediaScene } from "./optional-media-scene"
import { mediaSceneSchema } from "./studio-timeline-schema"

const id = "7d0f2f6e-52a3-4a3e-9f0a-0d6f3b1f4c11"
const media = (fields = {}) =>
  mediaSceneSchema.parse({ id, kind: "media", title: "", ...fields })
const run = (scene: ReturnType<typeof media>) => {
  const runner = new TimelineRunner(
    [
      { id: "a", kind: "question", questionId: "one" },
      { id: "b", kind: "media", sceneId: id },
      { id: "c", kind: "question", questionId: "two" },
    ],
    { [id]: scene },
  )

  return runner.advance().step?.index
}

describe("optional media slides", () => {
  it("skips a newly inserted slide that was never filled in", () => {
    expect(isUnconfiguredMediaScene(media())).toBe(true)
    expect(run(media())).toBe(2)
  })

  it("still plays a slide whose configured file may fail", () => {
    const broken = media({ mediaUrl: "/media/deleted.png" })
    expect(isUnconfiguredMediaScene(broken)).toBe(false)
    expect(run(broken)).toBe(1)
  })

  it("still plays a slide that only has a caption", () => {
    expect(run(media({ title: "Break time" }))).toBe(1)
  })

  it("does not hide a missing scene reference", () => {
    expect(isUnconfiguredMediaScene(undefined)).toBe(false)
  })
})
