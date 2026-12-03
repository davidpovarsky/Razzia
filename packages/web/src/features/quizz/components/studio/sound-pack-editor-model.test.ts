import { describe, expect, it } from "vitest"
import {
  CLASSIC_SOUND_PACK,
  createDefaultAudioExtras,
  selectSoundPack,
  type SceneConfig,
  type ScopedThemeOverrides,
} from "@razzia/extensions/core"
import {
  clearCurrentThemeSound,
  cardEffectGroups,
  inheritedCardMusic,
  sceneMusicSlot,
  soundRecordingName,
  sceneSoundEvents,
} from "./sound-pack-editor-model"

describe("sound pack editor override ownership", () => {
  const selection = { id: "tadazz-classic", version: "1.0.0", overrides: {} }
  const scope: ScopedThemeOverrides = {
    themeId: selection.id,
    themeVersion: selection.version,
    overrides: {
      audio: {
        showQuestion: { mediaUrl: "/media/question.mp3" },
        answersMusic: { muted: true },
      },
      roles: {
        spectator: {
          audio: {
            showQuestion: { muted: true },
            timerExpired: { muted: true },
          },
        },
      },
    },
    history: [
      {
        themeId: "other-theme",
        themeVersion: "1.0.0",
        overrides: {
          audio: { showQuestion: { mediaUrl: "/media/other.mp3" } },
        },
      },
    ],
  }

  it("explicit reset clears one current event in every role and preserves other choices", () => {
    const result = clearCurrentThemeSound(scope, selection, ["showQuestion"])
    expect(result?.overrides.audio?.showQuestion).toBeUndefined()
    expect(result?.overrides.audio?.answersMusic).toEqual({ muted: true })
    expect(
      result?.overrides.roles?.spectator?.audio?.showQuestion,
    ).toBeUndefined()
    expect(result?.overrides.roles?.spectator?.audio?.timerExpired).toEqual({
      muted: true,
    })
    expect(result?.history).toEqual(scope.history)
    expect(scope.overrides.audio?.showQuestion).toEqual({
      mediaUrl: "/media/question.mp3",
    })
  })

  it("updates the selected theme history without overwriting an unrelated active scope", () => {
    const result = clearCurrentThemeSound(
      scope,
      { ...selection, id: "other-theme" },
      ["showQuestion"],
    )
    expect(result?.overrides).toEqual(scope.overrides)
    expect(result?.history?.[0].overrides.audio?.showQuestion).toBeUndefined()
    expect(scope.history?.[0].overrides.audio?.showQuestion).toBeDefined()
  })

  it("does not invent a theme override for an untouched card", () => {
    expect(
      clearCurrentThemeSound(undefined, selection, ["showQuestion"]),
    ).toBeUndefined()
  })

  it("does not clear a different theme version", () => {
    expect(
      clearCurrentThemeSound(scope, { ...selection, version: "2.0.0" }, [
        "showQuestion",
      ]),
    ).toEqual(scope)
  })

  it.each([
    "opening",
    "closing",
    "media",
    "animation",
    "transition",
    "countdown",
    "leaderboard",
    "interimResults",
    "answerRecap",
  ] as const)("offers sound controls for the %s scene", (kind) =>
    expect(sceneSoundEvents(kind).length).toBeGreaterThan(0),
  )
})

describe("screen sound picker", () => {
  it("displays recording names rather than role names", () => {
    expect(
      soundRecordingName("/sounds/tadazz-countdown-drum-20260721.mp3"),
    ).toBe("Countdown Drum")
    expect(soundRecordingName("/media/room%20music.mp3")).toBe("room music.mp3")
    expect(
      soundRecordingName("/media/id.mp3", [
        { url: "/media/id.mp3", name: "Evening Waltz" },
      ]),
    ).toBe("Evening Waltz")
  })
  it("resolves the current pack name, including after switching packs", () => {
    const pack = selectSoundPack(createDefaultAudioExtras(), {
      ...CLASSIC_SOUND_PACK,
      id: "other",
      name: "Other",
      soundtrack: {
        ...CLASSIC_SOUND_PACK.soundtrack,
        question: {
          mode: "media",
          url: "/media/another.mp3",
          volume: 0.25,
          loop: true,
          fadeMs: 0,
          startOffsetSeconds: 0,
        },
      },
    })
    expect(inheritedCardMusic("question", pack)).toEqual({
      url: "/media/another.mp3",
      volume: 0.25,
      loop: true,
    })
    expect(
      inheritedCardMusic("question", createDefaultAudioExtras()).url,
    ).not.toBe("/media/another.mp3")
  })
  it("offers appropriate events for scene type and quiz/survey", () => {
    const scene = { kind: "countdown" } as SceneConfig
    expect(sceneMusicSlot(scene)).toBe("roundStart")
    expect(cardEffectGroups("scene", scene).flatMap((x) => x.ids)).toContain(
      "countdown-ended",
    )
    expect(
      cardEffectGroups("scene", scene).flatMap((x) => x.ids),
    ).not.toContain("personal-correct")
    expect(cardEffectGroups("survey").flatMap((x) => x.ids)).toContain(
      "personal-survey",
    )
    expect(cardEffectGroups("quiz").flatMap((x) => x.ids)).not.toContain(
      "personal-survey",
    )
  })
})
