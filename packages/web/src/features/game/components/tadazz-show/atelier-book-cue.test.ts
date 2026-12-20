import { resolveShowTheme, resolveThemeEffect } from "@razzia/extensions/core"
import { expect, it } from "vitest"
import { atelierBookCue } from "./atelier-book-cue"

const scene = {
  kind: "scene" as const,
  key: "room:12:scene:book:3",
  stepIndex: 3,
  startedAt: 1000,
  scene: {
    kind: "animation",
    preset: "story-live",
    id: "book",
    round: 1,
    durationMs: 60000,
  },
}
const input = {
  themeId: "yhs-atelier",
  gameId: "room",
  role: "manager",
  now: 1050,
  scene,
}

it("uses the package opening effect once across pause, resume and epoch changes", () => {
  const opening = atelierBookCue(input)
  expect(opening?.name).toBe("story-reveal-track")
  expect(
    atelierBookCue({ ...input, scene: { ...scene, paused: true } }),
  ).toBeUndefined()
  const resumed = { ...scene, key: "room:14:scene:book:3", startedAt: 4500 }
  expect(
    atelierBookCue({
      ...input,
      scene: resumed,
      now: 5000,
      previous: opening?.identity,
    }),
  ).toBeUndefined()
  expect(
    atelierBookCue({
      ...input,
      scene: { ...scene, stepIndex: 10 },
      previous: opening?.identity,
    }),
  ).toBeDefined()
})

it("skips continuation, late joins, other games, assembly and participant devices", () => {
  for (const themeId of ["office-plot-twist-atelier", "story-builder"]) {
    expect(atelierBookCue({ ...input, themeId })).toBeUndefined()
  }
  for (const change of [{ durationMs: 9600 }, { preset: "story-assembly" }]) {
    expect(
      atelierBookCue({
        ...input,
        scene: { ...scene, scene: { ...scene.scene, ...change } },
      }),
    ).toBeUndefined()
  }
  expect(atelierBookCue({ ...input, role: "player" })).toBeUndefined()
  expect(atelierBookCue({ ...input, now: 7000 })).toBeUndefined()
  expect(
    atelierBookCue({ ...input, scene: { ...scene, elapsedMs: 9000 } }),
  ).toBeUndefined()
})

it("resolves the opening cue to the reviewed recording with the built-in reference manifest", () => {
  const name = atelierBookCue(input)?.name ?? ""
  const theme = resolveShowTheme({ role: "manager" })
  expect(resolveThemeEffect(theme, name)?.url).toBe(
    "/tadazz-show/story/9db4acdc6c4e411c.mp3",
  )
})
