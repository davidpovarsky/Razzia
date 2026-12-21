import { CUE_IDS, SOUNDTRACK_SLOT_IDS, type CueId } from "./constants"
import { PLATFORM_AUDIO_ASSETS } from "./platform-audio-assets"
import { PLATFORM_CUE_URLS } from "./platform-audio-base"
import { createInheritedClassicAudio, resolveSoundPack } from "./sound-packs"
import type { AudioExtras, AudioCueSetting } from "./quiz-extras"

export {
  PLATFORM_AUDIO_URLS,
  PLATFORM_CUE_URLS,
  PLATFORM_SOUNDTRACK_DEFAULTS,
} from "./platform-audio-base"

/** These historical built-in URLs expressed inheritance, until explicitly selected. */
const LEGACY_PLATFORM_CUE_URLS: Record<CueId, string> = {
  start: "/sounds/boump.mp3",
  showQuestion: "/sounds/show.mp3",
  answersMusic: "/sounds/answersMusic.mp3",
  answerPressed: "/sounds/answersSound.mp3",
  revealResults: "/sounds/results.mp3",
  leaderboard: "/sounds/snearRoll.mp3",
  podium1: "/sounds/first.mp3",
  podium2: "/sounds/second.mp3",
  podium3: "/sounds/three.mp3",
}

export function isInheritedPlatformCueUrl(cueId: CueId, url?: string): boolean {
  return (
    url !== undefined &&
    (url === LEGACY_PLATFORM_CUE_URLS[cueId] ||
      url === PLATFORM_CUE_URLS[cueId])
  )
}

export function isPlatformSoundtrackUrl(url: string): boolean {
  return (
    PLATFORM_AUDIO_ASSETS.some((asset) => asset.url === url) ||
    url === "/tadazz-show/music/cutie-patootie.mp3"
  )
}

/** Persist inheritance, so later selected packs reach an uncustomized game. */
export function createPlatformAudioExtras(): AudioExtras {
  return createInheritedClassicAudio()
}

/** Recognize only the former untouched factory shape, never a partial custom mix. */
function isLegacyPlaceholderAudio(audio: AudioExtras | undefined): boolean {
  const savedCues: Partial<Record<CueId, AudioCueSetting>> | undefined =
    audio?.cues

  return Boolean(
    audio &&
    !audio.packId &&
    !audio.pack &&
    !Object.keys(audio.effects ?? {}).length &&
    !Object.keys(audio.soundtrack ?? {}).length &&
    CUE_IDS.every((cueId) => {
      const cue = savedCues?.[cueId]

      return (
        cue?.source === "default" &&
        !cue.url &&
        cue.volume === 0.8 &&
        // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- Persisted factory data must contain literal true; truthy custom values must not trigger migration.
        cue.enabled === true &&
        cue.loop === (cueId === "answersMusic")
      )
    }),
  )
}

/** Upgrade only the old untouched factory record; keep every authored mix intact. */
export function normalizePlatformAudioSettings(
  audio?: AudioExtras,
): AudioExtras {
  return !audio || isLegacyPlaceholderAudio(audio)
    ? createPlatformAudioExtras()
    : audio
}

/** Runtime/editor inheritance. Explicit media, disabled cues and muted beds survive. */
export function resolvePlatformAudioDefaults(audio?: AudioExtras): AudioExtras {
  const defaults = createPlatformAudioExtras()
  const saved = normalizePlatformAudioSettings(audio)
  const pack = resolveSoundPack(saved)
  const savedCues: Partial<Record<CueId, AudioCueSetting>> = saved.cues
  const cues = Object.fromEntries(
    CUE_IDS.map((cueId) => {
      const setting = savedCues[cueId] ?? defaults.cues[cueId]
      const inherited = pack.cues[cueId]
      const factory = defaults.cues[cueId]

      return [
        cueId,
        setting.source === "media"
          ? { ...setting }
          : {
              ...inherited,
              volume:
                setting.volume !== factory.volume
                  ? setting.volume
                  : inherited.volume,
              loop:
                setting.loop !== factory.loop ? setting.loop : inherited.loop,
              enabled: setting.enabled && inherited.enabled,
            },
      ]
    }),
  ) as AudioExtras["cues"]
  const soundtrack = Object.fromEntries(
    Object.entries(saved.soundtrack ?? {}).filter(
      ([, setting]) => setting.mode !== "inherit",
    ),
  ) as NonNullable<AudioExtras["soundtrack"]>

  for (const slot of SOUNDTRACK_SLOT_IDS) {
    const configured = saved.soundtrack?.[slot]
    const inherited = pack.soundtrack[slot]

    if ((!configured || configured.mode === "inherit") && inherited) {
      const resolved = { ...inherited }
      const factory = defaults.soundtrack?.[slot]

      // Factory inherit values are placeholders, not authored pack overrides.
      // Preserve gain/timing edits that differ from those existing placeholders.
      for (const key of [
        "volume",
        "loop",
        "fadeMs",
        "startOffsetSeconds",
        "maxDurationMs",
      ] as const) {
        if (
          configured?.[key] !== undefined &&
          configured[key] !== factory?.[key]
        ) {
          Object.assign(resolved, { [key]: configured[key] })
        }
      }

      soundtrack[slot] = resolved
    }
  }

  return { ...saved, cues, soundtrack }
}
