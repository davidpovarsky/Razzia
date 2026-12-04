import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { AudioExtras } from "../../../core/quiz-extras"
import type { SoundtrackSlotId } from "../../../core/constants"
import type { CardAudioOverrides } from "../../../core/card-appearance"
import type { SceneAudio } from "../../../core/studio-timeline-schema"
import { resolveGameAudioEffect } from "../../../presentation/game-audio-effects"
import { resolveCatalogueAudioTrack } from "./catalogue-audio-policy"
import {
  resolveShowTheme,
  type ShowThemeSelection,
} from "../../../core/show-themes"
import { applyThemeAudioDefaults } from "../../../core/show-themes/audio"
import {
  calibratedMusicVolume,
  shouldSuppressAudioEffect,
} from "../../../presentation/audio-cue-player"

/** Public solo play shares the installed game's mix, with one bed and one effect owner. */
export function useCatalogueAudio({
  enabled,
  slot,
  screenKey,
  selection,
  scope,
  audio,
  cardAudioCues,
  sceneAudio,
}: {
  enabled: boolean
  slot: SoundtrackSlotId
  screenKey: string
  selection?: ShowThemeSelection
  scope?: Parameters<typeof resolveShowTheme>[0]["scope"]
  audio?: AudioExtras
  cardAudioCues?: CardAudioOverrides
  sceneAudio?: SceneAudio
}) {
  const manager = useMemo(
    () => resolveShowTheme({ selection, scope, role: "manager" }),
    [selection, scope],
  )
  const player = useMemo(
    () => resolveShowTheme({ selection, scope, role: "player" }),
    [selection, scope],
  )
  const resolved = useMemo(
    () => applyThemeAudioDefaults(manager, audio),
    [manager, audio],
  )
  const music = useRef<HTMLAudioElement | null>(null)
  const effect = useRef<HTMLAudioElement | null>(null)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const lastEffect = useRef({ url: "", at: 0 })
  const [closedScreenKey, setClosedScreenKey] = useState<string | null>(null)
  const closed = closedScreenKey === screenKey
  const playedActions = useRef(new Set<string>())
  const track = useMemo(
    () =>
      resolveCatalogueAudioTrack({
        slot,
        audio: resolved,
        cardAudioCues,
        sceneAudio,
      }),
    [resolved, slot, cardAudioCues, sceneAudio],
  )

  // Native stages emit entrance cues during layout effects. Dispose the old
  // screen during layout cleanup, before the next stage can start its cue.
  useLayoutEffect(
    () => () => {
      effect.current?.pause()
      effect.current?.removeAttribute("src")
      effect.current?.load()
      setClosedScreenKey(null)
      playedActions.current.clear()
      lastEffect.current = { url: "", at: 0 }
    },
    [screenKey],
  )

  // Mute follows the shared player's clock semantics: an explicitly started
  // background keeps its position/deadline at zero gain. A silent mount has no
  // music owner yet, so hover never activates playback.
  const playbackActivated = enabled || music.current !== null
  useEffect(() => {
    if (music.current && track) {
      music.current.volume = enabled
        ? calibratedMusicVolume(track.url, track.volume)
        : 0
    }
    if (!enabled) {
      effect.current?.pause()
      effect.current?.removeAttribute("src")
      effect.current?.load()
    }
  }, [enabled, track])

  useEffect(() => {
    if (!playbackActivated || !track || closed) {
      music.current?.pause()
      music.current?.removeAttribute("src")
      return
    }

    const element = music.current ?? new Audio()
    music.current = element
    element.pause()
    element.src = track.url
    element.loop = track.loop
    element.volume = enabledRef.current
      ? calibratedMusicVolume(track.url, track.volume)
      : 0
    element.currentTime = track.startOffsetSeconds
    let active = true
    let durationTimer: number | undefined
    void element
      .play()
      .then(() => {
        if (!active || music.current !== element || !track.maxDurationMs) {
          return
        }
        // Count the authored excerpt from actual playback, not a pending load.
        // Completion remains scoped to this screen so unmute cannot replay it.
        durationTimer = window.setTimeout(() => {
          if (!active || music.current !== element) return
          element.pause()
          setClosedScreenKey(screenKey)
        }, track.maxDurationMs)
      })
      .catch(() => {
        // A later direct action or the sound switch can unlock browser playback.
      })

    return () => {
      active = false
      if (durationTimer !== undefined) window.clearTimeout(durationTimer)
      element.pause()
    }
  }, [playbackActivated, track, screenKey, closed])

  useEffect(
    () => () => {
      music.current?.pause()
      effect.current?.pause()
      music.current?.removeAttribute("src")
      effect.current?.removeAttribute("src")
    },
    [],
  )

  const playEffect = useCallback(
    (name: string, identity?: string) => {
      if (name === "curtains-closed") {
        music.current?.pause()
        setClosedScreenKey(screenKey)
      }

      if (
        !enabledRef.current ||
        (identity && playedActions.current.has(identity))
      ) {
        return
      }

      const role =
        name === "answer-selected" || name === "answer-submitted"
          ? player
          : manager
      const cue = resolveGameAudioEffect({
        name,
        audioContext: "gallery-preview",
        theme: role,
        audio,
        cardAudioCues,
        sceneEffects: sceneAudio?.effects,
      })

      if (!cue?.url || cue.volume <= 0) {
        return
      }

      const currentMusic = music.current
      const playingUrls =
        currentMusic && !currentMusic.paused && !currentMusic.ended
          ? [currentMusic.getAttribute("src") ?? ""]
          : []

      if (
        shouldSuppressAudioEffect({
          name,
          url: cue.url,
          playingUrls,
          lastEffect: lastEffect.current,
          now: Date.now(),
        })
      ) {
        return
      }

      if (identity) {
        playedActions.current.add(identity)
      }

      lastEffect.current = { url: cue.url, at: Date.now() }
      const element = effect.current ?? new Audio()
      effect.current = element
      element.pause()
      element.src = cue.url
      element.volume = cue.volume
      element.currentTime = 0
      void element.play().catch(() => {
        /* A rejected playback request leaves the current demo state unchanged. */
      })
    },
    [manager, player, screenKey, audio, cardAudioCues, sceneAudio?.effects],
  )

  return { playEffect, musicUrl: enabled && !closed ? (track?.url ?? "") : "" }
}
