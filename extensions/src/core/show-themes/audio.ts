import { findBuiltinMediaCatalogItem } from "../media-library-catalog"
import type { ResolvedShowTheme } from "./resolve"
import { platformThemeAudio } from "./platform-audio"
import { isSafeThemeAssetUrl, type ShowThemeAudioEvent } from "./selection"
import type { CueId, SoundtrackSlotId } from "../constants"
import type { AudioExtras } from "../quiz-extras"
import { ownedMediaPath } from "../owned-media-reference"
import { isSafeMediaUrl } from "../media"
import {
  isPlatformSoundtrackUrl,
  isInheritedPlatformCueUrl,
  PLATFORM_CUE_URLS,
  PLATFORM_SOUNDTRACK_DEFAULTS,
  resolvePlatformAudioDefaults,
} from "../platform-audio-defaults"

export const CUE_THEME_EVENTS: Record<CueId, ShowThemeAudioEvent> = {
  start: "opening",
  showQuestion: "showQuestion",
  answersMusic: "answersMusic",
  answerPressed: "answerSubmitted",
  revealResults: "revealResults",
  leaderboard: "leaderboard",
  podium1: "podium1",
  podium2: "podium2",
  podium3: "podium3",
}

export const SOUNDTRACK_THEME_EVENTS: Record<
  SoundtrackSlotId,
  ShowThemeAudioEvent
> = {
  openingIntro: "opening",
  lobby: "lobby",
  roundStart: "zzTransition",
  question: "showQuestion",
  voting: "answersMusic",
  results: "revealResults",
  leaderboard: "leaderboard",
  recap: "revealResults",
  finale: "closing",
}

const EFFECT_EVENTS: Readonly<Partial<Record<string, ShowThemeAudioEvent>>> = {
  "answer-selected": "answerSelected",
  "answer-submitted": "answerSubmitted",
  "timer-ended": "timerExpired",
  "vote-locked": "voteLocked",
  "countdown-ended": "voteLocked",
  "survey-reveal": "revealResults",
  "top-pick-reveal": "revealResults",
  "timer-start": "opening",
  "timer-tick": "timerWarning",
  "timer-urgent": "timerWarning",
  "timer-final": "timerWarning",
  "story-begin": "zzTransition",
  "wipe-covered": "zzTransition",
  "company-ident": "zzTransition",
  "tadazz-welcome": "zzTransition",
  "opening-portal": "zzTransition",
  "opening-logo": "zzTransition",
  "directory-loaded": "lobby",
  "phone-ready": "lobby",
  "readiness-grid": "lobby",
  "round-launch": "zzTransition",
  "story-progress-update": "lobby",
  "story-assembled": "revealResults",
  "story-live-hold": "zzTransition",
  "finale-impact": "closing",
  "curtains-closed": "zzTransition",
}

export function themeAllowsAudioUrl(
  theme: ResolvedShowTheme,
  event: ShowThemeAudioEvent,
  url: string,
): boolean {
  const spec = theme.definition.audioEvents[event]

  // Authored owner media may carry a client-side fragment. This does not widen
  // package asset URLs or an event that forbids custom recordings.
  if (spec.customMedia && ownedMediaPath(url) !== null) {
    return true
  }

  if (!isSafeThemeAssetUrl(url)) {
    return false
  }

  // A platform recording inherits only its event's role. Registering a timer
  // effect must not silently admit that effect as a looping music selection.
  if (
    platformThemeAudio(event).url === url ||
    Object.entries(EFFECT_EVENTS).some(
      ([name, effectEvent]) =>
        effectEvent === event && platformThemeAudio(event, name).url === url,
    ) ||
    Object.entries(SOUNDTRACK_THEME_EVENTS).some(
      ([slot, soundtrackEvent]) =>
        soundtrackEvent === event &&
        PLATFORM_SOUNDTRACK_DEFAULTS[slot as SoundtrackSlotId]?.url === url,
    )
  ) {
    return true
  }

  if (
    spec.variants.some((variant) =>
      theme.definition.assets.some(
        (asset) => asset.id === variant.assetId && asset.url === url,
      ),
    )
  ) {
    return true
  }

  return (
    spec.customMedia &&
    (url.startsWith("/media/") ||
      url.startsWith("https://") ||
      findBuiltinMediaCatalogItem(url)?.type === "audio" ||
      isPlatformSoundtrackUrl(url))
  )
}

