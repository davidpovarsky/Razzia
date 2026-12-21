import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { useCatalogueAudio } from "../../src/site/web/marketing/use-catalogue-audio"
import { TadazzV4Stage } from "../../src/presentation/tadazz-v4/TadazzV4Stage"
import type { TadazzV4StageHandle } from "../../src/presentation/tadazz-v4/types"
import type { AudioCuePlayerProps } from "../../src/presentation/audio-cue-player"
import { createPlatformAudioExtras } from "../../src/core/platform-audio-defaults"
const audio = createPlatformAudioExtras()
const { soundtrack } = audio

if (!soundtrack) {
  throw new Error(
    "Missing soundtrack defaults for catalogue transition fixture",
  )
}

soundtrack.question = {
  mode: "mute",
  volume: 0,
  loop: false,
  fadeMs: 0,
  startOffsetSeconds: 0,
}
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
  const { playEffect, audioPlayer } = useCatalogueAudio({
    enabled: true,
    slot: "question",
    screenKey: props.screenKey ?? "initial",
    audio,
  })
  const emit = (name: string) =>
    playEffect(name, `native-qa:${props.epoch}:${name}`)
  Object.assign(window, { nativeQa: { ready: true, emit } })

  return (
    <>
      {audioPlayer}
      <button
        data-testid="participant-cue"
        onClick={() => emit("answer-submitted")}
      >
        Participant cue
      </button>
      <button
        data-testid="foreign-cue"
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("tadazz:sfx", {
              detail: { name: "top-pick-reveal", identity: "foreign-surface" },
            }),
          )
        }
      >
        Foreign cue
      </button>
      <button data-testid="gallery-timer" onClick={() => emit("timer-ended")}>
        Gallery timer
      </button>
      <button data-testid="native-close" onClick={() => root.unmount()}>
        Close
      </button>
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
    </>
  )
}
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("Missing catalogue transition fixture root")
}

const root = createRoot(rootElement)
root.render(<Fixture />)
