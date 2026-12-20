import {
  beginBackgroundFade,
  canContinueBackgroundBed,
} from "./background-music-fade"
import { useFinaleMix, type FinaleMix } from "./atelier-finale"
import { PlatformButton } from "./platform-controls"
import type { AudioPlaybackContext } from "../core/audio-playback-context"
import type { ResolvedShowTheme } from "../core/show-themes/resolve"
import { resolveGameAudioEffect } from "./game-audio-effects"
import {
  PLATFORM_SFX_BY_CUE,
  platformThemeAudio,
} from "../core/show-themes/platform-audio"
import { PLATFORM_SOUNDTRACK_DEFAULTS } from "../core/platform-audio-base"
import {
  DEFAULT_CUE_URLS,
  SOUNDTRACK_SLOT_IDS,
  resolveEffectiveAudioCue,
  resolvePlatformAudioDefaults,
  type AudioExtras,
  type CardAudioMode,
  type CardAudioOverrides,
  type CueId,
  type SoundtrackSetting,
  type SoundtrackSlotId,
} from "@razzia/extensions/core"
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PropsWithChildren,
  type Dispatch,
  type SetStateAction,
} from "react"
import {
  applyThemeAudioDefaults,
  CUE_THEME_EVENTS,
  defaultThemeAudioUrl,
  resolveThemeEffect,
} from "../core/show-themes/audio"
import { useOptionalShowTheme } from "./show-themes/context"
import { usePlatformClosingState } from "./platform-closing"
import type { AuthoredMediaCompletion } from "./media-completion-command"

export { DEFAULT_CUE_URLS }

export interface ResolvedAudioCue {
  cueId: CueId
  url: string
  volume: number
  enabled: boolean
  loop: boolean
  isDefault: boolean
}

export const resolveAudioCue = (
  cueId: CueId,
  audioExtras?: AudioExtras,
): ResolvedAudioCue => {
  const setting = resolvePlatformAudioDefaults(audioExtras).cues[cueId]
  const original = audioExtras?.cues[cueId]
  const isCustom = original?.source === "media" && Boolean(original.url)
  const effectiveUrl = setting.url ?? DEFAULT_CUE_URLS[cueId]
  const isEnabled = setting.enabled && setting.volume > 0

  return {
    cueId,
    url: effectiveUrl,
    volume: isEnabled ? setting.volume : 0,
    enabled: isEnabled,
    loop: setting.loop,
    isDefault: !isCustom,
  }
}

export const shouldDuckMusic = (
  hasCompetingQuestionMedia: boolean,
  cueId: CueId,
): boolean => cueId === "answersMusic" && hasCompetingQuestionMedia

const TRANSITION = "/sounds/tadazz-silky-transition-20261108.mp3"
const REVEAL = "/sounds/tadazz-reveal-bright-20261108.mp3"
const CONFIRM = "/sounds/tadazz-confirm-20261108.mp3"

export const TADAZZ_PHASE_SFX: Partial<Record<CueId, string>> = {
  start: TRANSITION,
  showQuestion: TRANSITION,
  answerPressed: CONFIRM,
  revealResults: REVEAL,
}

export const TADAZZ_SFX_BY_CUE = PLATFORM_SFX_BY_CUE

/** Suppress competing playback owners, while retaining distinct player actions. */
export function shouldSuppressAudioEffect({
  name,
  url,
  playingUrls,
  lastEffect,
  now,
}: {
  name?: string
  url: string
  playingUrls: readonly string[]
  lastEffect: { url: string; at: number }
  now: number
}): boolean {
  if (name === "answer-selected" || name === "answer-submitted") {
    return false
  }

  const milestone = [
    "timer-ended",
    "vote-locked",
    "survey-reveal",
    "top-pick-reveal",
  ].includes(name ?? "")
  const tick = !milestone && Boolean(name?.startsWith("timer-"))

  return (
    playingUrls.includes(url) ||
    (!tick && !milestone && lastEffect.url === url && now - lastEffect.at < 500)
  )
}

/** Interrupted or superseded effects are not browser autoplay denials. */
export function audioEffectFailureDisposition(
  error: unknown,
  currentAttempt: boolean,
): "ignore" | "blocked" | "error" {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? error.name
      : undefined

  if (!currentAttempt || name === "AbortError") {
    return "ignore"
  }

  return name === "NotAllowedError" ? "blocked" : "error"
}

/** Resume a timed recording at the same media position, including authored offsets. */
export function resolveTimedAudioOffset({
  elapsedMs,
  startOffsetSeconds = 0,
  loop = false,
  durationSeconds = Infinity,
}: {
  elapsedMs: number
  startOffsetSeconds?: number
  loop?: boolean
  durationSeconds?: number
}): number {
  const position = Math.max(0, startOffsetSeconds + elapsedMs / 1000)

  return loop && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? position % durationSeconds
    : position
}

interface AudioPreferences {
  muted: boolean
  setMuted: Dispatch<SetStateAction<boolean>>
  volume: number
  setVolume: Dispatch<SetStateAction<number>>
  paused: boolean
  setPaused: Dispatch<SetStateAction<boolean>>
}
const AudioPreferencesContext = createContext<AudioPreferences | null>(null)

/** A room-local preference owner, retained while the operator changes layouts. */
export function AudioPreferencesScope({ children }: PropsWithChildren) {
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [paused, setPaused] = useState(false)
  const value = useMemo(
    () => ({
      muted,
      setMuted,
      volume,
      setVolume,
      paused,
      setPaused,
    }),
    [muted, volume, paused],
  )

  return (
    <AudioPreferencesContext.Provider value={value}>
      {children}
    </AudioPreferencesContext.Provider>
  )
}

export interface AudioControlState {
  blocked: boolean
  unavailable?: boolean
  muted: boolean
  userPaused: boolean
  volume: number
  track: string
  durationSeconds?: number
  tracks: ReadonlyArray<{
    value: string
    label: string
    disabled?: boolean
  }>
  labels: NonNullable<AudioCuePlayerProps["controlLabels"]>
  unlock: () => void
  toggleMute: () => void
  togglePause: () => void
  setVolume: (value: number) => void
  setTrack: (value: string) => void
}

export interface AudioCuePlayerProps {
  atelierFinale?: FinaleMix
  /** Local presentation policy; never modifies the saved pack or game. */
  audioContext?: AudioPlaybackContext
  /** Optional local event bus for embedded players, isolated from other surfaces. */
  eventTarget?: EventTarget
  /** An embedded solo player may own both manager and participant effects. */
  interactionTheme?: ResolvedShowTheme
  /** Controlled mute for an existing surface toolbar; clock ownership is unchanged. */
  muted?: boolean
  /** Player role: process permitted interaction effects, without a second music engine. */
  eventOnly?: boolean
  // Timed stage soundtrack, played by this same master pause/mute/volume owner.
  // undefined uses normal policy; null deliberately keeps the stage silent.
  showTrack?: {
    key: string
    url: string
    startedAt?: number
    elapsedMs?: number
    durationMs: number
    volume: number
    startOffsetSeconds?: number
    loop?: boolean
  } | null
  /** The show animation owns the question's reveal cue, rather than phase changes. */
  stageOwnsReveal?: boolean
  cueId?: CueId
  audioExtras?: AudioExtras
  cardAudioCues?: CardAudioOverrides | null
  sceneAudio?: {
    effects?: CardAudioOverrides["effects"]
    mode?: CardAudioMode
    cueId?: CueId
    url?: string
    volume?: number
    loop?: boolean
    fadeMs?: number
    startOffsetSeconds?: number
  } | null
  /** Authoritative scope/clock for a song accompanying the active scene. */
  scenePlayback?: {
    completionScope: string
    startedAt: number
    elapsedMs: number
  }
  /** Already-authorized references from this room's saved media library. */
  libraryTracks?: ReadonlyArray<{ value: string; label: string; url: string }>
  soundtrackSlot?: SoundtrackSlotId
  continuityKey?: string
  gameId?: string | null
  activeCardKey?: string | null
  /** Manual music belongs to this screen; automatic continuity is unchanged. */
  screenKey?: string | null
  phase?: string | null
  epoch?: number | string | null
  hasCompetingMedia?: boolean
  paused?: boolean
  autoPlay?: boolean
  /** Opt-in first-gesture gate; existing native callers retain their defaults. */
  initiallyPaused?: boolean
  renderControls?: (state: AudioControlState) => ReactNode
  showControls?: boolean
  controlLabels?: {
    enable: string
    mute: string
    unmute: string
    pause: string
    play: string
    track: string
    followShow: string
    volume?: string
  }
  soundtrackLabels?: Partial<Record<SoundtrackSlotId, string>>
  onPlaybackStarted?: (_identity: string) => void
  onDuration?: (seconds: number, url: string) => void
  onEnded?: (event: AuthoredMediaCompletion & { identity: string }) => void
  onError?: (_error: unknown) => void
}