export function defaultThemeAudioUrl(
  theme: ResolvedShowTheme,
  event: ShowThemeAudioEvent,
): string | undefined {
  const spec = theme.definition.audioEvents[event]
  const variant = spec.variants.find(
    (value) => value.id === spec.defaultVariantId,
  )

  const inherited = variant?.inheritPlatform
    ? platformThemeAudio(event)
    : undefined
  const effective = inherited ?? variant

  if (!effective || effective.silent || !effective.roles.includes(theme.role)) {
    return undefined
  }

  const url =
    inherited?.url ??
    theme.definition.assets.find((asset) => asset.id === variant?.assetId)?.url
  const cueId = (Object.keys(CUE_THEME_EVENTS) as CueId[]).find(
    (id) => CUE_THEME_EVENTS[id] === event,
  )

  return cueId &&
    !theme.audioSelections[event]?.variantId &&
    !theme.audioSelections[event]?.mediaUrl &&
    isInheritedPlatformCueUrl(cueId, url)
    ? PLATFORM_CUE_URLS[cueId]
    : url
}

/** Existing saved custom/mute choices survive only where this theme permits them. */
export function applyThemeAudioDefaults(
  theme: ResolvedShowTheme,
  audio?: AudioExtras,
): AudioExtras {
  const hasSoundPack = Boolean(audio?.packId || audio?.pack)
  const savedAudio =
    theme.requested.legacyPolicy === "theme-defaults" && !hasSoundPack
      ? undefined
      : audio
  const platformAudio = resolvePlatformAudioDefaults(savedAudio)
  const cues = Object.fromEntries(
    Object.entries(CUE_THEME_EVENTS).map(([cueId, event]) => {
      const effective = theme.audio[event]
      const saved = savedAudio?.cues[cueId as CueId]
      const custom =
        saved?.source === "media" &&
        saved.url &&
        (hasSoundPack
          ? isSafeMediaUrl(saved.url)
          : themeAllowsAudioUrl(theme, event, saved.url))
      const selection = theme.audioSelections[event]
      const explicitRecording = Boolean(
        selection?.mediaUrl ||
        (selection?.variantId && !theme.audio[event].inheritPlatform),
      )

      if (
        custom &&
        (!explicitRecording || hasSoundPack) &&
        effective.roles.includes(theme.role)
      ) {
        return [
          cueId,
          {
            ...saved,
            volume: selection?.volume ?? saved.volume,
            enabled:
              selection?.muted === undefined ? saved.enabled : !selection.muted,
          },
        ]
      }

      // Historical built-in choices inherit the platform palette. Authored
      // theme media or an explicit variant remains a deliberate override.
      const inheritsPlatformCue =
        !explicitRecording &&
        saved?.source !== "media" &&
        (hasSoundPack ||
          effective.inheritPlatform ||
          isInheritedPlatformCueUrl(cueId as CueId, effective.url))
      const inheritedCue = platformAudio.cues[cueId as CueId]
      const { volume: themeVolume } = effective
      const { volume: inheritedVolume } = inheritedCue
      let volume = saved?.volume ?? themeVolume

      if (selection?.volume !== undefined || explicitRecording) {
        volume = themeVolume
      } else if (inheritsPlatformCue) {
        volume = inheritedVolume
      }

      return [
        cueId,
        {
          source: "media",
          url: inheritsPlatformCue ? inheritedCue.url : effective.url,
          volume,
          enabled: inheritsPlatformCue
            ? inheritedCue.enabled &&
              effective.roles.includes(theme.role) &&
              selection?.muted !== true
            : !effective.silent &&
              (selection?.muted !== undefined || explicitRecording
                ? true
                : saved?.enabled !== false),
          loop: inheritsPlatformCue ? inheritedCue.loop : effective.loop,
        },
      ]
    }),
  ) as AudioExtras["cues"]
  const soundtrack = { ...platformAudio.soundtrack }
  for (const [slot, event] of Object.entries(SOUNDTRACK_THEME_EVENTS) as Array<
    [SoundtrackSlotId, ShowThemeAudioEvent]
  >) {
    const configured = soundtrack[slot]
    const selected = theme.audio[event]
    const selection = theme.audioSelections[event]
    const explicitRecording = Boolean(
      selection?.mediaUrl ||
      (selection?.variantId && !theme.audio[event].inheritPlatform),
    )

    const manual = savedAudio?.soundtrack?.[slot]

    if (hasSoundPack && manual && manual.mode !== "inherit") {
      soundtrack[slot] = { ...manual }
    } else if (explicitRecording) {
      soundtrack[slot] = {
        mode: selected.silent ? "mute" : "media",
        url: selected.url,
        volume: selected.volume,
        loop: selected.loop,
        fadeMs: selected.fadeMs,
        startOffsetSeconds: 0,
      }
    } else if (selection?.muted === true) {
      soundtrack[slot] = {
        ...configured,
        mode: "mute",
        volume: selection.volume ?? configured?.volume ?? selected.volume,
        loop: configured?.loop ?? selected.loop,
        fadeMs: configured?.fadeMs ?? selected.fadeMs,
        startOffsetSeconds: configured?.startOffsetSeconds ?? 0,
      }
    } else if (configured && selection?.volume !== undefined) {
      soundtrack[slot] = { ...configured, volume: selection.volume }
    } else if (
      configured?.url &&
      !(hasSoundPack && isSafeMediaUrl(configured.url)) &&
      !themeAllowsAudioUrl(theme, event, configured.url)
    ) {
      soundtrack[slot] = { ...configured, mode: "mute", url: undefined }
    }
  }

  return { ...audio, cues, soundtrack }
}

