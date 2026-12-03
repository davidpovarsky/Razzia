import { CUE_IDS, type CueId, type SoundtrackSlotId } from "./constants"
import type { CardAudioCueOverride } from "./card-appearance"
import {
  PLATFORM_CUE_URLS,
  PLATFORM_SOUNDTRACK_DEFAULTS,
} from "./platform-audio-base"
import type {
  AudioExtras,
  AudioCueSetting,
  SoundPack,
  SoundtrackSetting,
} from "./quiz-extras"
import {
  SOUND_EFFECT_IDS,
  SOUND_EFFECT_CUE_IDS,
  type SoundEffectId,
} from "./sound-events"

export type { SoundPack } from "./quiz-extras"

export type ResolvedSoundPack = SoundPack & {
  cues: Record<CueId, AudioCueSetting>
  soundtrack: Partial<Record<SoundtrackSlotId, SoundtrackSetting>>
  effects: Record<SoundEffectId, CardAudioCueOverride>
}

const effect = (url: string, volume = 0.8): CardAudioCueOverride => ({
  mode: "custom",
  url,
  volume,
  loop: false,
})

const silentEffect = (): CardAudioCueOverride => ({
  mode: "mute",
  volume: 0,
  loop: false,
})

/** Raw persisted choices only; factory defaults must not replace calibrated effects. */
function explicitCueEffect(
  cue?: AudioCueSetting,
): CardAudioCueOverride | undefined {
  if (!cue || (cue.source !== "media" && cue.enabled)) {
    return undefined
  }

  return cue.enabled
    ? { mode: "custom", url: cue.url, volume: cue.volume, loop: cue.loop }
    : { mode: "mute", volume: 0, loop: false }
}

/** The exact Creating Worlds / Classic recordings; no customer narration. */
export const CLASSIC_SOUND_PACK: ResolvedSoundPack = {
  id: "tadazz-classic",
  name: "Tadazz Classic",
  version: 1,
  cues: Object.fromEntries(
    CUE_IDS.map((id) => [
      id,
      {
        source: "media",
        url: PLATFORM_CUE_URLS[id],
        volume: id === "answersMusic" ? 0.38 : 0.8,
        enabled: true,
        loop: id === "answersMusic",
      },
    ]),
  ) as Record<CueId, AudioCueSetting>,
  soundtrack: structuredClone(PLATFORM_SOUNDTRACK_DEFAULTS),
  effects: {
    "answer-selected": silentEffect(),
    "answer-submitted": effect(PLATFORM_CUE_URLS.answerPressed),
    "timer-start": effect(PLATFORM_CUE_URLS.start),
    "timer-tick": effect("/sounds/tadazz-timer-tick-20261108.mp3", 0.27),
    "timer-urgent": effect("/sounds/tadazz-timer-urgent-20261108.mp3", 0.34),
    "timer-final": effect("/sounds/tadazz-timer-final-20261108.mp3", 0.42),
    "timer-ended": effect("/sounds/tadazz-timer-end-368edc1d9522.mp3"),
    "vote-locked": effect(PLATFORM_CUE_URLS.revealResults),
    "countdown-ended": effect(PLATFORM_CUE_URLS.revealResults),
    "survey-reveal": effect(PLATFORM_CUE_URLS.revealResults, 0.9),
    "top-pick-reveal": effect(PLATFORM_CUE_URLS.answerPressed, 0.7),
    "story-begin": effect(PLATFORM_CUE_URLS.showQuestion),
    "wipe-covered": effect(PLATFORM_CUE_URLS.showQuestion),
    "company-ident": effect(PLATFORM_CUE_URLS.showQuestion),
    "tadazz-welcome": effect(PLATFORM_CUE_URLS.showQuestion),
    "opening-portal": effect(PLATFORM_CUE_URLS.showQuestion),
    "opening-logo": effect(PLATFORM_CUE_URLS.showQuestion),
    "directory-loaded": effect(PLATFORM_CUE_URLS.answerPressed),
    "phone-ready": effect(PLATFORM_CUE_URLS.answerPressed),
    "readiness-grid": effect(PLATFORM_CUE_URLS.answerPressed),
    "round-launch": effect(PLATFORM_CUE_URLS.showQuestion),
    "story-progress-update": effect(PLATFORM_CUE_URLS.answerPressed),
    "story-assembled": effect(PLATFORM_CUE_URLS.revealResults),
    "story-live-hold": effect(PLATFORM_CUE_URLS.showQuestion),
    "finale-impact": effect(PLATFORM_CUE_URLS.podium1),
    "curtains-closed": effect(PLATFORM_CUE_URLS.showQuestion),
    podium1: effect(PLATFORM_CUE_URLS.podium1),
    podium2: effect(PLATFORM_CUE_URLS.podium2),
    podium3: effect(PLATFORM_CUE_URLS.podium3),
    "personal-correct": effect(PLATFORM_CUE_URLS.answerPressed),
    "personal-incorrect": silentEffect(),
    "personal-survey": silentEffect(),
  },
}

