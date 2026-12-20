import { describe, expect, it } from "vitest"
import { createDefaultAudioExtras } from "../core/quiz-extras"
import { CLASSIC_SOUND_PACK, selectSoundPack } from "../core/sound-packs"
import { resolveShowTheme } from "../core/show-themes/resolve"
import { applyThemeAudioDefaults } from "../core/show-themes/audio"
import { resolveGameAudioEffect } from "./game-audio-effects"
import { resolveTadazzAudioPolicy } from "./tadazz-audio-policy"

const packed = () =>
  selectSoundPack(createDefaultAudioExtras(), {
    ...structuredClone(CLASSIC_SOUND_PACK),
    id: "custom-audition",
    name: "Custom audition",
    cues: {
      ...CLASSIC_SOUND_PACK.cues,
      answersMusic: {
        source: "media",
        url: "/media/custom-timer.mp3",
        volume: 0.25,
        enabled: true,
        loop: true,
      },
      showQuestion: {
        source: "media",
        url: "/media/custom-intro.mp3",
        volume: 0.4,
        enabled: true,
        loop: false,
      },
    },
    soundtrack: {
      ...CLASSIC_SOUND_PACK.soundtrack,
      lobby: {
        mode: "media",
        url: "/media/custom-lobby.mp3",
        volume: 0.18,
        loop: true,
        fadeMs: 650,
        startOffsetSeconds: 0,
      },
    },
    effects: {
      ...CLASSIC_SOUND_PACK.effects,
      "timer-ended": {
        mode: "custom",
        url: "/media/custom-end.mp3",
        volume: 0.5,
      },
    },
  })

