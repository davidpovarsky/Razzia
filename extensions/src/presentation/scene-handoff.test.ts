import { describe, expect, it } from "vitest"
import { upcomingStageMedia } from "./scene-handoff"

describe("projector media warmup", () => {
  const slide = { mediaUrl: "/media/next.mp4", mediaType: "video" }
  const data = {
    activeTimelineStep: { stepIndex: 0 },
    timeline: [{ kind: "question" }, { kind: "media", sceneId: "next" }],
    scenes: { next: slide },
  }
  it("uses only the immediately upcoming scene", () => {
    expect(upcomingStageMedia(data)).toBe(slide)
    expect(
      upcomingStageMedia({ ...data, activeTimelineStep: { stepIndex: 1 } }),
    ).toBeUndefined()
  })
  it("ignores unavailable state and never inspects a question as a media slide", () => {
    expect(upcomingStageMedia()).toBeUndefined()
    expect(upcomingStageMedia({ ...data, scenes: undefined })).toBeUndefined()
    expect(
      upcomingStageMedia({
        ...data,
        timeline: [{}, { kind: "question", sceneId: "next" }],
      }),
    ).toBeUndefined()
  })
})
