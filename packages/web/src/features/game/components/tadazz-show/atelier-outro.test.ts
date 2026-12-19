import { expect, it } from "vitest"
import { atelierOutroUrl, isAtelierOutro } from "./atelier-outro"

it("warms the saved thank-you video and applies the mix only to the outro", () => {
  expect(atelierOutroUrl).toBe(
    "/media/brush-with-chaos-outro-thank-you-x07TCxtL.mp4",
  )
  const scene = { kind: "media", mediaType: "video", title: "Closing curtain" }
  expect(isAtelierOutro({ ...scene, mediaUrl: atelierOutroUrl })).toBe(true)
  expect(isAtelierOutro({ ...scene, mediaUrl: "/media/edited.mp4" })).toBe(true)
  expect(
    isAtelierOutro({ ...scene, title: "Intro", mediaUrl: "/media/intro.mp4" }),
  ).toBe(false)
  expect(isAtelierOutro({ ...scene, kind: "closing" })).toBe(false)
})
