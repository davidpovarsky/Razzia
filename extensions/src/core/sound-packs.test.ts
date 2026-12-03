import { describe, expect, it } from "vitest"
import { CUE_IDS } from "./constants"
import {
  audioExtrasSchema,
  createDefaultAudioExtras,
  createDefaultQuizExtras,
  quizExtrasV1Schema,
  soundPackSchema,
  type AudioExtras,
  type SoundPack,
} from "./quiz-extras"
import {
  CLASSIC_SOUND_PACK,
  resolvePlatformSoundEffect,
  resolveSoundPack,
  selectSoundPack,
} from "./sound-packs"
import { SOUND_EFFECT_IDS } from "./sound-events"
import {
  normalizePlatformAudioSettings,
  PLATFORM_AUDIO_URLS,
  PLATFORM_CUE_URLS,
  PLATFORM_SOUNDTRACK_DEFAULTS,
  resolvePlatformAudioDefaults,
} from "./platform-audio-defaults"
import { PLATFORM_AUDIO_ASSETS } from "./platform-audio-assets"

const customPack = (): SoundPack => ({
  id: "evening-show",
  name: "Evening Show",
  version: 1,
  cues: {
    answersMusic: {
      source: "media",
      url: "/media/dramatic-timer.mp3",
      volume: 0.57,
      enabled: true,
      loop: true,
    },
  },
  soundtrack: {
    lobby: {
      mode: "media",
      url: "/media/welcome.mp3",
      volume: 0.44,
      loop: true,
      fadeMs: 900,
      startOffsetSeconds: 2,
    },
  },
  effects: {
    "timer-final": {
      mode: "custom",
      url: "/media/final-count.mp3",
      volume: 0.6,
      loop: false,
    },
  },
})