describe("one platform audio policy across games and renderers", () => {
  it.each([
    ["opening", "lobby"],
    ["closing", "finale"],
    ["quiz", "question"],
    ["survey", "question"],
    ["question", "question"],
    ["answerCards", "question"],
    ["voting", "voting"],
    ["voteLocked", "results"],
    ["personalResult", "results"],
    ["results", "results"],
    ["leaderboard", "leaderboard"],
    ["interimResults", "results"],
    ["answerRecap", "recap"],
    ["countdown", "roundStart"],
    ["transition", "roundStart"],
    ["animation", "roundStart"],
    ["media", "question"],
    ["interlude", "roundStart"],
  ])("routes %s to %s", (sceneKind, slot) => {
    expect(resolveTadazzAudioPolicy({ sceneKind }).slot).toBe(slot)
  })

  it.each(["tadazz-classic", "razzia-original"])(
    "keeps sound pack independent of %s visual defaults",
    (id) => {
      const theme = resolveShowTheme({
        selection: { id, version: "1.0.0", legacyPolicy: "theme-defaults" },
        role: "spectator",
      })
      const audio = applyThemeAudioDefaults(theme, packed())
      expect(audio.cues.answersMusic.url).toBe("/media/custom-timer.mp3")
      expect(audio.soundtrack?.lobby?.url).toBe("/media/custom-lobby.mp3")
      expect(audio.packId).toBe("custom-audition")
    },
  )

  it("mixes the opening countdown over both inherited and saved recordings", () => {
    const audio = createDefaultAudioExtras()
    const resolve = (opening: { volume?: number; muted?: boolean }) => {
      const theme = resolveShowTheme({
        role: "manager",
        selection: {
          id: "tadazz-classic",
          version: "1.0.0",
          overrides: { audio: { opening } },
        },
      })

      return resolveGameAudioEffect({ name: "timer-start", audio, theme })
    }
    audio.cues.start = {
      source: "default",
      enabled: true,
      volume: 0.27,
      loop: false,
    }
    expect(resolve({ volume: 0.61 })).toMatchObject({
      url: "/sounds/boump.mp3",
      volume: 0.61,
    })
    expect(resolve({ muted: true })?.url).toBeUndefined()
    const url = "/media/fixture-start.mp3"
    audio.cues.start = {
      source: "media",
      url,
      enabled: true,
      volume: 0.31,
      loop: false,
    }
    expect(resolve({})).toMatchObject({ url, volume: 0.31 })
    expect(resolve({ volume: 0.61 })).toMatchObject({ url, volume: 0.61 })
    expect(resolve({ muted: true })?.url).toBeUndefined()
  })

  it("retains a manual soundtrack mute across visual theme selection", () => {
    const audio = packed()
    audio.soundtrack = {
      ...audio.soundtrack,
      lobby: {
        mode: "mute",
        volume: 0,
        loop: false,
        fadeMs: 0,
        startOffsetSeconds: 0,
      },
    }
    const theme = resolveShowTheme({ role: "spectator" })
    expect(applyThemeAudioDefaults(theme, audio).soundtrack?.lobby?.mode).toBe(
      "mute",
    )
  })

  it("uses the selected pack for animated timer events and phase effects", () => {
    const theme = resolveShowTheme({ role: "spectator" })
    expect(
      resolveGameAudioEffect({ name: "timer-ended", audio: packed(), theme }),
    ).toMatchObject({ url: "/media/custom-end.mp3", volume: 0.5 })
    expect(
      resolveGameAudioEffect({
        name: "phase-showQuestion",
        audio: packed(),
        theme,
      }),
    ).toMatchObject({ url: "/media/custom-intro.mp3", volume: 0.4 })
  })

  it("never falls back after a deliberately muted effect", () => {
    const audio = packed()
    audio.effects = { "timer-ended": { mode: "mute", volume: 0 } }
    expect(
      resolveGameAudioEffect({
        name: "timer-ended",
        audio,
        theme: resolveShowTheme({ role: "spectator" }),
        fallbackUrl: "/sounds/boump.mp3",
      }),
    ).toMatchObject({ url: undefined, volume: 0 })
  })

  it("makes a manual card choice win over theme event choices", () => {
    const theme = resolveShowTheme({
      selection: {
        id: "tadazz-classic",
        version: "1.0.0",
        overrides: {
          audio: {
            revealResults: { mediaUrl: "/media/theme-reveal.mp3", volume: 0.7 },
          },
        },
      },
      role: "spectator",
    })
    expect(
      resolveGameAudioEffect({
        name: "survey-reveal",
        audio: packed(),
        theme,
        cardAudioCues: {
          revealResults: {
            mode: "custom",
            url: "/media/card-reveal.mp3",
            volume: 0.31,
          },
        },
      }),
    ).toMatchObject({ url: "/media/card-reveal.mp3", volume: 0.31 })
    expect(
      resolveGameAudioEffect({
        name: "survey-reveal",
        audio: packed(),
        theme,
        cardAudioCues: { revealResults: { mode: "mute", volume: 0 } },
      })?.url,
    ).toBeUndefined()
  })

  it("does not play audience timer effects on a player, or local confirms on projector", () => {
    expect(
      resolveGameAudioEffect({
        name: "timer-ended",
        audio: packed(),
        theme: resolveShowTheme({ role: "player" }),
      })?.url,
    ).toBeUndefined()
    expect(
      resolveGameAudioEffect({
        name: "answer-submitted",
        audio: packed(),
        theme: resolveShowTheme({ role: "spectator" }),
      })?.url,
    ).toBeUndefined()
  })

  it("preserves intentional silent selection effects and calibrated timer/reveal gains", () => {
    expect(
      resolveGameAudioEffect({ name: "answer-selected" })?.url,
    ).toBeUndefined()
    expect(resolveGameAudioEffect({ name: "timer-tick" })?.volume).toBe(0.27)
    expect(resolveGameAudioEffect({ name: "timer-urgent" })?.volume).toBe(0.34)
    expect(resolveGameAudioEffect({ name: "timer-final" })?.volume).toBe(0.42)
    expect(
      resolveGameAudioEffect({
        name: "survey-reveal",
        audio: createDefaultAudioExtras(),
        theme: resolveShowTheme({ role: "spectator" }),
      })?.volume,
    ).toBe(0.9)
  })
  it("resolves phase aliases with explicit effect precedence over manual legacy cues", () => {
    const audio = packed()
    audio.cues.podium1 = {
      source: "media",
      url: "/media/manual-cue.mp3",
      enabled: true,
      volume: 0.6,
      loop: false,
    }
    audio.effects = {
      podium1: {
        mode: "custom",
        url: "/media/manual-effect.mp3",
        volume: 0.24,
      },
    }
    expect(
      resolveGameAudioEffect({
        name: "phase-podium1",
        audio,
        theme: resolveShowTheme({ role: "spectator" }),
      }),
    ).toMatchObject({ url: "/media/manual-effect.mp3", volume: 0.24 })
  })

  it("keeps lobby confirmations separate from authored phase cue overrides", () => {
    const audio = createDefaultAudioExtras()
    audio.cues.answerPressed = {
      source: "media",
      url: "/media/manual-answer.mp3",
      enabled: true,
      volume: 0.6,
      loop: false,
    }
    audio.cues.start = {
      source: "media",
      url: "/media/manual-opening.mp3",
      enabled: true,
      volume: 0.6,
      loop: false,
    }
    const theme = resolveShowTheme({ role: "spectator" })
    for (const name of ["directory-loaded", "phone-ready", "readiness-grid"]) {
      expect(resolveGameAudioEffect({ name, audio, theme })).toEqual(
        resolveGameAudioEffect({ name, theme }),
      )
    }
  })
})

