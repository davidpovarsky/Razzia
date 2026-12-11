import {
  createElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { AudioExtras } from "../../../core/quiz-extras"
import type { SoundtrackSlotId } from "../../../core/constants"
import type { CardAudioOverrides } from "../../../core/card-appearance"
import type { SceneAudio } from "../../../core/studio-timeline-schema"
import { resolveCatalogueAudioTrack } from "./catalogue-audio-policy"
import {
  resolveShowTheme,
  type ShowThemeSelection,
} from "../../../core/show-themes"
import { applyThemeAudioDefaults } from "../../../core/show-themes/audio"
import { ShowThemeScope } from "../../../presentation/show-themes/context"
import {
  AudioCuePlayer,
  type AudioControlState,
  type AudioCuePlayerProps,
} from "../../../presentation/audio-cue-player"

/** Adapt existing gallery controls/events to the shared presentation audio owner. */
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
  const ownerId = useId()
  const [events] = useState(() => new EventTarget())
  const controlsRef = useRef<AudioControlState | null>(null)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const [activated, setActivated] = useState(enabled)
  const [closedScreenKey, setClosedScreenKey] = useState<string | null>(null)
  const closed = closedScreenKey === screenKey
  const playedActions = useRef(new Set<string>())
  const sequence = useRef(0)

  useEffect(() => {
    if (enabled) {
      setActivated(true)
    }
  }, [enabled])
  useLayoutEffect(
    () => () => {
      setClosedScreenKey(null)
      playedActions.current.clear()
    },
    [screenKey],
  )
  const captureControls = useCallback((controls: AudioControlState) => {
    controlsRef.current = controls

    return null
  }, [])
  const unlockAudio = useCallback(() => {
    if (controlsRef.current?.blocked) {
      controlsRef.current.unlock()
    }
  }, [])
  const playEffect = useCallback(
    (name: string, identity?: string) => {
      if (name === "curtains-closed") {
        setClosedScreenKey(screenKey)
      }

      if (
        !enabledRef.current ||
        (identity && playedActions.current.has(identity))
      ) {
        return
      }

      if (identity) {
        playedActions.current.add(identity)
      }

      sequence.current += 1
      events.dispatchEvent(
        new CustomEvent("tadazz:sfx", {
          detail: {
            name,
            identity: [ownerId, sequence.current, identity ?? name].join(":"),
          },
        }),
      )
    },
    [events, ownerId, screenKey],
  )

  let cueId: AudioCuePlayerProps["cueId"] = undefined

  if (slot === "question") {
    cueId = "showQuestion"
  } else if (slot === "results") {
    cueId = "revealResults"
  } else if (slot === "voting") {
    cueId = "answersMusic"
  }

  const audioPlayer = createElement(
    "div",
    { hidden: true, "data-testid": "catalogue-shared-audio" },
    createElement(ShowThemeScope, {
      theme: manager,
      children: createElement(AudioCuePlayer, {
        audioContext: "gallery-preview",
        eventTarget: events,
        interactionTheme: player,
        muted: !enabled,
        autoPlay: enabled || activated,
        stageOwnsReveal: true,
        cueId,
        audioExtras: audio,
        cardAudioCues,
        sceneAudio,
        soundtrackSlot: slot,
        gameId: ownerId,
        activeCardKey: screenKey,
        screenKey,
        continuityKey: screenKey,
        phase: "catalogue",
        showTrack: closed ? null : undefined,
        showControls: true,
        renderControls: captureControls,
        onEnded: () => setClosedScreenKey(screenKey),
      }),
    }),
  )

  return {
    playEffect,
    musicUrl: enabled && !closed ? (track?.url ?? "") : "",
    audioPlayer,
    unlockAudio,
  }
}
