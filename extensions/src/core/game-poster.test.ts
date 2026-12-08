import { describe, expect, it } from "vitest"
import { gamePosterUrlSchema } from "./game-poster"

describe("bounded game poster URLs", () => {
  it("admits only the exact qualified School Files poster", () => {
    expect(
      gamePosterUrlSchema.safeParse("/tadazz-show/school-files/poster.png")
        .success,
    ).toBe(true)
    for (const url of [
      "/tadazz-show/school-files/poster-unreviewed.png",
      "/tadazz-show/school-files/archive-backdrop.png",
      "/tadazz-show/school-files/1.2.0/poster.png",
      "/tadazz-show/school-files/poster.png?custom=true",
      "/tadazz-show/school-files/poster.png#fragment",
      "/tadazz-show/school-files/poster.png\n",
      "/tadazz-show/school-files/../school-files/poster.png",
      "/tadazz-show/school-files/%2e%2e/school-files/poster.png",
      "//untrusted.example/tadazz-show/school-files/poster.png",
      "https://untrusted.example/tadazz-show/school-files/poster.png",
    ]) {
      expect(gamePosterUrlSchema.safeParse(url).success, url).toBe(false)
    }
  })

  it.each([
    "royal-quiz",
    "neon-arcade",
    "retro-tv",
    "magic-storybook",
    "sports-arena",
    "mystery-noir",
  ])(
    "admits the exact approved %s revision and preserves its old poster",
    (id) => {
      expect(
        gamePosterUrlSchema.safeParse(
          `/tadazz-show/originals/${id}/1.1.0/poster.webp`,
        ).success,
      ).toBe(true)
      expect(
        gamePosterUrlSchema.safeParse(`/tadazz-show/originals/${id}/poster.png`)
          .success,
      ).toBe(true)
    },
  )

  it.each([
    "/media/owner_cover-1.webp",
    "/tadazz-show/family-mixup/poster.webp",
    "/tadazz-show/family-mixup/poster-jewish-20261203.webp",
    "/tadazz-show/gallery/picture-backdrop.png",
    "/tadazz-show/originals/crystal-future/poster.png",
    "/tadazz-show/originals/carnival-pop/poster.png",
    "/tadazz-show/v4/show-stage.webp",
  ])("preserves existing supported cover %s", (url) => {
    expect(gamePosterUrlSchema.safeParse(url).success).toBe(true)
  })

  it.each([
    "/tadazz-show/family-mixup/poster-unreviewed.webp",
    "/tadazz-show/family-mixup/poster-jewish-20261203.webp?custom=true",
    "/tadazz-show/originals/foreign-family/1.1.0/poster.webp",
    "/tadazz-show/originals/family-mixup/1.1.0/poster.webp",
    "/tadazz-show/originals/crystal-future/1.1.0/poster.webp",
    "/tadazz-show/originals/royal-quiz/1.2.0/poster.webp",
    "/tadazz-show/originals/royal-quiz/1.1.0/backdrop.webp",
    "/tadazz-show/originals/royal-quiz/1.1.0/poster.webp?custom=true",
    "/tadazz-show/originals/royal-quiz/1.1.0/poster.webp#fragment",
    "/tadazz-show/originals/royal-quiz/1.1.0/poster.webp\n",
    "/tadazz-show/originals/royal-quiz/../1.1.0/poster.webp",
    "/tadazz-show/originals/royal-quiz/%2e%2e/1.1.0/poster.webp",
    "//untrusted.example/poster.webp",
    "https://untrusted.example/poster.webp",
  ])("rejects unsupported or altered cover %s", (url) => {
    expect(gamePosterUrlSchema.safeParse(url).success).toBe(false)
  })
})
