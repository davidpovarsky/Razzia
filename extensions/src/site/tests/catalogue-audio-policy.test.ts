import { describe, expect, it } from "vitest"
import { createDefaultAudioExtras } from "../../core/quiz-extras"
import { CLASSIC_SOUND_PACK, selectSoundPack } from "../../core/sound-packs"
import { applyThemeAudioDefaults } from "../../core/show-themes/audio"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { SOUNDTRACK_SLOT_IDS } from "../../core/constants"
import {
  PLATFORM_CUE_URLS,
  PLATFORM_SOUNDTRACK_DEFAULTS,
} from "../../core/platform-audio-base"
import { resolveCatalogueAudioTrack } from "../web/marketing/catalogue-audio-policy"

const audio = () =>
  applyThemeAudioDefaults(
    resolveShowTheme({ role: "manager" }),
    selectSoundPack(createDefaultAudioExtras(), {
      ...structuredClone(CLASSIC_SOUND_PACK),
      id: "gallery-pack",
      name: "Gallery pack",
      soundtrack: Object.fromEntries(
        SOUNDTRACK_SLOT_IDS.map((slot) => [
          slot,
          {
            mode: "media",
            url: `/media/pack-${slot}.mp3`,
            volume: 0.3,
            loop: true,
            fadeMs: 0,
            startOffsetSeconds: 2,
          },
        ]),
      ),
    }),
  )

describe("catalogue uses the game's shared audio configuration", () => {
  it.each(SOUNDTRACK_SLOT_IDS)("keeps selected pack music for %s", (slot) => {
    expect(resolveCatalogueAudioTrack({ slot, audio: audio() })).toMatchObject({
      url: `/media/pack-${slot}.mp3`,
      volume: 0.3,
      startOffsetSeconds: 2,
    })
  })

  it.each([
    ["question", "showQuestion"],
    ["voting", "answersMusic"],
    ["results", "revealResults"],
  ] as const)("honors custom and muted %s screen music", (slot, cueId) => {
    const base = audio()
    expect(
      resolveCatalogueAudioTrack({
        slot,
        audio: base,
        cardAudioCues: {
          [cueId]: {
            mode: "custom",
            url: "/media/screen.mp3",
            volume: 0.13,
            loop: false,
          },
        },
      }),
    ).toEqual({
      url: "/media/screen.mp3",
      volume: 0.13,
      loop: false,
      startOffsetSeconds: 0,
    })
    expect(
      resolveCatalogueAudioTrack({
        slot,
        audio: base,
        cardAudioCues: { [cueId]: { mode: "mute", volume: 0 } },
      }),
    ).toBeNull()
    expect(
      resolveCatalogueAudioTrack({
        slot,
        audio: base,
        cardAudioCues: { [cueId]: { mode: "inherit", volume: 0.8 } },
      })?.url,
    ).toBe(`/media/pack-${slot}.mp3`)
  })

  it("honors scene custom, mute and inheritance without mutating game settings", () => {
    const base = audio()
    const before = structuredClone(base)
    expect(
      resolveCatalogueAudioTrack({
        slot: "leaderboard",
        audio: base,
        sceneAudio: {
          mode: "custom",
          url: "/media/scene.mp3",
          volume: 0.19,
          loop: false,
        },
      }),
    ).toEqual({
      url: "/media/scene.mp3",
      volume: 0.19,
      loop: false,
      startOffsetSeconds: 0,
    })
    expect(
      resolveCatalogueAudioTrack({
        slot: "leaderboard",
        audio: base,
        sceneAudio: { mode: "mute", volume: 0, loop: false },
      }),
    ).toBeNull()
    expect(
      resolveCatalogueAudioTrack({
        slot: "leaderboard",
        audio: base,
        sceneAudio: { mode: "inherit", volume: 0.8, loop: false },
      })?.url,
    ).toBe("/media/pack-leaderboard.mp3")
    expect(base).toEqual(before)
  })

  it.each([0, 3.5])(
    "keeps an authored scene offset of %s seconds",
    (startOffsetSeconds) => {
      expect(
        resolveCatalogueAudioTrack({
          slot: "leaderboard",
          audio: audio(),
          sceneAudio: {
            mode: "custom",
            url: "/media/scene.mp3",
            volume: 0.19,
            loop: false,
            startOffsetSeconds,
          },
        })?.startOffsetSeconds,
      ).toBe(startOffsetSeconds)
    },
  )

  it.each([0, 1200])(
    "keeps an authored scene fade of %s milliseconds",
    (fadeMs) => {
      expect(
        resolveCatalogueAudioTrack({
          slot: "leaderboard",
          audio: audio(),
          sceneAudio: {
            mode: "custom",
            url: "/media/scene.mp3",
            volume: 0.19,
            loop: false,
            fadeMs,
          },
        })?.fadeMs,
      ).toBe(fadeMs)
    },
  )

  it("retains an authored stage maximum duration for the playback owner", () => {
    const base = audio()
    base.soundtrack!.voting!.maxDurationMs = 1400
    expect(
      resolveCatalogueAudioTrack({ slot: "voting", audio: base })
        ?.maxDurationMs,
    ).toBe(1400)
  })

  it("does not use a fallback after an explicitly muted pack stage", () => {
    const base = audio()
    base.soundtrack!.voting = {
      mode: "mute",
      volume: 0,
      loop: false,
      fadeMs: 0,
      startOffsetSeconds: 0,
    }
    expect(
      resolveCatalogueAudioTrack({ slot: "voting", audio: base }),
    ).toBeNull()
    expect(
      resolveCatalogueAudioTrack({
        slot: "voting",
        audio: base,
        cardAudioCues: {
          answersMusic: {
            mode: "custom",
            url: "/media/explicit.mp3",
            volume: 0.2,
          },
        },
      })?.url,
    ).toBe("/media/explicit.mp3")
  })
})

describe("ordinary Classic gallery music remains complete", () => {
  it.each(SOUNDTRACK_SLOT_IDS)(
    "keeps the approved default recording for %s",
    (slot) => {
      const resolved = applyThemeAudioDefaults(
        resolveShowTheme({ role: "manager" }),
      )
      const track = resolveCatalogueAudioTrack({ slot, audio: resolved })
      const expected =
        slot === "voting"
          ? PLATFORM_CUE_URLS.answersMusic
          : PLATFORM_SOUNDTRACK_DEFAULTS[slot]?.url
      expect(expected).toBeTruthy()
      expect(track?.url).toBe(expected)
      expect(track?.volume).toBeGreaterThan(0)
    },
  )
})
