import type { AudioExtras } from "../../../core/quiz-extras"
import type { SoundtrackSlotId } from "../../../core/constants"
import {
  resolveEffectiveAudioCue,
  type CardAudioOverrides,
} from "../../../core/card-appearance"
import { PLATFORM_CUE_URLS } from "../../../core/platform-audio-defaults"
import type { SceneAudio } from "../../../core/studio-timeline-schema"

export interface CatalogueAudioTrack {
  url: string
  volume: number
  loop: boolean
  startOffsetSeconds: number
  maxDurationMs?: number
  fadeMs?: number
}

/** Resolve the same screen > card > configured stage > pack precedence as live. */
export function resolveCatalogueAudioTrack({
  slot,
  audio,
  cardAudioCues,
  sceneAudio,
}: {
  slot: SoundtrackSlotId
  audio: AudioExtras
  cardAudioCues?: CardAudioOverrides
  sceneAudio?: SceneAudio
}): CatalogueAudioTrack | null {
  if (slot !== "voting" && sceneAudio?.mode === "mute") {
    return null
  }

  if (slot !== "voting" && sceneAudio?.mode === "custom" && sceneAudio.url) {
    return {
      url: sceneAudio.url,
      volume: sceneAudio.volume,
      loop: sceneAudio.loop,
      startOffsetSeconds: sceneAudio.startOffsetSeconds ?? 0,
      ...(sceneAudio.fadeMs !== undefined ? { fadeMs: sceneAudio.fadeMs } : {}),
    }
  }

  const cueIds: Partial<
    Record<SoundtrackSlotId, "answersMusic" | "showQuestion" | "revealResults">
  > = {
    voting: "answersMusic",
    question: "showQuestion",
    results: "revealResults",
  }
  const cueId = cueIds[slot]
  const cardChoice = cueId ? cardAudioCues?.[cueId] : undefined
  const cardOwnsAudio =
    cardChoice !== undefined && cardChoice.mode !== "inherit"

  if (cardChoice?.mode === "mute") {
    return null
  }

  if (cardChoice?.mode === "custom" && cardChoice.url) {
    return {
      url: cardChoice.url,
      volume: cardChoice.volume,
      loop: cardChoice.loop ?? false,
      startOffsetSeconds: 0,
    }
  }

  const stage = audio.soundtrack?.[slot]

  if (!cardOwnsAudio && stage?.mode === "mute") {
    return null
  }

  if (!cardOwnsAudio && stage?.mode === "media" && stage.url) {
    return { ...stage, url: stage.url }
  }

  if (slot !== "voting") {
    return null
  }

  const cue = resolveEffectiveAudioCue({
    cueId: "answersMusic",
    globalAudio: audio,
    cardAudioCues,
    defaultUrl: PLATFORM_CUE_URLS.answersMusic,
    defaultVolume: 0.38,
    defaultLoop: true,
  })

  return cue.shouldPlay && cue.url
    ? {
        url: cue.url,
        volume: cue.volume,
        loop: cue.loop,
        startOffsetSeconds: 0,
      }
    : null
}
