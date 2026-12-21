import type { CueId, SoundtrackSlotId } from "./constants"
import { PLATFORM_AUDIO_ASSETS } from "./platform-audio-assets"
import type { SoundtrackSetting } from "./quiz-extras"

/** One public copy per verified recording; no tenant media or narrative voiceover. */
export const PLATFORM_AUDIO_URLS = Object.fromEntries(
  PLATFORM_AUDIO_ASSETS.map((asset) => [asset.key, asset.url]),
) as Record<(typeof PLATFORM_AUDIO_ASSETS)[number]["key"], string>

export const PLATFORM_CUE_URLS: Record<CueId, string> = {
  start: "/sounds/boump.mp3",
  showQuestion: "/sounds/tadazz-silky-transition-20261108.mp3",
  answersMusic: PLATFORM_AUDIO_URLS.voting,
  answerPressed: "/sounds/tadazz-confirm-20261108.mp3",
  revealResults: "/sounds/tadazz-reveal-bright-20261108.mp3",
  leaderboard: "/sounds/snearRoll.mp3",
  podium1: "/sounds/first.mp3",
  podium2: "/sounds/second.mp3",
  podium3: "/sounds/three.mp3",
}

const bed = (url: string, volume: number, fadeMs = 650): SoundtrackSetting => ({
  mode: "media",
  url,
  volume,
  loop: true,
  fadeMs,
  startOffsetSeconds: 0,
})

/** Approved Creating Worlds global mix; voting has one owner, the answersMusic cue. */
export const PLATFORM_SOUNDTRACK_DEFAULTS: Partial<
  Record<SoundtrackSlotId, SoundtrackSetting>
> = {
  openingIntro: {
    ...bed(PLATFORM_AUDIO_URLS.openingIntro, 0.65, 0),
    loop: false,
    maxDurationMs: 12000,
  },
  lobby: bed(PLATFORM_AUDIO_URLS.lobby, 0.2),
  roundStart: bed(PLATFORM_AUDIO_URLS.roundStart, 0.46),
  question: bed(PLATFORM_AUDIO_URLS.question, 0.26),
  results: bed("/tadazz-show/music/cutie-patootie.mp3", 0.3, 400),
  leaderboard: bed(PLATFORM_AUDIO_URLS.leaderboard, 0.35),
  recap: bed(PLATFORM_AUDIO_URLS.recap, 0.3),
  finale: bed(PLATFORM_AUDIO_URLS.finale, 0.5),
}