/** Resolve native choreography milestones through the same theme-owned audio map. */
export function resolveThemeEffect(theme: ResolvedShowTheme, name: string) {
  const phaseCue =
    name.startsWith("phase-") && Object.hasOwn(CUE_THEME_EVENTS, name.slice(6))
      ? CUE_THEME_EVENTS[name.slice(6) as CueId]
      : undefined
  const choreography = Object.hasOwn(theme.definition.choreographyCues, name)
    ? theme.definition.choreographyCues[name]
    : undefined
  const event = phaseCue ?? choreography?.event ?? EFFECT_EVENTS[name]

  if (!event) {
    return undefined
  }

  const resolved = theme.audio[event]
  const selection = theme.audioSelections[event]
  const explicitRecording = Boolean(
    selection?.mediaUrl || (selection?.variantId && !resolved.inheritPlatform),
  )
  const variant =
    !explicitRecording && choreography
      ? (theme.definition.audioEvents[event].variants.find(
          (value) => value.id === choreography.variantId,
        ) ?? resolved)
      : resolved
  const effectiveVariant =
    variant.inheritPlatform && !explicitRecording
      ? {
          ...variant,
          ...platformThemeAudio(event, name),
        }
      : variant
  let url =
    "url" in effectiveVariant && typeof effectiveVariant.url === "string"
      ? effectiveVariant.url
      : theme.definition.assets.find(
          (asset) => asset.id === effectiveVariant.assetId,
        )?.url

  const cueId = (Object.keys(CUE_THEME_EVENTS) as CueId[]).find(
    (id) => CUE_THEME_EVENTS[id] === event,
  )
  const defaultVariant = theme.definition.audioEvents[event].defaultVariantId

  if (
    !explicitRecording &&
    cueId &&
    (!choreography || choreography.variantId === defaultVariant) &&
    isInheritedPlatformCueUrl(cueId, url)
  ) {
    url = PLATFORM_CUE_URLS[cueId]
  }

  return {
    event,
    url:
      selection?.muted ||
      effectiveVariant.silent ||
      !effectiveVariant.roles.includes(theme.role)
        ? undefined
        : url,
    volume: selection?.volume ?? effectiveVariant.volume,
  }
}
