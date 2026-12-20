import { MEDIA_TYPES } from "@razzia/common/constants"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import QuestionMedia from "./QuestionMedia"

describe("native question media video looping", () => {
  const video = { type: MEDIA_TYPES.VIDEO, url: "/question.mp4" } as const

  it("keeps a live or runtime question's video cycling in place", () => {
    const html = renderToStaticMarkup(
      createElement(QuestionMedia, { media: video, loopVideo: true }),
    )
    expect(html).toContain('loop=""')
  })

  it("retains single-play editor preview and separate audio behavior", () => {
    const preview = renderToStaticMarkup(
      createElement(QuestionMedia, { media: video, autoPlay: false }),
    )
    const audio = renderToStaticMarkup(
      createElement(QuestionMedia, {
        media: { type: MEDIA_TYPES.AUDIO, url: "/question.wav" },
        loopVideo: true,
      }),
    )
    expect(preview).not.toContain("loop=")
    expect(audio).not.toContain("loop=")
  })
})
