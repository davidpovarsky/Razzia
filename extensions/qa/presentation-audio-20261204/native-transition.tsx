import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { NativeAudioCuePlayer } from "../../../packages/web/src/features/game/components/tadazz-show/NativeAudioCuePlayer"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type { TadazzV4StageHandle } from "../../src/presentation/tadazz-v4/types"
import type { AudioCuePlayerProps } from "../../src/presentation/audio-cue-player"
import { createPlatformAudioExtras } from "../../src/core/platform-audio-defaults"
const audio = createPlatformAudioExtras()
audio.effects = {
  "top-pick-reveal": {
    mode: "custom",
    url: "/tadazz-show/music/cutie-patootie.mp3",
    volume: 0.4,
  },
  "company-ident": {
    mode: "custom",
    url: "/tadazz-show/music/epic-main-menu.mp3",
    volume: 0.5,
  },
}
function Fixture() {
  const stage = useRef<TadazzV4StageHandle>(null)
  const [props, setProps] = useState<AudioCuePlayerProps>({
    gameId: "native-audio-qa",
    activeCardKey: "q1",
    screenKey: "first-screen",
    epoch: 1,
    phase: "scene",
    showTrack: null,
    audioExtras: audio,
  })
  const emit = (name: string) =>
    window.dispatchEvent(
      new CustomEvent("tadazz:sfx", {
        detail: { name, identity: `native-qa:${props.epoch}:${name}` },
      }),
    )
  Object.assign(window, { nativeQa: { ready: true } })

  return (
    <>
      <button
        data-testid="old-screen-cue"
        onClick={() => emit("top-pick-reveal")}
      >
        Play old screen cue
      </button>
      <button
        data-testid="native-transition"
        onClick={() =>
          flushSync(() => {
            setProps((p) => ({ ...p, screenKey: "company-opening", epoch: 2 }))
            void stage.current?.play("company-opening", {
              title: "Native transition acceptance",
            })
          })
        }
      >
        Transition using native motion
      </button>
      <div style={{ width: 960, height: 540 }}>
        <TadazzV4Stage ref={stage} onCue={(cue) => emit(cue.name)} />
      </div>
      <NativeAudioCuePlayer {...props} />
    </>
  )
}
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("Missing native transition fixture root")
}

createRoot(rootElement).render(<Fixture />)