const BACKGROUND_FADE_MS = 400

interface BackgroundChannel {
  audio: HTMLAudioElement
  track: DesiredTrack
}

type BackgroundRamp = ReturnType<typeof beginBackgroundFade> & {
  outgoing?: BackgroundChannel
}

interface DesiredTrack {
  /** The chosen authored recording owns music without an inferred phase effect. */
  sceneOwned?: true
  /** Clock-bound reference recordings retain their exact cut and offset. */
  timed?: true
  completionScope?: string
  identity: string
  url: string
  volume: number
  loop: boolean
  fadeMs: number
  startOffsetSeconds: number
  maxDurationMs?: number
  fallbackUrl?: string
}

/** Match the approved, quieter recording to the existing voting music level. */
export const calibratedMusicVolume = (url: string, volume: number) =>
  Math.min(
    1,
    Math.max(
      0,
      volume * (url === "/tadazz-show/music/cutie-patootie.mp3" ? 2.5 : 1),
    ),
  )

function resolveSoundtrack(
  slot: SoundtrackSlotId | undefined,
  audioExtras: AudioExtras | undefined,
): SoundtrackSetting | null {
  if (!slot) {
    return null
  }

  const setting = audioExtras?.soundtrack?.[slot]

  if (setting?.mode !== "media" || !setting.url) {
    return null
  }

  return setting
}

/**
 * Presenter-scoped audio owner. It keeps two background elements for bounded
 * crossfades and one SFX element for deterministic stage events. The elements
 * survive phase renders; only their sources and gain change.
 */