describe("screen-scoped sound effect overrides", () => {
  const theme = resolveShowTheme({ role: "spectator" })
  const player = resolveShowTheme({ role: "player" })
  const custom = {
    mode: "custom" as const,
    url: "/media/card-end.mp3",
    volume: 0.31,
  }
  it("plays a local recording before the pack and legacy phase cue", () => {
    expect(
      resolveGameAudioEffect({
        name: "timer-ended",
        audio: packed(),
        theme,
        cardAudioCues: {
          revealResults: { mode: "mute", volume: 0 },
          effects: { "timer-ended": custom },
        },
      }),
    ).toEqual({ url: custom.url, volume: 0.31, loop: false })
    expect(
      resolveGameAudioEffect({ name: "timer-ended", audio: packed(), theme }),
    ).toMatchObject({ url: "/media/custom-end.mp3" })
  })
  it("mutes one event without muting other effects", () => {
    expect(
      resolveGameAudioEffect({
        name: "timer-ended",
        audio: packed(),
        theme,
        cardAudioCues: {
          effects: { "timer-ended": { mode: "mute", volume: 0 } },
        },
      }),
    ).toEqual({ volume: 0, loop: false })
    expect(
      resolveGameAudioEffect({
        name: "timer-start",
        audio: packed(),
        theme,
        cardAudioCues: {
          effects: { "timer-ended": { mode: "mute", volume: 0 } },
        },
      })?.url,
    ).toBeTruthy()
  })
  it("keeps scene and question selections isolated", () => {
    expect(
      resolveGameAudioEffect({
        name: "timer-ended",
        audio: packed(),
        theme,
        sceneEffects: {},
        cardAudioCues: { effects: { "timer-ended": custom } },
      }),
    ).toMatchObject({ url: "/media/custom-end.mp3" })
    expect(
      resolveGameAudioEffect({
        name: "opening-logo",
        audio: packed(),
        theme,
        sceneEffects: { "opening-logo": custom },
      }),
    ).toMatchObject({ url: custom.url })
  })
  it("retains player-only effect ownership", () => {
    const cardAudioCues = { effects: { "personal-incorrect": custom } }
    expect(
      resolveGameAudioEffect({
        name: "personal-incorrect",
        audio: packed(),
        theme: player,
        cardAudioCues,
      }),
    ).toMatchObject({ url: custom.url })
    expect(
      resolveGameAudioEffect({
        name: "personal-incorrect",
        audio: packed(),
        theme,
        cardAudioCues,
      }),
    ).toEqual({ volume: 0, loop: false })
  })
})

describe("gallery timer-expiry policy before all audio overrides", () => {
  it.each([
    "timer-ended",
    "vote-locked",
    "phase-timer-ended",
    "timerExpired",
    "voteLocked",
  ])("silences %s even when a fallback recording is supplied", (name) => {
    expect(
      resolveGameAudioEffect({
        name,
        audioContext: "gallery-preview",
        audio: packed(),
        theme: resolveShowTheme({ role: "spectator" }),
        cardAudioCues: {
          effects: {
            "timer-ended": {
              mode: "custom",
              url: "/media/card.mp3",
              volume: 1,
            },
          },
        },
        sceneEffects: {
          "timer-ended": { mode: "custom", url: "/media/scene.mp3", volume: 1 },
        },
        fallbackUrl: "/sounds/loud-buzzer.mp3",
        fallbackVolume: 1,
      }),
    ).toEqual({ volume: 0, loop: false })
  })

  it.each(["tadazz-classic", "razzia-original", "family-mixup"])(
    "preserves live/editor expiry and other gallery effects for %s",
    (id) => {
      const theme = resolveShowTheme({
        selection: { id, version: "1.0.0", legacyPolicy: "theme-defaults" },
        role: "spectator",
      })
      const audio = packed()
      expect(
        resolveGameAudioEffect({ name: "timer-ended", audio, theme })?.url,
      ).toBe("/media/custom-end.mp3")
      expect(
        resolveGameAudioEffect({
          name: "timer-ended",
          audioContext: "gameplay",
          audio,
          theme,
        })?.url,
      ).toBe("/media/custom-end.mp3")
      for (const name of [
        "timer-start",
        "timer-tick",
        "timer-urgent",
        "timer-final",
        "countdown-ended",
        "survey-reveal",
        "top-pick-reveal",
        "opening-logo",
        "podium1",
        "curtains-closed",
      ]) {
        expect(
          resolveGameAudioEffect({
            name,
            audioContext: "gallery-preview",
            audio,
            theme,
          }),
        ).toEqual(resolveGameAudioEffect({ name, audio, theme }))
      }
    },
  )

  it("keeps custom reveal and selection effects in the gallery", () => {
    const audio = packed()
    audio.effects = {
      "survey-reveal": {
        mode: "custom",
        url: "/media/custom-reveal.mp3",
        volume: 0.27,
      },
      "answer-submitted": {
        mode: "custom",
        url: "/media/custom-confirm.mp3",
        volume: 0.2,
      },
    }
    expect(
      resolveGameAudioEffect({
        name: "survey-reveal",
        audioContext: "gallery-preview",
        audio,
        theme: resolveShowTheme({ role: "manager" }),
      }),
    ).toMatchObject({ url: "/media/custom-reveal.mp3", volume: 0.27 })
    expect(
      resolveGameAudioEffect({
        name: "answer-submitted",
        audioContext: "gallery-preview",
        audio,
        theme: resolveShowTheme({ role: "player" }),
      }),
    ).toMatchObject({ url: "/media/custom-confirm.mp3", volume: 0.2 })
  })
})
