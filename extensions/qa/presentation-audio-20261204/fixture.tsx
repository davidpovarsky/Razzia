import { useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import {
  AudioCuePlayer,
  type AudioCuePlayerProps,
} from "../../src/presentation/audio-cue-player"
import { createPlatformAudioExtras } from "../../src/core/platform-audio-defaults"
import { CUE_IDS, SOUNDTRACK_SLOT_IDS } from "../../src/core/constants"
import { SOUND_EFFECT_IDS } from "../../src/core/sound-events"
import { resolveGameAudioEffect } from "../../src/presentation/game-audio-effects"
import { resolvePlatformAudioDefaults } from "../../src/core/platform-audio-defaults"

declare global {
  interface Window {
    audioQa: any
  }
}
function Fixture() {
  const [props, setProps] = useState<AudioCuePlayerProps>({
    gameId: "audio-qa",
    activeCardKey: "q1",
    epoch: 1,
    phase: "scene",
    screenKey: "screen-1",
    showTrack: null,
    audioExtras: createPlatformAudioExtras(),
    showControls: true,
  })
  window.audioQa = {
    ready: true,
    configure: (patch: Partial<AudioCuePlayerProps>) =>
      flushSync(() => setProps((p) => ({ ...p, ...patch }))),
    audio: () => createPlatformAudioExtras(),
    inventory: () => {
      const audio = createPlatformAudioExtras(),
        resolved = resolvePlatformAudioDefaults(audio)
      return {
        music: SOUNDTRACK_SLOT_IDS.map((id) => ({
          id,
          setting: resolved.soundtrack?.[id],
        })),
        cues: CUE_IDS.map((id) => ({ id, setting: resolved.cues[id] })),
        effects: SOUND_EFFECT_IDS.map((id) => ({
          id,
          setting: resolveGameAudioEffect({ name: id, audio }),
        })),
      }
    },
    emit: (name: string, identity: string) =>
      window.dispatchEvent(
        new CustomEvent("tadazz:sfx", { detail: { name, identity } }),
      ),
  }
  return (
    <div>
      <h1>Actual Tadazz audio engine acceptance</h1>
      <AudioCuePlayer {...props} />
    </div>
  )
}
const root = createRoot(document.getElementById("root")!)
root.render(<Fixture />)
