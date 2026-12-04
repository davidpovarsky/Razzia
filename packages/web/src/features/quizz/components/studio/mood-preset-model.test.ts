import { describe, expect, it } from "vitest"
import {
  CLASSIC_SOUND_PACK,
  PLATFORM_AUDIO_ASSETS,
  audioExtrasSchema,
  createPlatformAudioExtras,
  resolveEffectiveAudioCue,
  resolvePlatformAudioDefaults,
  resolvePlatformSoundEffect,
  soundPackSchema,
  type AudioExtras,
} from "@razzia/extensions/core"
import {
  MOOD_PRESETS,
  createMoodSoundPack,
  findMoodPreset,
  moodBackground,
  moodBackgroundPreview,
  moodPresetId,
  moodPreview,
  resetMoodPreset,
  selectMoodPreset,
  type MoodPresetId,
} from "./mood-preset-model"

describe("optional mood defaults", () => {
  it.each(MOOD_PRESETS.map((preset) => preset.id))(
    "round-trips the %s pack through the saved audio schema",
    (id) => {
      const selected = selectMoodPreset(createPlatformAudioExtras(), id)
      const loaded = audioExtrasSchema.parse(
        JSON.parse(JSON.stringify(selected)),
      )

      expect(loaded).toEqual(selected)
      expect(moodPresetId(loaded)).toBe(id)
      expect(soundPackSchema.parse(loaded.pack)).toEqual(loaded.pack)
      expect(resolvePlatformAudioDefaults(loaded)).toEqual(
        resolvePlatformAudioDefaults(selected),
      )
    },
  )

  it.each(MOOD_PRESETS.map((preset) => preset.id))(
    "uses approved established music inputs and one voting owner for %s",
    (id) => {
      const pack = createMoodSoundPack(id)
      const approved = new Set<string>(
        PLATFORM_AUDIO_ASSETS.map((asset) => asset.url),
      )

      for (const setting of Object.values(pack.soundtrack ?? {})) {
        expect(approved.has(setting.url ?? "")).toBe(true)
        expect(setting.volume).toBeGreaterThan(0)
        expect(setting.volume).toBeLessThanOrEqual(0.7)
      }

      expect(pack.soundtrack?.voting).toBeUndefined()
      expect(approved.has(pack.cues?.answersMusic?.url ?? "")).toBe(true)
      expect(pack.effects).toEqual(CLASSIC_SOUND_PACK.effects)
      expect(pack.cues?.start).toEqual(CLASSIC_SOUND_PACK.cues.start)
      expect(pack.soundtrack?.openingIntro?.maxDurationMs).toBe(12000)
      expect(pack.soundtrack?.openingIntro?.loop).toBe(false)
    },
  )

  it("changes inherited music gain/fade without replacing user silence, URLs or timing", () => {
    const original = createPlatformAudioExtras()
    original.cues.answersMusic = {
      ...original.cues.answersMusic,
      enabled: false,
    }
    original.cues.showQuestion = {
      ...original.cues.showQuestion,
      source: "media",
      url: "/media/custom-question.mp3",
      volume: 0.17,
    }
    original.soundtrack = {
      ...original.soundtrack,
      results: {
        mode: "mute",
        volume: 0,
        loop: false,
        fadeMs: 0,
        startOffsetSeconds: 0,
      },
      recap: {
        mode: "media",
        url: "/media/custom-recap.mp3",
        volume: 0.22,
        loop: true,
        fadeMs: 250,
        startOffsetSeconds: 7,
      },
      lobby: {
        mode: "inherit",
        volume: 0.11,
        loop: false,
        fadeMs: 900,
        startOffsetSeconds: 8,
      },
    }
    original.effects = {
      "timer-ended": { mode: "mute", volume: 0, loop: false },
    }
    const before = structuredClone(original)
    Object.freeze(original)
    Object.freeze(original.cues)
    Object.freeze(original.soundtrack)
    const selected = selectMoodPreset(original, "elegant")
    const resolved = resolvePlatformAudioDefaults(selected)

    expect(original).toEqual(before)
    expect(selected.cues).toEqual(original.cues)
    expect(selected.soundtrack).toEqual(original.soundtrack)
    expect(selected.effects).toEqual(original.effects)
    expect(resolved.cues.answersMusic.enabled).toBe(false)
    expect(resolved.cues.showQuestion).toEqual(original.cues.showQuestion)
    expect(resolved.soundtrack?.results).toEqual(original.soundtrack.results)
    expect(resolved.soundtrack?.recap).toEqual(original.soundtrack.recap)
    expect(resolved.soundtrack?.lobby).toMatchObject({
      volume: 0.11,
      loop: false,
      fadeMs: 900,
      startOffsetSeconds: 8,
    })
    expect(resolved.soundtrack?.question?.volume).toBe(0.182)
    expect(resolved.soundtrack?.question?.fadeMs).toBe(1100)
    expect(resolvePlatformSoundEffect("timer-ended", selected)).toEqual({
      url: undefined,
      volume: 0,
      loop: false,
    })
  })

  it("keeps explicit per-card music and silent survey choices ahead of the new pack", () => {
    const globalAudio = resolvePlatformAudioDefaults(
      selectMoodPreset(undefined, "dramatic"),
    )
    const shared = {
      cueId: "answersMusic" as const,
      globalAudio,
      defaultUrl: "/unused-default.mp3",
    }
    const card = {
      mode: "custom" as const,
      url: "/media/card-voting.mp3",
      volume: 0.13,
      loop: true,
    }

    expect(
      resolveEffectiveAudioCue({
        ...shared,
        cardAudioCues: { answersMusic: card },
      }),
    ).toMatchObject({
      url: card.url,
      volume: 0.13,
      loop: true,
      shouldPlay: true,
    })
    expect(
      resolveEffectiveAudioCue({
        ...shared,
        cardAudioCues: {
          answersMusic: { mode: "mute", volume: 0, loop: false },
        },
      }),
    ).toMatchObject({
      shouldPlay: false,
      mutedByOverride: true,
    })
    expect(
      resolveEffectiveAudioCue({
        ...shared,
        sceneAudio: {
          mode: "custom",
          url: "/media/interlude-song.mp3",
          volume: 0.19,
          loop: false,
        },
      }),
    ).toMatchObject({
      url: "/media/interlude-song.mp3",
      volume: 0.19,
      loop: false,
    })
  })

  it("resets only the selected pack and preserves individually edited cues and effects", () => {
    const audio = selectMoodPreset(undefined, "dramatic")
    audio.cues.start = { ...audio.cues.start, enabled: false }
    audio.effects = {
      "personal-correct": {
        mode: "custom",
        url: "/media/custom-win.mp3",
        volume: 0.21,
        loop: false,
      },
    }
    const before = structuredClone(audio)
    const reset = resetMoodPreset(audio)

    expect(reset.packId).toBe(CLASSIC_SOUND_PACK.id)
    expect(reset.pack).toEqual(CLASSIC_SOUND_PACK)
    expect(reset.cues).toEqual(before.cues)
    expect(reset.effects).toEqual(before.effects)
    expect(audio).toEqual(before)
    expect(moodPresetId(reset)).toBeUndefined()
  })

  it("returns independent snapshots and does not mutate built-in defaults or other games", () => {
    const original = structuredClone(CLASSIC_SOUND_PACK)
    const first = selectMoodPreset(undefined, "fun-playful")
    const second = selectMoodPreset(undefined, "fun-playful")

    if (first.pack?.cues?.answersMusic) {
      first.pack.cues.answersMusic.volume = 0
    }

    const background = moodBackground("fun-playful")

    if (background.kind === "linear-gradient") {
      background.from = "#000000"
    }

    expect(second.pack?.cues?.answersMusic?.volume).toBeGreaterThan(0)
    expect(CLASSIC_SOUND_PACK).toEqual(original)
    expect(moodBackground("fun-playful")).not.toEqual(background)
  })

  it("previews a bounded-volume nonlooping owned recording without changing a saved choice", () => {
    const approved = new Set<string>(
      PLATFORM_AUDIO_ASSETS.map((asset) => asset.url),
    )
    const audio: AudioExtras = createPlatformAudioExtras()
    const before = structuredClone(audio)

    for (const preset of MOOD_PRESETS) {
      const preview = moodPreview(preset.id)
      expect(approved.has(preview.url ?? "")).toBe(true)
      expect(preview.volume).toBeGreaterThan(0)
      expect(preview.volume).toBeLessThanOrEqual(0.7)
      expect(preview.loop).toBe(false)
    }

    expect(audio).toEqual(before)
  })

  it("offers only explicit safe fixed background values and rejects unknown presets", () => {
    expect(MOOD_PRESETS.map((preset) => preset.id)).toEqual([
      "classic",
      "elegant",
      "fun-playful",
      "dramatic",
    ])
    for (const preset of MOOD_PRESETS) {
      const fill = moodBackground(preset.id)

      if (fill.kind === "solid") {
        expect(fill.color).toMatch(/^#[0-9a-f]{6}$/u)
      } else {
        expect(fill.from).toMatch(/^#[0-9a-f]{6}$/u)
        expect(fill.to).toMatch(/^#[0-9a-f]{6}$/u)
        expect(fill.angle).toBeGreaterThanOrEqual(0)
        expect(fill.angle).toBeLessThanOrEqual(360)
      }

      expect(moodBackgroundPreview(preset.id)).not.toMatch(
        /url\(|script|;|[<>]/iu,
      )
    }
    expect(findMoodPreset("unreviewed")).toBeUndefined()
    expect(() => createMoodSoundPack("unreviewed" as MoodPresetId)).toThrow(
      "Unknown mood preset",
    )
  })
})
