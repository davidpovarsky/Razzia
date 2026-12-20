import type { AudioExtras } from "../core/quiz-extras"
import {
  isAudioEffectAllowed,
  type AudioPlaybackContext,
} from "../core/audio-playback-context"
import type {
  CardAudioOverrides,
  CardSoundEffects,
} from "../core/card-appearance"
import type { CueId } from "../core/constants"
import { SOUND_EFFECT_CUE_IDS, type SoundEffectId } from "../core/sound-events"
import { resolvePlatformSoundEffect } from "../core/sound-packs"
import { resolvePlatformAudioDefaults } from "../core/platform-audio-defaults"
import { isSafeMediaUrl } from "../core/media"
import type { ResolvedShowTheme } from "../core/show-themes/resolve"
import { CUE_THEME_EVENTS, resolveThemeEffect } from "../core/show-themes/audio"

export interface GameAudioEffect {
  url?: string
  volume: number
  loop: boolean
}

/** The same semantic effect resolver serves live play and every preview. */
export function resolveGameAudioEffect({
  name,
  audioContext,
  audio,
  cardAudioCues,
  sceneEffects,
  theme,
  fallbackUrl,
  fallbackVolume,
}: {
  name: string
  audioContext?: AudioPlaybackContext
  audio?: AudioExtras
  cardAudioCues?: CardAudioOverrides | null
  sceneEffects?: CardSoundEffects
  theme?: ResolvedShowTheme | null
  fallbackUrl?: string
  fallbackVolume?: number
}): GameAudioEffect | undefined {
  if (!isAudioEffectAllowed(name, audioContext)) {
    return { volume: 0, loop: false }
  }

  const themed = theme ? resolveThemeEffect(theme, name) : undefined
  const localPlayerEffect =
    name === "answer-selected" ||
    name === "answer-submitted" ||
    name.startsWith("personal-")

  if (
    theme &&
    (localPlayerEffect ? theme.role !== "player" : theme.role === "player")
  ) {
    return { volume: 0, loop: false }
  }

  const normalizedName = name.startsWith("phase-") ? name.slice(6) : name
  // An explicit recording for this event wins over phase music and game defaults.
  const local = (sceneEffects ?? cardAudioCues?.effects)?.[
    normalizedName as SoundEffectId
  ]

  if (local?.mode === "mute") {
    return { volume: 0, loop: false }
  }

  if (local?.mode === "custom" && local.url && isSafeMediaUrl(local.url)) {
    return { url: local.url, volume: local.volume, loop: false }
  }

  const phaseCue = name.startsWith("phase-")
    ? normalizedName
    : SOUND_EFFECT_CUE_IDS[normalizedName as SoundEffectId]
  const cueId = (Object.keys(CUE_THEME_EVENTS) as CueId[]).find(
    (key) => key === phaseCue,
  )
  const card =
    cueId === "showQuestion" ||
    cueId === "answersMusic" ||
    cueId === "revealResults"
      ? cardAudioCues?.[cueId]
      : undefined

  if (card?.mode === "mute") {
    return { volume: 0, loop: false }
  }

  if (card?.mode === "custom" && card.url && isSafeMediaUrl(card.url)) {
    return { url: card.url, volume: card.volume, loop: card.loop ?? false }
  }

  const manualEffect = audio?.effects?.[normalizedName as SoundEffectId]

  if (manualEffect && manualEffect.mode !== "inherit") {
    return resolvePlatformSoundEffect(name, audio)
  }

  const cue = cueId ? audio?.cues[cueId] : undefined

  if (cue?.enabled === false || cue?.volume === 0) {
    return { volume: 0, loop: false }
  }

  if (cue?.source === "media" && cue.url && isSafeMediaUrl(cue.url)) {
    // Match applyThemeAudioDefaults: a saved countdown recording keeps its
    // URL, while the explicit opening mix controls its gain and mute.
    const opening =
      name === "timer-start" ? theme?.audioSelections.opening : undefined

    if (opening?.muted || opening?.volume === 0) {
      return { volume: 0, loop: false }
    }

    return {
      url: cue.url,
      volume: opening?.volume ?? cue.volume,
      loop: cue.loop,
    }
  }

  const selection =
    themed && theme ? theme.audioSelections[themed.event] : undefined

  // Existing authored theme choices remain explicit. Its visual defaults do
  // not replace a sound pack or restrict a manually chosen library recording.
  if (selection && Object.keys(selection).length > 0 && themed) {
    return {
      url: themed.url,
      volume: themed.volume,
      loop: theme?.audio[themed.event].loop ?? false,
    }
  }

  const packed = resolvePlatformSoundEffect(name, audio)

  if (packed) {
    const factoryVolume = cueId === "answersMusic" ? 0.38 : 0.8

    return {
      ...packed,
      volume: cue && cue.volume !== factoryVolume ? cue.volume : packed.volume,
    }
  }

  if (name.startsWith("phase-") && cueId) {
    const inherited = resolvePlatformAudioDefaults(audio).cues[cueId]

    return {
      url: inherited.enabled ? inherited.url : undefined,
      volume: inherited.volume,
      loop: inherited.loop,
    }
  }

  // Narrative/timed choreography is scoped to the authored show, never
  // promoted into a generic pack just because its event has a URL.
  if (themed) {
    return { url: themed.url, volume: themed.volume, loop: false }
  }

  return fallbackUrl && isSafeMediaUrl(fallbackUrl)
    ? { url: fallbackUrl, volume: fallbackVolume ?? 0.8, loop: false }
    : undefined
}
