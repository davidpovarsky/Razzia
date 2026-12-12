import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import { createDefaultAudioExtras } from "../../src/core/quiz-extras"
import { CLASSIC_SOUND_PACK, selectSoundPack } from "../../src/core/sound-packs"
import { AudioCuePlayer } from "../../src/presentation/audio-cue-player"
import { useCatalogueAudio } from "../../src/site/web/marketing/use-catalogue-audio"
import type { AudioPlaybackContext } from "../../src/core/audio-playback-context"

const OriginalAudio = window.Audio
const observed: HTMLAudioElement[] = []
const plays: string[] = []
Object.assign(window, { observedAudio: observed, audioPlays: plays })
window.Audio = new Proxy(OriginalAudio, {
  construct(_target, [url]: ConstructorParameters<typeof OriginalAudio>) {
    const element = new OriginalAudio(url)
    const play = element.play.bind(element)
    element.play = () => {
      plays.push(element.getAttribute("src") ?? "")

      return play()
    }
    observed.push(element)

    return element
  },
})

const audio = selectSoundPack(createDefaultAudioExtras(), CLASSIC_SOUND_PACK)
audio.effects = {
  "timer-ended": { mode: "custom", url: "/qa/end.wav", volume: 0.35 },
  "vote-locked": { mode: "custom", url: "/qa/lock.wav", volume: 0.35 },
  "survey-reveal": { mode: "custom", url: "/qa/reveal.wav", volume: 0.25 },
  "answer-submitted": { mode: "custom", url: "/qa/confirm.wav", volume: 0.2 },
}
audio.soundtrack = {
  ...audio.soundtrack,
  question: {
    mode: "media",
    url: "/qa/music.wav",
    volume: 0.12,
    loop: true,
    fadeMs: 0,
    startOffsetSeconds: 0,
  },
}
function Shared({
  context,
  enabled,
  screen,
}: {
  context: AudioPlaybackContext
  enabled: boolean
  screen: string
}) {
  return (
    <AudioCuePlayer
      audioContext={context}
      audioExtras={audio}
      activeCardKey={screen}
      paused={!enabled}
      autoPlay={enabled}
    />
  )
}
function Catalogue({ enabled, screen }: { enabled: boolean; screen: string }) {
  const { playEffect, musicUrl } = useCatalogueAudio({
    enabled,
    screenKey: screen,
    slot: "question",
    audio,
    cardAudioCues: {
      effects: {
        "timer-ended": { mode: "custom", url: "/qa/card-end.wav", volume: 0.9 },
      },
    },
  })

  return (
    <div data-music={musicUrl}>
      <button
        id="catalogue-end"
        onClick={() => playEffect("timer-ended", crypto.randomUUID())}
      >
        Timer end
      </button>
      <button
        id="catalogue-lock"
        onClick={() => playEffect("vote-locked", crypto.randomUUID())}
      >
        Lock
      </button>
      <button
        id="catalogue-reveal"
        onClick={() => playEffect("survey-reveal", crypto.randomUUID())}
      >
        Reveal
      </button>
      <button
        id="catalogue-confirm"
        onClick={() => playEffect("answer-submitted", crypto.randomUUID())}
      >
        Confirm
      </button>
    </div>
  )
}
function Harness() {
  const [mode, setMode] = useState("shared")
  const [context, setContext] =
    useState<AudioPlaybackContext>("gallery-preview")
  const [enabled, setEnabled] = useState(true)
  const [screen, setScreen] = useState("q1")
  const emit = (name: string) =>
    window.dispatchEvent(
      new CustomEvent("tadazz:sfx", {
        detail: {
          name,
          identity: crypto.randomUUID(),
          url: "/qa/fallback.wav",
          volume: 0.9,
        },
      }),
    )

  return (
    <>
      <button id="mode-catalogue" onClick={() => setMode("catalogue")}>
        Catalogue
      </button>
      <button id="mode-shared" onClick={() => setMode("shared")}>
        Shared
      </button>
      <button id="mode-off" onClick={() => setMode("off")}>
        Close
      </button>
      <button
        id="context-gallery"
        onClick={() => setContext("gallery-preview")}
      >
        Gallery
      </button>
      <button id="context-gameplay" onClick={() => setContext("gameplay")}>
        Live/editor
      </button>
      <button id="disable" onClick={() => setEnabled(false)}>
        Mute
      </button>
      <button id="enable" onClick={() => setEnabled(true)}>
        Enable
      </button>
      <button id="screen-next" onClick={() => setScreen(crypto.randomUUID())}>
        Next
      </button>
      <button id="shared-end" onClick={() => emit("timer-ended")}>
        End
      </button>
      <button id="shared-lock" onClick={() => emit("vote-locked")}>
        Lock
      </button>
      <button id="shared-reveal" onClick={() => emit("survey-reveal")}>
        Reveal
      </button>
      {mode === "shared" ? (
        <Shared context={context} enabled={enabled} screen={screen} />
      ) : null}
      {mode === "catalogue" ? (
        <Catalogue enabled={enabled} screen={screen} />
      ) : null}
    </>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing unified audio fixture root")
}

createRoot(root).render(<Harness />)
