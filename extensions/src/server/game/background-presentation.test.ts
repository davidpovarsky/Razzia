import { describe, expect, it } from "vitest"
import { cardBackgroundOverrideSchema } from "../../core/card-appearance"
import { createDefaultQuizExtras } from "../../core/quiz-extras"
import { ExtensionGameSession } from "./session"

describe("live background envelope", () => {
  it("projects a legacy interlude background for both public snapshot roles only during that interlude", () => {
    const id = crypto.randomUUID()
    const extras = createDefaultQuizExtras("background-fixture", [id], "digest")
    const question = cardBackgroundOverrideSchema.parse({
      url: "/media/question.png",
    })
    const interlude = cardBackgroundOverrideSchema.parse({
      url: "/media/interlude.png",
      treatment: { brightness: 0.8, blurPx: 3, autoContrast: true },
    })
    extras.perQuestion[id] = {
      background: question,
      interlude: {
        kind: "title",
        durationMs: 5000,
        advance: "manual",
        background: interlude,
        song: { url: "/media/interlude-song.mp3", volume: 0.6, loop: false },
      },
    }
    const before = JSON.stringify(extras)
    const session = new ExtensionGameSession("background-fixture", extras)
    session.onQuestionStart(0)
    expect(
      session.getStateSnapshot("manager", []).extras.cardBackground,
    ).toEqual(question)
    session.onInterludeStart(0)
    for (const role of ["manager", "player"] as const) {
      const snapshot = session.getStateSnapshot(role, [])
      expect(snapshot.extras.cardBackground).toEqual(interlude)
      expect(snapshot.extras.sceneAudio).toEqual({
        mode: "custom",
        url: "/media/interlude-song.mp3",
        volume: 0.6,
        loop: false,
      })
      expect(snapshot.extras.interludeId).toBeTruthy()
      expect(snapshot.extras.sceneElapsedMs).toBeGreaterThanOrEqual(0)
    }
    session.onQuestionStart(0)
    expect(
      session.getStateSnapshot("player", []).extras.cardBackground,
    ).toEqual(question)
    expect(session.getStateSnapshot("manager", []).extras).not.toHaveProperty(
      "sceneAudio",
    )
    expect(JSON.stringify(extras)).toBe(before)
  })

  it("preserves the previous question-background behavior when no interlude background was authored", () => {
    const id = crypto.randomUUID()
    const extras = createDefaultQuizExtras("background-default", [id], "digest")
    const background = cardBackgroundOverrideSchema.parse({
      url: "/media/question.png",
    })
    extras.perQuestion[id] = {
      background,
      interlude: { kind: "title", durationMs: 5000, advance: "manual" },
    }
    const session = new ExtensionGameSession("background-default", extras)
    session.onQuestionStart(0)
    session.onInterludeStart(0)
    expect(
      session.getStateSnapshot("manager", []).extras.cardBackground,
    ).toEqual(background)
  })
})