describe("platform sound packs", () => {
  it("keeps the exact Classic recording set, nine cues and all stable effect roles", () => {
    expect(soundPackSchema.parse(CLASSIC_SOUND_PACK)).toEqual(
      CLASSIC_SOUND_PACK,
    )
    expect(Object.keys(CLASSIC_SOUND_PACK.cues)).toEqual([...CUE_IDS])
    expect(Object.keys(CLASSIC_SOUND_PACK.effects)).toEqual([
      ...SOUND_EFFECT_IDS,
    ])
    expect(CLASSIC_SOUND_PACK.soundtrack).toEqual(PLATFORM_SOUNDTRACK_DEFAULTS)
    expect(CLASSIC_SOUND_PACK.effects).toMatchObject({
      "timer-tick": { volume: 0.27 },
      "timer-urgent": { volume: 0.34 },
      "timer-final": { volume: 0.42 },
      "survey-reveal": { volume: 0.9 },
      "top-pick-reveal": { volume: 0.7 },
    })
    expect(Object.keys(CLASSIC_SOUND_PACK.soundtrack)).toHaveLength(8)
    expect(CLASSIC_SOUND_PACK.soundtrack.voting).toBeUndefined()
    expect(CLASSIC_SOUND_PACK.cues.answersMusic.url).toBe(
      "/tadazz-show/music/platform/tzila-determined-pursuit-20261105.mp3",
    )
    expect(
      PLATFORM_AUDIO_ASSETS.find((asset) => asset.key === "voting")?.sha256,
    ).toBe("bbd4db307419437e490b9285e594a0c15a30c29de87a384c36567e0c36201f3d")
  })

  it("accepts old saved games without a pack and keeps the canonical global mix", () => {
    const audio = createDefaultAudioExtras()
    const parsed = audioExtrasSchema.parse(JSON.parse(JSON.stringify(audio)))
    expect(parsed.packId).toBeUndefined()
    expect(resolveSoundPack(parsed).id).toBe("tadazz-classic")
    const resolved = resolvePlatformAudioDefaults(parsed)
    expect(resolved.cues.answersMusic).toMatchObject({
      url: PLATFORM_AUDIO_URLS.voting,
      volume: 0.38,
      loop: true,
    })
    expect(resolved.soundtrack?.openingIntro).toMatchObject({
      url: PLATFORM_AUDIO_URLS.openingIntro,
      loop: false,
      maxDurationMs: 12000,
    })
    expect(resolved.soundtrack?.voting).toBeUndefined()
  })

  it("preserves the selected portable snapshot across complete game JSON roundtrip", () => {
    const extras = createDefaultQuizExtras("example", [], "0".repeat(64))
    extras.audio = selectSoundPack(extras.audio, customPack())
    extras.audio.effects = { "timer-tick": { mode: "mute", volume: 0 } }
    const parsed = quizExtrasV1Schema.parse(JSON.parse(JSON.stringify(extras)))
    expect(parsed.audio.pack).toEqual(customPack())
    expect(parsed.audio.packId).toBe("evening-show")
    expect(parsed.audio.effects?.["timer-tick"]?.mode).toBe("mute")
    expect(
      resolvePlatformAudioDefaults(parsed.audio).cues.answersMusic.url,
    ).toBe("/media/dramatic-timer.mp3")
  })

  it.each([
    { ...customPack(), id: "../bad-pack" },
    { ...customPack(), id: "a" },
    { ...customPack(), id: "UpperCase" },
    { ...customPack(), name: " " },
    { ...customPack(), name: "x".repeat(81) },
    { ...customPack(), version: 2 },
    { ...customPack(), surprise: true },
    { ...customPack(), effects: { "invented-event": { mode: "mute" } } },
    { ...customPack(), cues: { inventedCue: { source: "default" } } },
    { ...customPack(), soundtrack: { inventedSlot: { mode: "mute" } } },
    {
      ...customPack(),
      effects: { "timer-tick": { mode: "custom", url: "javascript:alert(1)" } },
    },
    {
      ...customPack(),
      cues: {
        answersMusic: {
          source: "media",
          url: "file:///secret",
          enabled: true,
          volume: 0.5,
          loop: true,
        },
      },
    },
    {
      ...customPack(),
      soundtrack: {
        lobby: { mode: "media", url: "//untrusted.example/a.mp3" },
      },
    },
  ])("rejects an unsafe or unsupported pack %#", (pack) => {
    expect(soundPackSchema.safeParse(pack).success).toBe(false)
  })

  it("inherits every missing pack role from Classic and applies the pack's own mix", () => {
    const audio = selectSoundPack(createDefaultAudioExtras(), customPack())
    const pack = resolveSoundPack(audio)
    const resolved = resolvePlatformAudioDefaults(audio)
    expect(pack.effects["story-begin"].url).toBe(PLATFORM_CUE_URLS.showQuestion)
    expect(pack.soundtrack.question?.url).toBe(PLATFORM_AUDIO_URLS.question)
    expect(resolved.cues.answersMusic).toEqual(customPack().cues?.answersMusic)
    expect(resolved.soundtrack?.lobby).toEqual(customPack().soundtrack?.lobby)
    expect(resolved.cues.showQuestion.url).toBe(PLATFORM_CUE_URLS.showQuestion)
    expect(resolved.pack).toEqual(audio.pack)
    expect(resolved.packId).toBe("evening-show")
  })

  it("ignores a mismatched snapshot and falls back safely for an unavailable pack", () => {
    const audio = createDefaultAudioExtras()
    audio.packId = "missing-pack"
    audio.pack = customPack()
    expect(resolveSoundPack(audio).id).toBe("tadazz-classic")
    expect(resolvePlatformAudioDefaults(audio).cues.answersMusic.url).toBe(
      PLATFORM_AUDIO_URLS.voting,
    )
    audio.packId = "tadazz-classic"
    expect(resolveSoundPack(audio).cues.answersMusic.url).toBe(
      PLATFORM_AUDIO_URLS.voting,
    )
  })

  it("switches packs without replacing manual cues, muted beds or effect overrides", () => {
    const audio = createDefaultAudioExtras()
    audio.cues.answersMusic = {
      source: "media",
      url: "/media/my-timer.mp3",
      volume: 0.21,
      enabled: false,
      loop: false,
    }
    audio.soundtrack!.lobby = {
      mode: "mute",
      volume: 0.7,
      loop: false,
      fadeMs: 0,
      startOffsetSeconds: 0,
    }
    audio.effects = {
      "timer-final": {
        mode: "custom",
        url: "/media/my-count.mp3",
        volume: 0.17,
      },
    }
    const before = structuredClone(audio)
    const selected = selectSoundPack(audio, customPack())
    const resolved = resolvePlatformAudioDefaults(selected)
    expect(resolved.cues.answersMusic).toEqual(audio.cues.answersMusic)
    expect(resolved.soundtrack?.lobby).toEqual(audio.soundtrack!.lobby)
    expect(resolvePlatformSoundEffect("timer-final", selected)).toEqual({
      url: "/media/my-count.mp3",
      volume: 0.17,
      loop: false,
    })
    const restored = selectSoundPack(selected, CLASSIC_SOUND_PACK)
    expect(restored.cues).toEqual(audio.cues)
    expect(restored.soundtrack).toEqual(audio.soundtrack)
    expect(restored.effects).toEqual(audio.effects)
    expect(audio).toEqual(before)
  })

  it("retains authored gain and timing on inherited roles while replacing factory placeholders", () => {
    const audio = createDefaultAudioExtras()
    audio.cues.answersMusic.volume = 0
    audio.cues.answersMusic.enabled = false
    audio.soundtrack!.lobby!.volume = 0.11
    audio.soundtrack!.lobby!.startOffsetSeconds = 4
    const resolved = resolvePlatformAudioDefaults(
      selectSoundPack(audio, customPack()),
    )
    expect(resolved.cues.answersMusic).toMatchObject({
      url: "/media/dramatic-timer.mp3",
      volume: 0,
      enabled: false,
    })
    expect(resolved.soundtrack?.lobby).toMatchObject({
      url: "/media/welcome.mp3",
      volume: 0.11,
      startOffsetSeconds: 4,
      fadeMs: 900,
    })
  })

  it("resolves effect overrides before pack and Classic, and never substitutes for explicit silence", () => {
    const audio = selectSoundPack(undefined, customPack())
    expect(resolvePlatformSoundEffect("timer-final", audio)).toEqual({
      url: "/media/final-count.mp3",
      volume: 0.6,
      loop: false,
    })
    audio.effects = { "timer-final": { mode: "mute", volume: 0.8 } }
    expect(resolvePlatformSoundEffect("timer-final", audio)).toEqual({
      url: undefined,
      volume: 0,
      loop: false,
    })
    audio.effects["timer-final"] = { mode: "inherit", volume: 0.8 }
    expect(resolvePlatformSoundEffect("timer-final", audio)?.url).toBe(
      "/media/final-count.mp3",
    )
    expect(resolvePlatformSoundEffect("unknown-event", audio)).toBeUndefined()
    for (const id of [
      "answer-selected",
      "personal-incorrect",
      "personal-survey",
    ]) {
      expect(resolvePlatformSoundEffect(id, audio)?.url).toBeUndefined()
    }
    expect(resolvePlatformSoundEffect("personal-correct", audio)?.url).toBe(
      PLATFORM_CUE_URLS.answerPressed,
    )
  })

  it("respects explicit pack silence and lets a manual media choice replace it", () => {
    const pack = customPack()
    pack.cues!.answersMusic!.enabled = false
    pack.soundtrack!.lobby!.mode = "mute"
    pack.effects!["timer-ended"] = { mode: "mute", volume: 0 }
    const audio = selectSoundPack(undefined, pack)
    const resolved = resolvePlatformAudioDefaults(audio)
    expect(resolved.cues.answersMusic.enabled).toBe(false)
    expect(resolved.soundtrack?.lobby?.mode).toBe("mute")
    expect(
      resolvePlatformSoundEffect("timer-ended", audio)?.url,
    ).toBeUndefined()
    audio.cues.answersMusic = { ...CLASSIC_SOUND_PACK.cues.answersMusic }
    audio.effects = {
      "timer-ended": { mode: "custom", url: "/media/my-end.mp3", volume: 0.4 },
    }
    expect(resolvePlatformAudioDefaults(audio).cues.answersMusic.enabled).toBe(
      true,
    )
    expect(resolvePlatformSoundEffect("timer-ended", audio)?.url).toBe(
      "/media/my-end.mp3",
    )
  })

  it("never mistakes selected packs or effect choices for the old factory placeholder", () => {
    const legacy = {
      cues: Object.fromEntries(
        CUE_IDS.map((id) => [
          id,
          {
            source: "default",
            volume: 0.8,
            enabled: true,
            loop: id === "answersMusic",
          },
        ]),
      ),
    } as AudioExtras
    expect(normalizePlatformAudioSettings(legacy)).not.toBe(legacy)
    for (const audio of [
      { ...legacy, packId: "evening-show" },
      { ...legacy, pack: customPack() },
      {
        ...legacy,
        effects: { "timer-tick": { mode: "mute" as const, volume: 0 } },
      },
    ]) {
      expect(normalizePlatformAudioSettings(audio)).toBe(audio)
    }
  })

  it("isolates selected and resolved packs from mutable caller references", () => {
    const pack = customPack()
    const selected = selectSoundPack(undefined, pack)
    pack.name = "Changed after selection"
    pack.cues!.answersMusic!.url = "/media/changed.mp3"
    const resolved = resolveSoundPack()
    resolved.soundtrack.lobby!.url = "/media/changed-default.mp3"
    expect(CLASSIC_SOUND_PACK.soundtrack.lobby?.url).toBe(
      PLATFORM_AUDIO_URLS.lobby,
    )
    expect(selected.pack?.name).toBe("Evening Show")
    expect(resolveSoundPack(selected).cues.answersMusic.url).toBe(
      "/media/dramatic-timer.mp3",
    )
  })
  it("projects manual phase cues into animation effects without altering untouched effect mixes", () => {
    const audio = createDefaultAudioExtras()
    expect(resolvePlatformSoundEffect("top-pick-reveal", audio)).toEqual({
      url: PLATFORM_CUE_URLS.answerPressed,
      volume: 0.7,
      loop: false,
    })
    audio.cues.revealResults = {
      source: "media",
      url: "/media/manual-reveal.mp3",
      volume: 0.29,
      enabled: true,
      loop: false,
    }
    expect(resolvePlatformSoundEffect("survey-reveal", audio)).toEqual({
      url: "/media/manual-reveal.mp3",
      volume: 0.29,
      loop: false,
    })
    expect(resolvePlatformSoundEffect("top-pick-reveal", audio)?.url).toBe(
      "/media/manual-reveal.mp3",
    )
    expect(resolvePlatformSoundEffect("timer-tick", audio)).toMatchObject({
      volume: 0.27,
    })
    audio.effects = {
      "survey-reveal": {
        mode: "custom",
        url: "/media/event-specific.mp3",
        volume: 0.11,
      },
    }
    expect(resolvePlatformSoundEffect("survey-reveal", audio)).toEqual({
      url: "/media/event-specific.mp3",
      volume: 0.11,
      loop: false,
    })
    audio.effects["survey-reveal"] = { mode: "inherit", volume: 0.8 }
    expect(resolvePlatformSoundEffect("survey-reveal", audio)?.url).toBe(
      "/media/manual-reveal.mp3",
    )
  })

  it("derives missing pack effects from explicit pack cues while respecting a saved effect choice", () => {
    const pack = customPack()
    pack.cues!.showQuestion = {
      source: "media",
      url: "/media/pack-transition.mp3",
      volume: 0.26,
      enabled: true,
      loop: false,
    }
    const audio = selectSoundPack(undefined, pack)
    expect(resolvePlatformSoundEffect("story-begin", audio)).toEqual({
      url: "/media/pack-transition.mp3",
      volume: 0.26,
      loop: false,
    })
    pack.effects!["story-begin"] = {
      mode: "custom",
      url: "/media/explicit-animation.mp3",
      volume: 0.13,
    }
    expect(
      resolvePlatformSoundEffect(
        "story-begin",
        selectSoundPack(undefined, pack),
      ),
    ).toEqual({
      url: "/media/explicit-animation.mp3",
      volume: 0.13,
      loop: false,
    })
    pack.cues!.answerPressed = {
      source: "default",
      volume: 0.8,
      enabled: false,
      loop: false,
    }
    expect(
      resolvePlatformSoundEffect(
        "answer-submitted",
        selectSoundPack(undefined, pack),
      )?.url,
    ).toBeUndefined()
  })

  it("preserves manual recordings and mute when a resolved mix is saved as a new portable pack", () => {
    const audio = selectSoundPack(undefined, customPack())
    audio.cues.revealResults = {
      source: "media",
      url: "/media/save-this-reveal.mp3",
      volume: 0.31,
      enabled: true,
      loop: false,
    }
    audio.cues.answerPressed.enabled = false
    const resolved = resolvePlatformAudioDefaults(audio)
    const effects = Object.fromEntries(
      SOUND_EFFECT_IDS.map((id) => {
        const setting = resolvePlatformSoundEffect(id, audio)!

        return [
          id,
          {
            mode: setting.url ? "custom" : "mute",
            url: setting.url,
            volume: setting.volume,
            loop: setting.loop,
          },
        ]
      }),
    ) as NonNullable<SoundPack["effects"]>
    const savedPack = soundPackSchema.parse({
      id: "saved-live-mix",
      name: "Saved live mix",
      version: 1,
      cues: resolved.cues,
      soundtrack: resolved.soundtrack,
      effects,
    })
    const otherGame = selectSoundPack(createDefaultAudioExtras(), savedPack)
    expect(resolvePlatformSoundEffect("survey-reveal", otherGame)).toEqual({
      url: "/media/save-this-reveal.mp3",
      volume: 0.31,
      loop: false,
    })
    expect(
      resolvePlatformSoundEffect("answer-submitted", otherGame)?.url,
    ).toBeUndefined()
    expect(
      resolvePlatformSoundEffect("personal-correct", otherGame)?.url,
    ).toBeUndefined()
    expect(resolvePlatformSoundEffect("timer-final", otherGame)).toEqual({
      url: "/media/final-count.mp3",
      volume: 0.6,
      loop: false,
    })
  })

  it("normalizes named phase podium aliases and preserves manual effect mute", () => {
    const audio = createDefaultAudioExtras()
    audio.effects = {
      podium1: { mode: "custom", url: "/media/winner.mp3", volume: 0.3 },
      podium2: { mode: "mute", volume: 0.8 },
    }
    expect(resolvePlatformSoundEffect("phase-podium1", audio)).toEqual({
      url: "/media/winner.mp3",
      volume: 0.3,
      loop: false,
    })
    expect(resolvePlatformSoundEffect("phase-podium2", audio)).toEqual({
      url: undefined,
      volume: 0,
      loop: false,
    })
    expect(resolvePlatformSoundEffect("phase-unknown", audio)).toBeUndefined()
  })
})
