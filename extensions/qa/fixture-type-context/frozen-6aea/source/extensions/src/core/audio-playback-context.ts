/** Playback context changes presentation policy without changing the saved game. */
export const AUDIO_PLAYBACK_CONTEXTS = ["gameplay", "gallery-preview"] as const

export type AudioPlaybackContext = (typeof AUDIO_PLAYBACK_CONTEXTS)[number]

/**
 * The gallery keeps its music and effects, but never plays the timer-expiry
 * buzzer. Check semantic events before resolving authored or fallback URLs.
 */
export function isAudioEffectAllowed(
  name: string,
  context: AudioPlaybackContext = "gameplay",
): boolean {
  if (context !== "gallery-preview") {
    return true
  }

  const event = name.startsWith("phase-") ? name.slice(6) : name

  return !["timer-ended", "vote-locked", "timerExpired", "voteLocked"].includes(
    event,
  )
}