export const BUILT_IN_SOUND_PACKS: readonly SoundPack[] = [CLASSIC_SOUND_PACK]

/** Stored inheritance follows later pack selection without copying it into overrides. */
export function createInheritedClassicAudio(): AudioExtras {
  const cues = Object.fromEntries(
    CUE_IDS.map((id) => [
      id,
      { ...CLASSIC_SOUND_PACK.cues[id], source: "default", url: undefined },
    ]),
  ) as AudioExtras["cues"]
  const soundtrack = Object.fromEntries(
    Object.entries(CLASSIC_SOUND_PACK.soundtrack).map(([slot, setting]) => [
      slot,
      { ...setting, mode: "inherit", url: undefined },
    ]),
  ) as AudioExtras["soundtrack"]

  return { cues, soundtrack }
}

/** Resolve a portable pack independently of game identity, theme, or editor state. */
export function resolveSoundPack(
  audio?: Pick<AudioExtras, "packId" | "pack">,
): ResolvedSoundPack {
  const selectedId = audio?.packId ?? audio?.pack?.id ?? CLASSIC_SOUND_PACK.id
  const selected =
    (audio?.pack?.id === selectedId ? audio.pack : undefined) ??
    BUILT_IN_SOUND_PACKS.find((pack) => pack.id === selectedId) ??
    CLASSIC_SOUND_PACK
  const cues = Object.fromEntries(
    CUE_IDS.map((id) => {
      const setting = selected.cues?.[id]
      const fallback = CLASSIC_SOUND_PACK.cues[id]

      return [
        id,
        setting?.source === "media"
          ? { ...setting }
          : {
              ...fallback,
              ...setting,
              source: "media",
              url: fallback.url,
            },
      ]
    }),
  ) as Record<CueId, AudioCueSetting>
  const soundtrack = structuredClone(CLASSIC_SOUND_PACK.soundtrack)

  for (const [slot, setting] of Object.entries(
    selected.soundtrack ?? {},
  ) as Array<[SoundtrackSlotId, SoundtrackSetting]>) {
    if (setting.mode !== "inherit") {
      soundtrack[slot] = { ...setting }
    }
  }

  const effects = Object.fromEntries(
    SOUND_EFFECT_IDS.map((id) => {
      const setting = selected.effects?.[id]
      const cueId = SOUND_EFFECT_CUE_IDS[id]
      const cueOverride = cueId
        ? explicitCueEffect(selected.cues?.[cueId])
        : undefined

      return [
        id,
        {
          ...(setting && setting.mode !== "inherit"
            ? setting
            : (cueOverride ?? CLASSIC_SOUND_PACK.effects[id])),
        },
      ]
    }),
  ) as Record<SoundEffectId, CardAudioCueOverride>

  return { ...selected, cues, soundtrack, effects }
}

/** Switching the pack changes inherited roles only, preserving all manual choices. */
export function selectSoundPack(
  audio: AudioExtras | undefined,
  pack: SoundPack,
): AudioExtras {
  return {
    ...(audio ?? createInheritedClassicAudio()),
    packId: pack.id,
    pack: structuredClone(pack),
  }
}

export function resolvePlatformSoundEffect(
  name: string,
  audio?: AudioExtras,
): { url?: string; volume: number; loop: boolean } | undefined {
  const normalizedName = name.startsWith("phase-") ? name.slice(6) : name

  if (!(SOUND_EFFECT_IDS as readonly string[]).includes(normalizedName)) {
    return undefined
  }

  const id = normalizedName as SoundEffectId
  const manual = audio?.effects?.[id]
  const cueId = SOUND_EFFECT_CUE_IDS[id]
  const cueOverride = cueId ? explicitCueEffect(audio?.cues[cueId]) : undefined
  const setting =
    manual && manual.mode !== "inherit"
      ? manual
      : (cueOverride ?? resolveSoundPack(audio).effects[id])

  return {
    url: setting.mode === "mute" ? undefined : setting.url,
    volume: setting.mode === "mute" ? 0 : setting.volume,
    loop: setting.mode === "mute" ? false : (setting.loop ?? false),
  }
}