export const AudioCuePlayer = ({
  atelierFinale,
  audioContext = "gameplay",
  eventTarget,
  interactionTheme,
  muted: controlledMuted,
  eventOnly = false,
  showTrack,
  stageOwnsReveal = false,
  cueId,
  audioExtras: suppliedAudioExtras,
  cardAudioCues: suppliedCardAudioCues,
  sceneAudio: suppliedSceneAudio,
  scenePlayback,
  libraryTracks = [],
  soundtrackSlot,
  continuityKey,
  gameId,
  activeCardKey,
  screenKey,
  phase,
  epoch,
  hasCompetingMedia = false,
  paused = false,
  autoPlay = true,
  initiallyPaused = false,
  showControls = false,
  renderControls,
  controlLabels = {
    enable: "Enable sound",
    mute: "Mute",
    unmute: "Unmute",
    pause: "Pause audio",
    play: "Play audio",
    track: "Track",
    followShow: "Follow show",
  },
  soundtrackLabels,
  onPlaybackStarted: onPlaybackStartedProp,
  onDuration: onDurationProp,
  onEnded: onEndedProp,
  onError: onErrorProp,
}: AudioCuePlayerProps) => {
  const theme = useOptionalShowTheme()
  const { closed: platformClosed, signatureClosing } =
    usePlatformClosingState()
  const witnessedCurtain = useRef(false)
  const audioExtras = useMemo(
    () =>
      theme
        ? applyThemeAudioDefaults(theme, suppliedAudioExtras)
        : resolvePlatformAudioDefaults(suppliedAudioExtras),
    [theme, suppliedAudioExtras],
  )
  // Card and scene choices are the most specific author intent. They are
  // validated by the shared schema, independently of visual-theme selections.
  const cardAudioCues = suppliedCardAudioCues
  const sceneAudio = suppliedSceneAudio
  const mediaClockRef = useRef({
    scenePlayback,
    paused,
    startOffsetSeconds: sceneAudio?.startOffsetSeconds,
  })
  mediaClockRef.current = {
    scenePlayback,
    paused,
    startOffsetSeconds: sceneAudio?.startOffsetSeconds,
  }
  const effectAttemptsRef = useRef(new WeakMap<HTMLAudioElement, symbol>())
  const pendingEffectRef = useRef<{
    element: HTMLAudioElement
    volume: number
    attempt: symbol
  } | null>(null)
  useLayoutEffect(
    () =>
      // Native stage motion emits entrance cues from layout effects. Stop the
      // abandoned screen during layout cleanup, before those new cues can start.
      // A passive cleanup would instead cancel the new screen's entrance sound.
      () => {
        pendingEffectRef.current = null
        effectAttemptsRef.current = new WeakMap()
        lastEffectRef.current = { url: "", at: 0 }
        for (const element of [
          sfxRef.current,
          revealRef.current,
          timerEndRef.current,
          spotlightRef.current,
          tickRef.current,
        ]) {
          element?.pause()
        }

        if (duckTimerRef.current) {
          clearTimeout(duckTimerRef.current)
          duckTimerRef.current = null
        }

        protectedUntilRef.current = 0
        setDucked(false)
        setTimerEnding(false)
      },
    [
      gameId,
      activeCardKey,
      screenKey,
      epoch,
      scenePlayback?.completionScope,
      audioContext,
    ],
  )
  const callbacksRef = useRef({
    onPlaybackStartedProp,
    onDurationProp,
    onEndedProp,
    onErrorProp,
  })
  callbacksRef.current = {
    onPlaybackStartedProp,
    onDurationProp,
    onEndedProp,
    onErrorProp,
  }
  const onPlaybackStarted = useCallback(
    (identity: string) =>
      callbacksRef.current.onPlaybackStartedProp?.(identity),
    [],
  )
  const onEnded = useCallback(
    (track: DesiredTrack, reason: "ended" | "duration") => {
      callbacksRef.current.onEndedProp?.({
        identity: track.identity,
        source: "soundtrack",
        url: track.url,
        completionScope: track.completionScope,
        reason,
      })
    },
    [],
  )
  const onError = useCallback(
    (error: unknown) => callbacksRef.current.onErrorProp?.(error),
    [],
  )
  const backgroundsRef = useRef<[HTMLAudioElement, HTMLAudioElement] | null>(
    null,
  )
  const sfxRef = useRef<HTMLAudioElement | null>(null)
  const revealRef = useRef<HTMLAudioElement | null>(null)
  const timerEndRef = useRef<HTMLAudioElement | null>(null)
  const spotlightRef = useRef<HTMLAudioElement | null>(null)
  const epicWarmRef = useRef<HTMLAudioElement | null>(null)
  const tickRef = useRef<HTMLAudioElement | null>(null)
  const sfxLevelRef = useRef(0.7)
  const revealLevelRef = useRef(0.9)
  const timerEndLevelRef = useRef(0.8)
  const spotlightLevelRef = useRef(0.7)
  const tickLevelRef = useRef(0.27)
  const protectedUntilRef = useRef(0)
  const lastEffectRef = useRef({
    url: "",
    at: 0,
  })
  const duckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [ducked, setDucked] = useState(false)
  const [timerEnding, setTimerEnding] = useState(false)
  const activeIndexRef = useRef(0)
  const generationRef = useRef(0)
  const rampRef = useRef<BackgroundRamp | null>(null)
  const startingBackgroundRef = useRef<symbol | null>(null)
  const stopFadeRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopDeadlineRef = useRef<number | null>(null)
  const stopRemainingRef = useRef<number | null>(null)
  const currentRef = useRef<DesiredTrack | null>(null)
  const finishedIdentityRef = useRef<string | null>(null)
  const playedSfxRef = useRef(new Set<string>())
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [trackDuration, setTrackDuration] = useState<{
    identity: string
    seconds: number
  } | null>(null)
  const [failedTrackUrls, setFailedTrackUrls] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const sharedPreferences = useContext(AudioPreferencesContext)
  const [localMuted, setLocalMuted] = useState(false)
  const [localVolume, setLocalVolume] = useState(1)
  const [localPaused, setLocalPaused] = useState(initiallyPaused)
  const muted = controlledMuted ?? sharedPreferences?.muted ?? localMuted
  const setMuted = sharedPreferences?.setMuted ?? setLocalMuted
  const masterVolume = sharedPreferences?.volume ?? localVolume
  const setMasterVolume = sharedPreferences?.setVolume ?? setLocalVolume
  const userPaused = sharedPreferences?.paused ?? localPaused
  const setUserPaused = sharedPreferences?.setPaused ?? setLocalPaused
  const playbackControlsRef = useRef({
    autoPlay,
    paused,
    userPaused,
  })
  playbackControlsRef.current = {
    autoPlay,
    paused,
    userPaused,
  }
  const votingAttemptRef = useRef<string | null>(null)
  const synchronizeShowTrack = useCallback(
    (active: HTMLAudioElement, track: DesiredTrack) => {
      if (showTrack === undefined) {
        return true
      }

      if (!showTrack) {
        return false
      }

      const elapsed = (() => {
        if (paused) {
          return showTrack.elapsedMs ?? 0
        }

        if (showTrack.startedAt === undefined) {
          return showTrack.elapsedMs ?? 0
        }

        return Math.max(0, Date.now() - showTrack.startedAt)
      })()

      if (elapsed >= showTrack.durationMs) {
        active.pause()
        finishedIdentityRef.current = track.identity

        return false
      }

      // Compute from the live clock on each user action. Reusing the initial
      // offset here would rewind the soundtrack whenever volume/mute changes.
      const position = resolveTimedAudioOffset({
        elapsedMs: elapsed,
        startOffsetSeconds: showTrack.startOffsetSeconds,
        loop: showTrack.loop,
        durationSeconds: active.duration,
      })

      if (Math.abs(active.currentTime - position) > 0.4) {
        active.currentTime = position
      }

      track.maxDurationMs = showTrack.durationMs - elapsed
      stopRemainingRef.current = track.maxDurationMs

      return true
    },
    [showTrack, paused],
  )
  // Manual track previews apply only to the current show phase. On the next
  // scene transition, automatically resume the soundtrack chosen by the show.
  const [manualTrack, setManualTrack] = useState<{
    value: string
    stageKey: string
  } | null>(null)
  const stageKey = `${gameId ?? ""}:${screenKey ?? activeCardKey ?? ""}:${epoch ?? ""}:${phase ?? ""}:${soundtrackSlot ?? ""}:${continuityKey ?? ""}:${scenePlayback?.completionScope ?? ""}`
  const liveChoice =
    manualTrack?.stageKey === stageKey ? manualTrack.value : null
  const liveSlotOverride = SOUNDTRACK_SLOT_IDS.includes(
    liveChoice as SoundtrackSlotId,
  )
    ? (liveChoice as SoundtrackSlotId)
    : null
  const liveLibraryOverride = libraryTracks.find(
    (track) => track.value === liveChoice,
  )
  useEffect(() => {
    // Expired choices must not reappear when history returns to an earlier screen.
    setManualTrack((choice) => (choice?.stageKey === stageKey ? choice : null))
  }, [stageKey])
  const selectedSoundtrackSlot = liveSlotOverride ?? soundtrackSlot
  useEffect(() => {
    if (selectedSoundtrackSlot !== "voting") {
      return
    }

    const attempt = `${gameId ?? "g"}:${activeCardKey ?? "q"}:${epoch ?? 0}`

    if (votingAttemptRef.current === attempt) {
      return
    }

    votingAttemptRef.current = attempt
    // A skip/restart must never carry an old milestone into a new question.
    revealRef.current?.pause()
    spotlightRef.current?.pause()
    timerEndRef.current?.pause()
    setTimerEnding(false)
    protectedUntilRef.current = 0

    if (duckTimerRef.current) {
      clearTimeout(duckTimerRef.current)
    }

    setDucked(false)
  }, [selectedSoundtrackSlot, gameId, activeCardKey, epoch])
  const configuredSoundtrackSlots =
    showTrack === undefined
      ? SOUNDTRACK_SLOT_IDS.filter((slot) =>
          Boolean(resolveSoundtrack(slot, audioExtras)),
        )
      : []
  const trackChoices =
    showTrack === undefined
      ? [
          ...configuredSoundtrackSlots.map((slot) => ({
            value: slot,
            label: soundtrackLabels?.[slot] ?? slot,
            disabled: failedTrackUrls.has(
              resolveSoundtrack(slot, audioExtras)?.url ?? "",
            ),
          })),
          ...libraryTracks.map((track) => ({
            ...track,
            disabled: failedTrackUrls.has(track.url),
          })),
        ]
      : []
  const effectiveCueId: CueId | undefined =
    selectedSoundtrackSlot === "voting"
      ? "answersMusic"
      : (cueId ??
        sceneAudio?.cueId ??
        (sceneAudio?.url && sceneAudio.mode !== "inherit"
          ? "start"
          : undefined))
  const resolvedCue = effectiveCueId
    ? resolveEffectiveAudioCue({
        cueId: effectiveCueId,
        cardAudioCues,
        sceneAudio:
          selectedSoundtrackSlot === "voting" ? undefined : sceneAudio,
        globalAudio: audioExtras,
        defaultUrl: DEFAULT_CUE_URLS[effectiveCueId],
        defaultVolume: effectiveCueId === "answersMusic" ? 0.35 : 0.7,
        defaultLoop: effectiveCueId === "answersMusic",
        hasCompetingMediaAudio: false,
      })
    : null
  const soundtrack = resolveSoundtrack(selectedSoundtrackSlot, audioExtras)
  const desired = useMemo<DesiredTrack | null>(() => {
    if (eventOnly) {
      return null
    }

    // The original Creating Worlds recording belongs to the signature curtain.
    // The game keeps its selected music through its own finale or blessing.
    const signatureBed = PLATFORM_SOUNDTRACK_DEFAULTS.finale
    if (
      signatureClosing &&
      signatureBed?.url &&
      (selectedSoundtrackSlot !== "finale" ||
        soundtrack?.url !== signatureBed.url ||
        soundtrack.volume !== signatureBed.volume ||
        soundtrack.loop !== signatureBed.loop ||
        soundtrack.startOffsetSeconds !== signatureBed.startOffsetSeconds ||
        sceneAudio?.mode === "custom" ||
        showTrack !== undefined)
    ) {
      return {
        identity: `${gameId ?? "g"}:platform-signature:closing`,
        url: signatureBed.url,
        volume: signatureBed.volume,
        loop: signatureBed.loop,
        fadeMs: signatureBed.fadeMs,
        startOffsetSeconds: signatureBed.startOffsetSeconds,
      }
    }

    if (platformClosed && selectedSoundtrackSlot !== "finale") {
      return null
    }

    if (liveLibraryOverride && showTrack === undefined) {
      return {
        identity: `${gameId ?? "g"}:manual-library:${stageKey}:${liveLibraryOverride.value}:${liveLibraryOverride.url}`,
        url: liveLibraryOverride.url,
        volume: 0.8,
        loop: false,
        fadeMs: 400,
        startOffsetSeconds: 0,
      }
    }

    // A deliberate music choice uses the selected configured recording, even
    // when the automatic scene policy reserves that cue for reveal choreography.
    // It expires with this exact screen; it never advances the game itself.
    if (liveSlotOverride && soundtrack?.url && showTrack === undefined) {
      return {
        identity: `${gameId ?? "g"}:manual:${stageKey}:${liveSlotOverride}:${soundtrack.url}`,
        url: soundtrack.url,
        volume: soundtrack.volume,
        loop: soundtrack.loop,
        fadeMs: soundtrack.fadeMs,
        startOffsetSeconds: soundtrack.startOffsetSeconds,
        maxDurationMs:
          soundtrack.maxDurationMs ??
          (liveSlotOverride === "openingIntro" ? 12000 : undefined),
      }
    }

    if (showTrack !== undefined) {
      if (!showTrack) {
        return null
      }

      const elapsed = (() => {
        if (paused) {
          return showTrack.elapsedMs ?? 0
        }

        if (showTrack.startedAt === undefined) {
          return showTrack.elapsedMs ?? 0
        }

        return Math.max(0, Date.now() - showTrack.startedAt)
      })()

      if (elapsed >= showTrack.durationMs) {
        return null
      }

      return {
        identity: `${gameId ?? "g"}:reference-story:${showTrack.key}:${showTrack.url}`,
        url: showTrack.url,
        volume: showTrack.volume,
        loop: showTrack.loop ?? false,
        fadeMs: 0,
        timed: true,
        startOffsetSeconds: resolveTimedAudioOffset({
          elapsedMs: elapsed,
          startOffsetSeconds: showTrack.startOffsetSeconds,
        }),
        maxDurationMs: showTrack.durationMs - elapsed,
      }
    }
    // An authored scene can follow a question while its base status still says
    // answersMusic. Scene ownership must win over that previous question's cue.

    if (
      !liveSlotOverride &&
      selectedSoundtrackSlot !== "voting" &&
      sceneAudio?.mode === "mute"
    ) {
      return null
    }

    if (
      !liveSlotOverride &&
      selectedSoundtrackSlot !== "voting" &&
      sceneAudio?.url &&
      sceneAudio.mode !== "inherit"
    ) {
      let elapsedMs = 0

      if (scenePlayback) {
        elapsedMs = paused
          ? scenePlayback.elapsedMs
          : Math.max(0, Date.now() - scenePlayback.startedAt)
      }

      return {
        sceneOwned: true,
        completionScope: scenePlayback?.completionScope,
        identity: `${gameId ?? "g"}:scene-music:${scenePlayback?.completionScope ?? stageKey}:${sceneAudio.url}:${sceneAudio.startOffsetSeconds ?? 0}:${sceneAudio.loop ?? true}`,
        url: sceneAudio.url,
        volume: sceneAudio.volume ?? 0.8,
        loop: sceneAudio.loop ?? true,
        fadeMs: sceneAudio.fadeMs ?? 400,
        startOffsetSeconds: resolveTimedAudioOffset({
          elapsedMs,
          startOffsetSeconds: sceneAudio.startOffsetSeconds,
          loop: sceneAudio.loop,
        }),
      }
    }

    const phaseOverride =
      effectiveCueId === "showQuestion" || effectiveCueId === "revealResults"
        ? cardAudioCues?.[effectiveCueId]
        : undefined

    if (!liveSlotOverride && phaseOverride?.mode === "mute") {
      return null
    }

    if (
      !liveSlotOverride &&
      phaseOverride?.mode === "custom" &&
      phaseOverride.url
    ) {
      return {
        sceneOwned: true,
        identity: [
          gameId ?? "g",
          activeCardKey ?? "question",
          epoch ?? 0,
          effectiveCueId,
          phaseOverride.url,
        ].join(":"),
        url: phaseOverride.url,
        volume: phaseOverride.volume,
        loop: phaseOverride.loop ?? false,
        fadeMs: 400,
        startOffsetSeconds: 0,
      }
    }

    // Native reveal choreography owns one-shot theme effects. A looping
    // alternative is a background bed; it must not also play as an SFX.

    if (
      theme &&
      stageOwnsReveal &&
      suppliedAudioExtras?.soundtrack?.[selectedSoundtrackSlot ?? "lobby"]
        ?.mode !== "media" &&
      (selectedSoundtrackSlot === "results" ||
        selectedSoundtrackSlot === "recap") &&
      (theme.audioSelections.revealResults?.mediaUrl ||
        (theme.audioSelections.revealResults?.variantId &&
          !theme.audio.revealResults.inheritPlatform)) &&
      !theme.audio.revealResults.loop
    ) {
      return null
    }

    // A question choice is most specific; otherwise an explicitly configured
    // voting stage replaces the global cue. Both feed this one music owner.
    if (selectedSoundtrackSlot === "voting") {
      const cardMode = cardAudioCues?.answersMusic?.mode
      const cardOwnsVoting = cardMode !== undefined && cardMode !== "inherit"
      const configuredVoting = audioExtras.soundtrack?.voting

      if (cardOwnsVoting && !resolvedCue?.shouldPlay) {
        return null
      }

      if (!cardOwnsVoting && configuredVoting?.mode === "mute") {
        return null
      }

      if (
        !cardOwnsVoting &&
        configuredVoting?.mode === "media" &&
        soundtrack?.url
      ) {
        return {
          identity: `${gameId ?? "g"}:voting-stage:${activeCardKey ?? "question"}:${epoch ?? 0}:${soundtrack.url}`,
          url: soundtrack.url,
          volume: soundtrack.volume,
          loop: soundtrack.loop,
          fadeMs: soundtrack.fadeMs,
          startOffsetSeconds: soundtrack.startOffsetSeconds,
          maxDurationMs: soundtrack.maxDurationMs,
        }
      }
    }

    // Without an explicit voting stage, answersMusic owns the recording.
    if (
      effectiveCueId === "answersMusic" &&
      (!selectedSoundtrackSlot || selectedSoundtrackSlot === "voting") &&
      resolvedCue?.shouldPlay &&
      resolvedCue.url
    ) {
      return {
        identity: `${gameId ?? "g"}:voting:${activeCardKey ?? "question"}:${epoch ?? 0}:${resolvedCue.url}`,
        url: resolvedCue.url,
        volume: resolvedCue.volume,
        loop: resolvedCue.loop,
        fadeMs: BACKGROUND_FADE_MS,
        startOffsetSeconds: 0,
        fallbackUrl:
          audioExtras.cues.answersMusic.url !== resolvedCue.url
            ? audioExtras.cues.answersMusic.url
            : undefined,
      }
    }

    if (
      audioExtras.soundtrack?.[selectedSoundtrackSlot ?? "lobby"]?.mode ===
      "mute"
    ) {
      return null
    }

    if (soundtrack?.url) {
      return {
        identity: `${gameId ?? "g"}:soundtrack:${continuityKey ?? selectedSoundtrackSlot}:${soundtrack.url}`,
        url: soundtrack.url,
        volume: soundtrack.volume,
        loop: soundtrack.loop,
        fadeMs: soundtrack.fadeMs,
        startOffsetSeconds: soundtrack.startOffsetSeconds,
        maxDurationMs:
          soundtrack.maxDurationMs ??
          (selectedSoundtrackSlot === "openingIntro" ? 12000 : undefined),
      }
    }

    if (
      !effectiveCueId ||
      (stageOwnsReveal && effectiveCueId === "revealResults") ||
      !resolvedCue?.shouldPlay ||
      !resolvedCue.url
    ) {
      return null
    }

    let fallbackUrl: string | undefined = undefined

    if (theme) {
      fallbackUrl = defaultThemeAudioUrl(
        theme,
        CUE_THEME_EVENTS[effectiveCueId],
      )
    } else if (resolvedCue.url !== DEFAULT_CUE_URLS[effectiveCueId]) {
      fallbackUrl =
        (stageOwnsReveal ? TADAZZ_PHASE_SFX[effectiveCueId] : undefined) ??
        DEFAULT_CUE_URLS[effectiveCueId]
    }

    if (fallbackUrl === resolvedCue.url) {
      fallbackUrl = undefined
    }

    return {
      identity: `${gameId ?? "g"}:${continuityKey ?? activeCardKey ?? phase ?? epoch ?? 0}:${effectiveCueId}:${resolvedCue.url}`,
      url:
        stageOwnsReveal && resolvedCue.url === DEFAULT_CUE_URLS[effectiveCueId]
          ? (TADAZZ_PHASE_SFX[effectiveCueId] ?? resolvedCue.url)
          : resolvedCue.url,
      volume: resolvedCue.volume,
      loop: resolvedCue.loop,
      fadeMs: 250,
      startOffsetSeconds: 0,
      fallbackUrl,
    }
  }, [
    eventOnly,
    platformClosed,
    signatureClosing,
    cardAudioCues,
    theme,
    showTrack,
    paused,
    activeCardKey,
    continuityKey,
    effectiveCueId,
    epoch,
    gameId,
    phase,
    resolvedCue?.loop,
    resolvedCue?.shouldPlay,
    resolvedCue?.url,
    resolvedCue?.volume,
    selectedSoundtrackSlot,
    soundtrack,
    audioExtras,
    suppliedAudioExtras,
    stageOwnsReveal,
    liveSlotOverride,
    liveLibraryOverride,
    sceneAudio,
    scenePlayback,
    stageKey,
  ])
  const finaleGain = useRef(1)
  const backgroundLevelRef = useRef(0)
  backgroundLevelRef.current = muted
    ? 0
    : masterVolume *
      (hasCompetingMedia && !signatureClosing ? 0.22 : 1) *
      (timerEnding ? 0.15 : ducked ? 0.3 : 1)
  const effectiveVolume = useCallback(
    (track: DesiredTrack) =>
      calibratedMusicVolume(track.url, track.volume) *
      backgroundLevelRef.current *
      finaleGain.current,
    [],
  )
  const refreshBackgroundGain = useCallback(() => {
    if (rampRef.current) {
      rampRef.current.refresh()

      return
    }

    const active = backgroundsRef.current?.[activeIndexRef.current]

    if (active && currentRef.current && !startingBackgroundRef.current) {
      active.volume = effectiveVolume(currentRef.current)
    }
  }, [effectiveVolume])
  const fadeBackground = useCallback(
    (
      durationMs: number,
      incoming?: BackgroundChannel,
      outgoing?: BackgroundChannel,
    ) => {
      const outgoingLevel = outgoing ? effectiveVolume(outgoing.track) : 0
      const outgoingGain =
        outgoing && outgoingLevel > 0
          ? Math.min(1, outgoing.audio.volume / outgoingLevel)
          : 1
      rampRef.current?.cancel()
      rampRef.current = null

      if (durationMs <= 0) {
        if (incoming) {
          incoming.audio.volume = effectiveVolume(incoming.track)
        }

        outgoing?.audio.pause()

        return
      }

      const fade = beginBackgroundFade(
        durationMs,
        (progress) => {
          if (incoming) {
            const latest = currentRef.current
            incoming.audio.volume =
              effectiveVolume(
                latest?.identity === incoming.track.identity
                  ? latest
                  : incoming.track,
              ) * progress
          }

          if (outgoing) {
            outgoing.audio.volume =
              effectiveVolume(outgoing.track) * outgoingGain * (1 - progress)
          }
        },
        () => {
          outgoing?.audio.pause()
          rampRef.current = null
        },
      )
      rampRef.current = { ...fade, outgoing }
    },
    [effectiveVolume],
  )
  const cancelBackgroundEnd = useCallback(() => {
    if (stopTimerRef.current !== null) {
      clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
    }

    if (stopFadeRef.current !== null) {
      clearTimeout(stopFadeRef.current)
      stopFadeRef.current = null
    }
  }, [])
  const finishBackground = useCallback(
    (channel: BackgroundChannel, reason: "ended" | "duration") => {
      cancelBackgroundEnd()
      rampRef.current?.outgoing?.audio.pause()
      rampRef.current?.cancel()
      rampRef.current = null

      if (reason === "duration") {
        channel.audio.pause()
      }

      stopRemainingRef.current = null
      stopDeadlineRef.current = null
      finishedIdentityRef.current = channel.track.identity
      onEnded(channel.track, reason)
    },
    [cancelBackgroundEnd, onEnded],
  )
  const scheduleBackgroundEnd = useCallback(
    (
      channel: BackgroundChannel,
      remainingMs: number,
      stillActive: () => boolean,
    ) => {
      stopRemainingRef.current = remainingMs
      stopDeadlineRef.current = Date.now() + remainingMs

      if (!channel.track.timed) {
        const fadeMs = Math.min(BACKGROUND_FADE_MS, remainingMs / 2)
        stopFadeRef.current = setTimeout(() => {
          if (stillActive()) {
            rampRef.current?.outgoing?.audio.pause()
            fadeBackground(fadeMs, undefined, channel)
          }
        }, remainingMs - fadeMs)
      }

      stopTimerRef.current = setTimeout(() => {
        if (stillActive()) {
          finishBackground(channel, "duration")
        }
      }, remainingMs)
    },
    [fadeBackground, finishBackground],
  )
  useLayoutEffect(() => {
    refreshBackgroundGain()
  }, [
    hasCompetingMedia,
    signatureClosing,
    masterVolume,
    muted,
    ducked,
    timerEnding,
    refreshBackgroundGain,
  ])
  useFinaleMix(
    atelierFinale,
    { paused: paused || userPaused, level: muted ? 0 : masterVolume },
    (gain) => {
      finaleGain.current = gain
      refreshBackgroundGain()

      if (gain === 0 && !rampRef.current) {
        backgroundsRef.current?.[activeIndexRef.current].pause()
      }
    },
  )
  useLayoutEffect(() => {
    if (!atelierFinale) {
      finaleGain.current = 1
    }
  }, [atelierFinale])
  useEffect(() => {
    if (typeof Audio === "undefined") {
      return
    }

    const createEffectAudio = (url?: string) => {
      const audio = new Audio()
      // The opt-in widget gate keeps silent phase browsing from decoding media.
      // unlock() still starts this same prepared element inside the user's gesture.
      audio.preload = initiallyPaused ? "none" : "auto"

      if (url) {
        audio.src = url
      }

      return audio
    }
    const a = createEffectAudio()
    const b = createEffectAudio()
    const sfx = createEffectAudio()
    const reveal = createEffectAudio(
      theme ? resolveThemeEffect(theme, "survey-reveal")?.url : REVEAL,
    )
    const timerEnd = createEffectAudio(
      theme
        ? resolveThemeEffect(theme, "timer-ended")?.url
        : TADAZZ_SFX_BY_CUE["timer-ended"],
    )
    timerEnd.onended = () => setTimerEnding(false)
    const spotlight = createEffectAudio(
      theme ? resolveThemeEffect(theme, "top-pick-reveal")?.url : CONFIRM,
    )
    const tick = createEffectAudio()
    backgroundsRef.current = [a, b]
    sfxRef.current = sfx
    revealRef.current = reveal
    timerEndRef.current = timerEnd
    spotlightRef.current = spotlight
    tickRef.current = tick

    return () => {
      effectAttemptsRef.current = new WeakMap()
      generationRef.current += 1

      rampRef.current?.cancel()
      rampRef.current = null
      startingBackgroundRef.current = null
      cancelBackgroundEnd()

      if (duckTimerRef.current) {
        clearTimeout(duckTimerRef.current)
      }

      timerEnd.onended = null
      for (const audio of new Set([
        a,
        b,
        sfx,
        tick,
        reveal,
        timerEnd,
        spotlight,
        ...(backgroundsRef.current ?? []),
        epicWarmRef.current,
      ])) {
        if (!audio) {
          continue
        }

        audio.onended = null
        audio.onerror = null
        audio.onloadedmetadata = null
        audio.pause()
        audio.removeAttribute("src")
        audio.load()
      }
      currentRef.current = null
      backgroundsRef.current = null
      sfxRef.current = null
      revealRef.current = null
      timerEndRef.current = null
      spotlightRef.current = null
      epicWarmRef.current = null
      tickRef.current = null
    }
  }, [cancelBackgroundEnd])
  useEffect(() => {
    const elements = backgroundsRef.current

    if (!elements) {
      return
    }

    const { current } = currentRef
    const old = elements[activeIndexRef.current]
    const retiring = rampRef.current?.outgoing
    const sameIdentity = Boolean(
      current && desired && current.identity === desired.identity,
    )
    const continuingFade =
      (sameIdentity && (rampRef.current || startingBackgroundRef.current)) ||
      (!current && !desired && rampRef.current)

    if (
      continuingFade &&
      autoPlay &&
      !paused &&
      !userPaused &&
      !audioBlocked &&
      !eventOnly
    ) {
      currentRef.current = desired

      if (desired) {
        old.loop = desired.loop
      }

      refreshBackgroundGain()

      return
    }

    const generation = generationRef.current + 1
    generationRef.current = generation
    startingBackgroundRef.current = null
    rampRef.current?.cancel()
    rampRef.current = null
    cancelBackgroundEnd()

    if (stopDeadlineRef.current !== null) {
      stopRemainingRef.current = Math.max(
        0,
        stopDeadlineRef.current - Date.now(),
      )
    }

    stopDeadlineRef.current = null

    const continueBed =
      current &&
      desired &&
      old.getAttribute("src") === desired.url &&
      canContinueBackgroundBed(current, desired)

    if (desired && (sameIdentity || continueBed)) {
      if (!synchronizeShowTrack(old, desired)) {
        return
      }

      elements[activeIndexRef.current === 0 ? 1 : 0].pause()
      if (continueBed && !sameIdentity) {
        finishedIdentityRef.current = null
      }

      const stillCurrent = () =>
        generationRef.current === generation &&
        currentRef.current?.identity === desired.identity &&
        finishedIdentityRef.current !== desired.identity
      old.onended = () => {
        if (!desired.loop && !paused && !userPaused && stillCurrent()) {
          finishBackground({ audio: old, track: desired }, "ended")
        }
      }
      old.loop = desired.loop
      old.volume = effectiveVolume(desired)
      currentRef.current = desired

      if (
        !paused &&
        !userPaused &&
        stopRemainingRef.current !== null &&
        stopRemainingRef.current > 0
      ) {
        scheduleBackgroundEnd(
          { audio: old, track: desired },
          stopRemainingRef.current,
          stillCurrent,
        )
      }

      return
    }

    const oldTrack =
      current ?? (retiring?.audio === old ? retiring.track : null)

    if (!desired) {
      const inactive = elements[activeIndexRef.current === 0 ? 1 : 0]
      inactive.pause()
      old.onended = null
      currentRef.current = null
      stopRemainingRef.current = null

      if (
        oldTrack &&
        !oldTrack.timed &&
        !old.paused &&
        autoPlay &&
        !paused &&
        !userPaused &&
        !eventOnly
      ) {
        fadeBackground(BACKGROUND_FADE_MS, undefined, {
          audio: old,
          track: oldTrack,
        })
      } else {
        old.pause()
        old.currentTime = 0
      }

      return
    }

    // A clock-bound source or a restart of the same recording must never be
    // layered over itself. Outgoing one-shot completions already lose ownership.
    old.onended = null
    if (
      desired.timed ||
      oldTrack?.timed ||
      old.getAttribute("src") === desired.url
    ) {
      old.pause()
    }

    const nextIndex = activeIndexRef.current === 0 ? 1 : 0
    finishedIdentityRef.current = null
    stopRemainingRef.current = null
    stopDeadlineRef.current = null
    const warmed = epicWarmRef.current

    if (warmed && warmed.getAttribute("src") === desired.url && !warmed.error) {
      const displaced = elements[nextIndex]
      displaced.pause()
      displaced.onended = null
      displaced.onerror = null
      elements[nextIndex] = warmed
      epicWarmRef.current = displaced
    }

    const next = elements[nextIndex]
    next.pause()
    delete next.dataset.fallbackAttempted
    // Reuse the result track buffered during voting instead of starting another
    // network request at the exact moment the short reveal scene begins.

    if (next.getAttribute("src") !== desired.url || next.error) {
      next.src = desired.url
    }

    next.currentTime = desired.startOffsetSeconds
    next.onloadedmetadata = () => {
      const latest = currentRef.current

      if (
        !latest ||
        latest.identity !== desired.identity ||
        elements[activeIndexRef.current] !== next ||
        !Number.isFinite(next.duration)
      ) {
        return
      }

      setTrackDuration({ identity: latest.identity, seconds: next.duration })
      callbacksRef.current.onDurationProp?.(next.duration, latest.url)
      const clock = mediaClockRef.current

      if (
        latest.completionScope &&
        clock.scenePlayback?.completionScope === latest.completionScope
      ) {
        const position = resolveTimedAudioOffset({
          elapsedMs: clock.paused
            ? clock.scenePlayback.elapsedMs
            : Math.max(0, Date.now() - clock.scenePlayback.startedAt),
          startOffsetSeconds: clock.startOffsetSeconds,
          loop: latest.loop,
          durationSeconds: next.duration,
        })
        const completed = !latest.loop && position >= next.duration

        if (completed) {
          // Reconnect/Automatic may arrive after a one-shot has already elapsed.
          // Seeking to EOF must not let play() restart it or fabricate an ended command.
          finishedIdentityRef.current = latest.identity
        }

        next.currentTime = Math.min(position, next.duration)

        if (completed) {
          next.pause()
        }
      }
    }
    next.loop = desired.loop
    next.volume = desired.fadeMs > 0 ? 0 : effectiveVolume(desired)
    const stillCurrent = () =>
      generationRef.current === generation &&
      currentRef.current?.identity === desired.identity &&
      finishedIdentityRef.current !== desired.identity
    next.onended = () => {
      if (!desired.loop && !paused && !userPaused && stillCurrent()) {
        finishBackground({ audio: next, track: desired }, "ended")
      }
    }
    next.onerror = () => {
      // Same-track state updates legitimately advance the generation while an
      // asynchronous network error is pending. Retain this handler for that
      // active element/identity, but never let it revive an abandoned scene.
      const stillActive = () =>
        currentRef.current?.identity === desired.identity &&
        elements[activeIndexRef.current] === next

      if (!stillActive()) {
        return
      }

      if (desired.fallbackUrl && next.dataset.fallbackAttempted !== "true") {
        next.dataset.fallbackAttempted = "true"
        next.src = desired.fallbackUrl
        const controls = playbackControlsRef.current

        if (controls.autoPlay && !controls.paused && !controls.userPaused) {
          void next
            .play()
            .then(() => {
              if (!stillActive()) {
                return
              }

              fadeBackground(
                desired.fadeMs,
                { audio: next, track: desired },
                oldTrack && !old.paused
                  ? { audio: old, track: oldTrack }
                  : undefined,
              )
              setAudioBlocked(false)
              onPlaybackStarted(desired.identity)
            })
            .catch((error: unknown) => {
              if (!stillActive()) {
                return
              }

              old.pause()
              setAudioBlocked(true)
              onError(error)
            })
        }
      } else {
        old.pause()
        setFailedTrackUrls((urls) =>
          urls.has(desired.url) ? urls : new Set([...urls, desired.url]),
        )
        onError(new Error(`Failed to load presenter audio: ${desired.url}`))
      }
    }

    // Retain the requested track even when play() is rejected by autoplay.
    // A subsequent user gesture must unlock this exact element and position.
    currentRef.current = desired
    activeIndexRef.current = nextIndex

    if (next.readyState >= 1) {
      next.onloadedmetadata(new Event("loadedmetadata"))
    }

    if (
      !autoPlay ||
      paused ||
      userPaused ||
      audioBlocked ||
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- The synchronous metadata callback above can mark this ref finished.
      finishedIdentityRef.current === desired.identity
    ) {
      old.pause()

      return
    }

    const attempt = Symbol("background-play")
    startingBackgroundRef.current = attempt
    const clearAttempt = () => {
      if (startingBackgroundRef.current === attempt) {
        startingBackgroundRef.current = null
      }
    }
    void next
      .play()
      .then(() => {
        clearAttempt()
        if (finishedIdentityRef.current === desired.identity) {
          next.pause()

          return
        }

        if (generationRef.current !== generation) {
          return
        }

        if (!synchronizeShowTrack(next, desired)) {
          return
        }

        setAudioBlocked(false)
        onPlaybackStarted(desired.identity)
        const channel = { audio: next, track: desired }
        const transitionMs = desired.maxDurationMs
          ? Math.min(desired.fadeMs, desired.maxDurationMs / 2)
          : desired.fadeMs
        fadeBackground(
          transitionMs,
          channel,
          oldTrack && !old.paused ? { audio: old, track: oldTrack } : undefined,
        )

        if (desired.maxDurationMs) {
          scheduleBackgroundEnd(channel, desired.maxDurationMs, stillCurrent)
        }
      })
      .catch((error: unknown) => {
        clearAttempt()
        if (
          generationRef.current !== generation ||
          finishedIdentityRef.current === desired.identity
        ) {
          return
        }

        if (
          next.dataset.fallbackAttempted === "true" &&
          next.getAttribute("src") === desired.fallbackUrl
        ) {
          return
        }

        old.pause()

        if (next.error) {
          setFailedTrackUrls((urls) =>
            urls.has(desired.url) ? urls : new Set([...urls, desired.url]),
          )
        } else {
          setAudioBlocked(true)
        }

        onError(error)
      })
  }, [
    autoPlay,
    audioBlocked,
    cancelBackgroundEnd,
    desired,
    effectiveVolume,
    eventOnly,
    fadeBackground,
    finishBackground,
    onError,
    onPlaybackStarted,
    paused,
    refreshBackgroundGain,
    scheduleBackgroundEnd,
    userPaused,
    synchronizeShowTrack,
  ])
  useEffect(() => {
    if (
      !autoPlay ||
      selectedSoundtrackSlot !== "voting" ||
      showTrack !== undefined
    ) {
      return
    }

    const upcoming = audioExtras.soundtrack?.results
    const elements = backgroundsRef.current

    if (
      !elements ||
      upcoming?.mode !== "media" ||
      !upcoming.url ||
      rampRef.current
    ) {
      return
    }

    const inactive = elements[activeIndexRef.current === 0 ? 1 : 0]

    if (!inactive.paused || inactive.getAttribute("src") === upcoming.url) {
      return
    }

    inactive.onended = null
    inactive.onerror = null
    inactive.volume = 0
    inactive.preload = "auto"
    inactive.src = upcoming.url
    inactive.load()
  }, [autoPlay, selectedSoundtrackSlot, showTrack, audioExtras, desired])
  useEffect(() => {
    if (
      !autoPlay ||
      audioExtras.soundtrack?.results?.url !==
        "/tadazz-show/music/cutie-patootie.mp3"
    ) {
      return
    }

    const url = "/tadazz-show/music/epic-main-menu.mp3"

    if (backgroundsRef.current?.some((a) => a.getAttribute("src") === url)) {
      return
    }

    const warm = epicWarmRef.current ?? new Audio()
    epicWarmRef.current = warm

    if (warm.getAttribute("src") === url && !warm.error) {
      return
    }

    warm.pause()
    warm.onended = null
    warm.onerror = null
    warm.volume = 0
    warm.preload = "auto"
    warm.src = url
    warm.load()
  }, [autoPlay, audioExtras, desired])
  useEffect(() => {
    const elements = backgroundsRef.current
    const { current } = currentRef

    if (!elements || !current) {
      return
    }

    const active = elements[activeIndexRef.current]
    const generation = generationRef.current
    const stillCurrent = () =>
      generationRef.current === generation &&
      currentRef.current?.identity === current.identity &&
      finishedIdentityRef.current !== current.identity &&
      elements[activeIndexRef.current] === active
    refreshBackgroundGain()

    if (paused || userPaused) {
      elements.forEach((element) => {
        element.pause()
      })
    } else if (
      autoPlay &&
      !audioBlocked &&
      !startingBackgroundRef.current &&
      active.paused &&
      finishedIdentityRef.current !== current.identity
    ) {
      if (!synchronizeShowTrack(active, current)) {
        return
      }

      void active
        .play()
        .then(() => {
          if (!stillCurrent()) {
            return
          }

          if (!synchronizeShowTrack(active, current)) {
            return
          }

          onPlaybackStarted(current.identity)

          if (
            current.maxDurationMs &&
            stopTimerRef.current === null &&
            stopRemainingRef.current === null
          ) {
            scheduleBackgroundEnd(
              { audio: active, track: current },
              current.maxDurationMs,
              stillCurrent,
            )
          }
        })
        .catch((error: unknown) => {
          if (!stillCurrent()) {
            return
          }

          if (
            active.dataset.fallbackAttempted === "true" &&
            active.getAttribute("src") === current.fallbackUrl
          ) {
            return
          }

          setAudioBlocked(true)
          onError(error)
        })
    }
  }, [
    autoPlay,
    onError,
    onPlaybackStarted,
    paused,
    refreshBackgroundGain,
    scheduleBackgroundEnd,
    userPaused,
    synchronizeShowTrack,
  ])
  // Layout-time native cues must read this render, before passive listeners refresh.
  const cueContextRef = useRef({
    paused,
    userPaused,
    muted,
    masterVolume,
    eventOnly,
    audioBlocked,
    theme,
    interactionTheme,
    suppliedAudioExtras,
    cardAudioCues,
    sceneAudio,
    phase,
    audioContext,
  })
  cueContextRef.current = {
    paused,
    userPaused,
    muted,
    masterVolume,
    eventOnly,
    audioBlocked,
    theme,
    interactionTheme,
    suppliedAudioExtras,
    cardAudioCues,
    sceneAudio,
    phase,
    audioContext,
  }
  useEffect(() => {
    const handleCue = (event: Event) => {
      const {
        paused: cuePaused,
        userPaused: cueUserPaused,
        muted: cueMuted,
        masterVolume: cueMasterVolume,
        eventOnly: cueEventOnly,
        audioBlocked: cueAudioBlocked,
        theme: cueTheme,
        interactionTheme: cueInteractionTheme,
        suppliedAudioExtras: cueAudioExtras,
        cardAudioCues: cueCardAudioCues,
        sceneAudio: cueSceneAudio,
        phase: cuePhase,
        audioContext: cueAudioContext,
      } = cueContextRef.current

      if (cuePaused || cueUserPaused || cueMuted) {
        return
      }

      const { detail } = event as CustomEvent<
        | {
            name?: string
            identity?: string
            url?: string
            volume?: number
          }
        | undefined
      >

      if (!detail) {
        return
      }

      if (
        cueEventOnly &&
        detail.name !== "answer-selected" &&
        detail.name !== "answer-submitted" &&
        !detail.name?.startsWith("personal-")
      ) {
        return
      }

      if (signatureClosing && detail.name === "curtains-closed") {
        return
      }

      const platformCue = detail.name === "platform-curtains-closed"
      if (platformCue && !signatureClosing) {
        return
      }

      const effect = platformCue
        ? platformThemeAudio("zzTransition", "curtains-closed")
        : resolveGameAudioEffect({
            name: detail.name ?? "",
            audioContext: cueAudioContext,
            audio: cueAudioExtras,
            cardAudioCues: cuePhase === "scene" ? undefined : cueCardAudioCues,
            sceneEffects: cueSceneAudio?.effects,
            theme:
              cueInteractionTheme &&
              (detail.name === "answer-selected" ||
                detail.name === "answer-submitted" ||
                detail.name?.startsWith("personal-"))
                ? cueInteractionTheme
                : cueTheme,
            fallbackUrl: detail.url,
            fallbackVolume: detail.volume,
          })
      const url = effect?.url

      const { identity } = detail

      if (!url || !identity || playedSfxRef.current.has(identity)) {
        return
      }

      const isTimerEnd =
        detail.name === "timer-ended" || detail.name === "vote-locked"
      const isTick = !isTimerEnd && (detail.name?.startsWith("timer-") ?? false)
      const isReveal = detail.name === "survey-reveal"
      const isSpotlight = detail.name === "top-pick-reveal"
      const isMilestone = isReveal || isSpotlight || isTimerEnd
      const now = Date.now()

      if (!isTick && !isMilestone && now < protectedUntilRef.current) {
        return
      }

      playedSfxRef.current.add(identity)
      // A cue and scene choreography may describe the same movement. Deduplicate
      // active playback, not a stale desired URL after its recording has ended.
      const playingUrls = (backgroundsRef.current ?? [])
        .filter((audio) => !audio.paused && !audio.ended)
        .map((audio) => audio.getAttribute("src") ?? "")

      if (
        shouldSuppressAudioEffect({
          name: detail.name,
          url,
          playingUrls,
          lastEffect: lastEffectRef.current,
          now,
        })
      ) {
        return
      }

      if (!isTick) {
        lastEffectRef.current = {
          url,
          at: now,
        }
      }

      if (isReveal || isTimerEnd) {
        if (isTimerEnd) {
          setTimerEnding(true)
        }

        protectedUntilRef.current = Math.max(
          protectedUntilRef.current,
          now + (isTimerEnd ? 2530 : 1100),
        )
        setDucked(true)

        if (duckTimerRef.current) {
          clearTimeout(duckTimerRef.current)
        }

        duckTimerRef.current = setTimeout(
          () => setDucked(false),
          protectedUntilRef.current - now,
        )
        tickRef.current?.pause()
      }

      // Retain recent identities when long shows add hundreds of timer ticks.
      // Clearing the entire cache could replay the current question's reveal.
      if (playedSfxRef.current.size > 512) {
        const oldest = playedSfxRef.current.values().next().value

        if (oldest) {
          playedSfxRef.current.delete(oldest)
        }
      }

      const sfx = (() => {
        if (isTick) {
          return tickRef.current
        }

        if (isTimerEnd) {
          return timerEndRef.current
        }

        if (isReveal) {
          return revealRef.current
        }

        if (isSpotlight) {
          return spotlightRef.current
        }

        return sfxRef.current
      })()

      if (!sfx) {
        return
      }

      const attempt = Symbol(identity)
      effectAttemptsRef.current.set(sfx, attempt)

      if (pendingEffectRef.current?.element === sfx) {
        pendingEffectRef.current = null
      }

      sfx.pause()

      if (sfx.getAttribute("src") !== url || sfx.error) {
        sfx.src = url
      }

      sfx.currentTime = 0
      const level =
        Math.max(0, Math.min(1, effect.volume)) *
        (isReveal && timerEndRef.current && !timerEndRef.current.paused
          ? 0.75
          : 1)

      if (isTick) {
        tickLevelRef.current = level
      } else if (isTimerEnd) {
        timerEndLevelRef.current = level
      } else if (isReveal) {
        revealLevelRef.current = level
      } else if (isSpotlight) {
        spotlightLevelRef.current = level
      } else {
        sfxLevelRef.current = level
      }

      sfx.volume = level * cueMasterVolume

      if (cueAudioBlocked) {
        pendingEffectRef.current = {
          element: sfx,
          volume: level * cueMasterVolume,
          attempt,
        }

        return
      }

      void sfx.play().catch((error: unknown) => {
        const disposition = audioEffectFailureDisposition(
          error,
          effectAttemptsRef.current.get(sfx) === attempt,
        )

        if (disposition === "ignore") {
          return
        }

        if (isTimerEnd) {
          setTimerEnding(false)
        }

        if (disposition === "blocked") {
          pendingEffectRef.current = {
            element: sfx,
            volume: level * cueMasterVolume,
            attempt,
          }
          setAudioBlocked(true)
        }

        onError(error)
      })
    }
    const events = eventTarget ?? window
    events.addEventListener("tadazz:sfx", handleCue)
    const stopTimer = () => {
      tickRef.current?.pause()
    }
    events.addEventListener("tadazz:timer-stop", stopTimer)

    return () => {
      events.removeEventListener("tadazz:sfx", handleCue)
      events.removeEventListener("tadazz:timer-stop", stopTimer)
    }
  }, [
    eventTarget,
    interactionTheme,
    masterVolume,
    muted,
    onError,
    paused,
    userPaused,
    eventOnly,
    signatureClosing,
    audioBlocked,
    theme,
    suppliedAudioExtras,
    cardAudioCues,
    sceneAudio?.effects,
    phase,
    audioContext,
  ])

  useEffect(() => {
    if (!signatureClosing) {
      witnessedCurtain.current = false
      return
    }

    if (!platformClosed) {
      witnessedCurtain.current = true
      return
    }

    // A static poster, late reconnect or preview seek must not replay the cue.
    if (eventOnly || paused || !witnessedCurtain.current) {
      return
    }

    witnessedCurtain.current = false
    const events = eventTarget ?? window
    events.dispatchEvent(
      new CustomEvent("tadazz:sfx", {
        detail: {
          name: "platform-curtains-closed",
          identity: `${gameId ?? "show"}:${epoch ?? 0}:platform-curtains-closed`,
        },
      }),
    )
  }, [
    epoch,
    eventOnly,
    eventTarget,
    gameId,
    paused,
    platformClosed,
    signatureClosing,
  ])

  useEffect(() => {
    if (
      desired?.sceneOwned ||
      !soundtrack ||
      !effectiveCueId ||
      !resolvedCue?.shouldPlay ||
      !resolvedCue.url ||
      effectiveCueId === "answersMusic" ||
      (stageOwnsReveal && effectiveCueId === "revealResults") ||
      selectedSoundtrackSlot === "openingIntro" ||
      selectedSoundtrackSlot === "lobby"
    ) {
      return
    }

    window.dispatchEvent(
      new CustomEvent("tadazz:sfx", {
        detail: {
          name: `phase-${effectiveCueId}`,
          volume: stageOwnsReveal ? 0.55 : resolvedCue.volume,
          url: resolvedCue.url,
          identity: `${gameId ?? "g"}:${epoch ?? 0}:phase:${effectiveCueId}`,
        },
      }),
    )
  }, [
    desired?.sceneOwned,
    effectiveCueId,
    epoch,
    gameId,
    selectedSoundtrackSlot,
    soundtrack,
    stageOwnsReveal,
    resolvedCue?.shouldPlay,
    resolvedCue?.url,
    resolvedCue?.volume,
  ])
  const unlock = useCallback(() => {
    setAudioBlocked(false)
    setUserPaused(false)
    const pending = pendingEffectRef.current

    if (pending && !paused) {
      // Consume only this pending effect; its promise cannot clear a newer cue.
      pendingEffectRef.current = null
      const attempt = Symbol("audio-unlock")
      effectAttemptsRef.current.set(pending.element, attempt)
      pending.element.currentTime = 0
      pending.element.volume = pending.volume
      void pending.element.play().catch((error: unknown) => {
        const disposition = audioEffectFailureDisposition(
          error,
          effectAttemptsRef.current.get(pending.element) === attempt,
        )

        if (disposition === "ignore") {
          return
        }

        if (disposition === "blocked") {
          pendingEffectRef.current = { ...pending, attempt }
          setAudioBlocked(true)
        }

        onError(error)
      })
    }

    const { current } = currentRef
    const elements = backgroundsRef.current

    if (
      !current ||
      !elements ||
      paused ||
      finishedIdentityRef.current === current.identity
    ) {
      return
    }

    const active = elements[activeIndexRef.current]

    if (!synchronizeShowTrack(active, current)) {
      return
    }

    const stillCurrent = () =>
      currentRef.current?.identity === current.identity &&
      finishedIdentityRef.current !== current.identity &&
      elements[activeIndexRef.current] === active

    void active
      .play()
      .then(() => {
        if (!stillCurrent()) {
          return
        }

        if (!synchronizeShowTrack(active, current)) {
          return
        }

        active.volume = effectiveVolume(current)
        onPlaybackStarted(current.identity)

        if (
          current.maxDurationMs &&
          stopTimerRef.current === null &&
          finishedIdentityRef.current !== current.identity
        ) {
          const remaining = stopRemainingRef.current ?? current.maxDurationMs
          scheduleBackgroundEnd(
            { audio: active, track: current },
            remaining,
            stillCurrent,
          )
        }
      })
      .catch((error: unknown) => {
        if (!stillCurrent()) {
          return
        }

        setAudioBlocked(true)
        onError(error)
      })
  }, [
    effectiveVolume,
    onError,
    onPlaybackStarted,
    paused,
    scheduleBackgroundEnd,
    synchronizeShowTrack,
  ])
  useEffect(() => {
    if (paused || userPaused || muted) {
      sfxRef.current?.pause()
      revealRef.current?.pause()
      timerEndRef.current?.pause()
      setTimerEnding(false)
      spotlightRef.current?.pause()
      tickRef.current?.pause()
    }

    if (sfxRef.current) {
      sfxRef.current.volume = muted ? 0 : sfxLevelRef.current * masterVolume
    }

    if (revealRef.current) {
      revealRef.current.volume = muted
        ? 0
        : revealLevelRef.current * masterVolume
    }

    if (timerEndRef.current) {
      timerEndRef.current.volume = muted
        ? 0
        : timerEndLevelRef.current * masterVolume
    }

    if (spotlightRef.current) {
      spotlightRef.current.volume = muted
        ? 0
        : spotlightLevelRef.current * masterVolume
    }

    if (tickRef.current) {
      tickRef.current.volume = muted ? 0 : tickLevelRef.current * masterVolume
    }
  }, [masterVolume, muted, paused, userPaused])
  useEffect(() => {
    const events = eventTarget ?? window
    events.addEventListener("tadazz:audio-unlock", unlock)

    return () => events.removeEventListener("tadazz:audio-unlock", unlock)
  }, [eventTarget, unlock])

  const selectTrack = (value: string) => {
    const choice = trackChoices.find((track) => track.value === value)

    if (value && (!choice || choice.disabled)) {
      return
    }

    // Choosing music is an explicit playback gesture. Retain mute/volume, while
    // allowing this selected recording to play instead of preserving an old pause.
    setAudioBlocked(false)
    setUserPaused(false)
    setManualTrack(value ? { value, stageKey } : null)
  }

  return (
    <>
      <span
        className="sr-only"
        data-testid="audio-cue-player-state"
        data-sfx-ducked={ducked ? "true" : "false"}
        data-cue-id={effectiveCueId ?? "none"}
        data-soundtrack-slot={selectedSoundtrackSlot ?? "none"}
        data-should-play={desired ? "true" : "false"}
        data-audio-url={desired?.url ?? ""}
        data-audio-identity={desired?.identity ?? ""}
        data-audio-loop={desired?.loop ? "true" : "false"}
        data-audio-start-offset={desired?.startOffsetSeconds ?? 0}
        data-audio-max-duration={desired?.maxDurationMs ?? ""}
        data-audio-blocked={audioBlocked ? "true" : "false"}
        data-audio-error={
          desired && failedTrackUrls.has(desired.url) ? "true" : "false"
        }
        data-audio-paused={paused || userPaused ? "true" : "false"}
      />
      {!showControls && audioBlocked && (
        <PlatformButton
          size="sm"
          type="button"
          className="tz-x-pill absolute bottom-3 left-3 z-50"
          data-testid="player-enable-audio"
          onClick={unlock}
        >
          {controlLabels.enable}
        </PlatformButton>
      )}
      {selectedSoundtrackSlot === "finale" &&
        audioExtras.soundtrack?.results?.url ===
          "/tadazz-show/music/cutie-patootie.mp3" && (
          <a
            className={
              showControls
                ? "order-last block w-full min-w-0 px-3 py-1 text-xs text-[color:var(--show-theme-foreground,#fff)] opacity-80 hover:opacity-100"
                : "absolute bottom-2 left-2 z-40 rounded px-2 py-1 text-xs text-white/70 hover:text-white"
            }
            href="/tadazz-show/music/credits.html"
            target="_blank"
            rel="noreferrer"
            data-testid="soundtrack-credit"
          >
            Cutie Patootie · Eric Matyas · soundimage.org / Epic Main Menu Theme
            · Cleyton Kauffman
          </a>
        )}
      {showControls &&
        (renderControls ? (
          renderControls({
            blocked: audioBlocked,
            unavailable: Boolean(desired && failedTrackUrls.has(desired.url)),
            muted,
            userPaused,
            volume: masterVolume,
            track: liveChoice ?? "",
            durationSeconds:
              trackDuration?.identity === desired?.identity
                ? trackDuration?.seconds
                : undefined,
            tracks: trackChoices,
            labels: controlLabels,
            unlock,
            toggleMute: () => setMuted((value) => !value),
            togglePause: () => setUserPaused((value) => !value),
            setVolume: setMasterVolume,
            setTrack: selectTrack,
          })
        ) : (
          <div
            className="z-50 flex items-center gap-2 px-2 pb-2"
            data-testid="host-audio-controls"
          >
            {audioBlocked && (
              <PlatformButton
                size="sm"
                type="button"
                onClick={unlock}
                className="hover:bg-accent font-display bg-white text-black"
                data-testid="host-enable-audio"
              >
                {controlLabels.enable}
              </PlatformButton>
            )}
            {trackChoices.length > 0 && showTrack === undefined && (
              <label className="tz-x-pill flex items-center gap-2">
                <span>{controlLabels.track}</span>
                <select
                  value={liveChoice ?? ""}
                  onChange={(event) => selectTrack(event.target.value)}
                  className="rounded bg-black/30 px-2 py-1 text-white"
                  data-testid="host-audio-track-select"
                >
                  <option value="">{controlLabels.followShow}</option>
                  {trackChoices.map((track) => (
                    <option
                      key={track.value}
                      value={track.value}
                      disabled={track.disabled}
                    >
                      {track.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <PlatformButton
              size="sm"
              type="button"
              onClick={() => setMuted((value) => !value)}
              className="hover:bg-accent font-display bg-white text-black"
              data-testid="host-toggle-audio-mute"
              aria-pressed={muted}
            >
              {muted ? controlLabels.unmute : controlLabels.mute}
            </PlatformButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={masterVolume}
              aria-label={controlLabels.volume ?? "Volume"}
              data-testid="host-audio-volume"
              onChange={(event) => setMasterVolume(Number(event.target.value))}
              className="accent-primary w-24"
            />
            <PlatformButton
              size="sm"
              type="button"
              onClick={() => setUserPaused((value) => !value)}
              className="hover:bg-accent font-display bg-white text-black"
              data-testid="host-toggle-audio-pause"
              aria-pressed={userPaused}
            >
              {userPaused ? controlLabels.play : controlLabels.pause}
            </PlatformButton>
          </div>
        ))}
    </>
  )
}
