import {
  CLASSIC_SOUND_PACK,
  PLATFORM_AUDIO_ASSETS,
  selectSoundPack,
  type AudioExtras,
  type SoundPack,
  type SoundtrackSlotId,
} from "@razzia/extensions/core"

export type MoodPresetId = "classic" | "elegant" | "fun-playful" | "dramatic"

/** Structural counterpart of the optional theme fill; no media URL or new saved schema. */
export type MoodBackgroundFill =
  | { kind: "solid"; color: string }
  | { kind: "linear-gradient"; from: string; to: string; angle: number }

interface MoodPreset {
  id: MoodPresetId
  packId: string
  name: string
  background: MoodBackgroundFill
  musicLevel: number
  fadeMs: number
}

/**
 * Deliberate mix/background choices using recordings in their established roles.
 * This does not classify the newer catalogue tracks or assert seamless loops.
 * Calibrated sound effects and timer endings are unchanged.
 */
export const MOOD_PRESETS: readonly MoodPreset[] = [
  {
    id: "classic",
    packId: "tadazz-mood-classic",
    name: "Classic Game Show",
    background: {
      kind: "linear-gradient",
      from: "#163953",
      to: "#07131f",
      angle: 135,
    },
    musicLevel: 1,
    fadeMs: 650,
  },
  {
    id: "elegant",
    packId: "tadazz-mood-elegant",
    name: "Elegant",
    background: {
      kind: "linear-gradient",
      from: "#303448",
      to: "#121722",
      angle: 120,
    },
    musicLevel: 0.7,
    fadeMs: 1100,
  },
  {
    id: "fun-playful",
    packId: "tadazz-mood-fun-playful",
    name: "Fun & Playful",
    background: {
      kind: "linear-gradient",
      from: "#482064",
      to: "#104659",
      angle: 135,
    },
    musicLevel: 0.95,
    fadeMs: 300,
  },
  {
    id: "dramatic",
    packId: "tadazz-mood-dramatic",
    name: "Dramatic",
    background: {
      kind: "linear-gradient",
      from: "#321428",
      to: "#080c19",
      angle: 155,
    },
    musicLevel: 1.08,
    fadeMs: 850,
  },
]

export function findMoodPreset(id: string) {
  return MOOD_PRESETS.find((preset) => preset.id === id)
}

export function moodPresetId(
  audio?: Pick<AudioExtras, "packId">,
): MoodPresetId | undefined {
  return MOOD_PRESETS.find((preset) => preset.packId === audio?.packId)?.id
}

function requireMoodPreset(id: MoodPresetId): MoodPreset {
  const preset = findMoodPreset(id)

  if (!preset) {
    throw new Error("Unknown mood preset")
  }

  return preset
}

export function createMoodSoundPack(id: MoodPresetId): SoundPack {
  const preset = requireMoodPreset(id)
  const pack = structuredClone(CLASSIC_SOUND_PACK)
  const level = (volume: number) =>
    Math.min(0.7, Number((volume * preset.musicLevel).toFixed(3)))
  const approved = new Map(
    PLATFORM_AUDIO_ASSETS.map((asset) => [asset.key, asset.url]),
  )

  // Results uses the established recap recording. The eight approved public
  // platform recordings are the only long-form music inputs in these presets.
  for (const [slot, setting] of Object.entries(pack.soundtrack) as Array<
    [SoundtrackSlotId, NonNullable<SoundPack["soundtrack"]>[SoundtrackSlotId]]
  >) {
    if (!setting) {
      continue
    }

    const key = slot === "results" ? "recap" : slot
    const asset = PLATFORM_AUDIO_ASSETS.find((item) => item.key === key)

    if (!asset) {
      continue
    }

    pack.soundtrack[slot] = {
      ...setting,
      url: asset.url,
      volume: level(setting.volume),
      fadeMs: slot === "openingIntro" ? setting.fadeMs : preset.fadeMs,
    }
  }

  // Voting stays cue-owned; adding a voting soundtrack would create a second bed.
  pack.cues.answersMusic = {
    ...pack.cues.answersMusic,
    url: approved.get("voting"),
    volume: level(pack.cues.answersMusic.volume),
  }

  return { ...pack, id: preset.packId, name: preset.name }
}

/** Changes only the portable default pack; all saved cue/stage/card overrides survive. */
export function selectMoodPreset(
  audio: AudioExtras | undefined,
  id: MoodPresetId,
): AudioExtras {
  return selectSoundPack(audio, createMoodSoundPack(id))
}

/** Reset the selected default, without deleting any explicit silence or custom choice. */
export function resetMoodPreset(audio?: AudioExtras): AudioExtras {
  return selectSoundPack(audio, CLASSIC_SOUND_PACK)
}

export function moodPreview(id: MoodPresetId) {
  const setting = createMoodSoundPack(id).soundtrack?.question

  return {
    url: setting?.url,
    volume: setting?.volume ?? 0,
    loop: false,
  }
}

export function moodBackground(id: MoodPresetId): MoodBackgroundFill {
  return structuredClone(requireMoodPreset(id).background)
}

/** Only trusted, fixed preset values reach this decorative swatch. */
export function moodBackgroundPreview(id: MoodPresetId): string {
  const fill = requireMoodPreset(id).background

  return fill.kind === "solid"
    ? fill.color
    : `linear-gradient(${fill.angle}deg, ${fill.from}, ${fill.to})`
}
