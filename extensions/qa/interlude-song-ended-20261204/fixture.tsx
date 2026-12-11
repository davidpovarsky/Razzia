import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import en from "../../src/locales/en/extensions.json"
import type {
  ExtensionCommand,
  ExtensionStateEnvelope,
  SceneAudio,
} from "../../src/core"
import { NativeAudioCuePlayer } from "../../../packages/web/src/features/game/components/tadazz-show/NativeAudioCuePlayer"
import { extensionStateEnvelopeSchema } from "../../src/core/state"
import type { reset } from "./server-fixture"

declare global {
  interface Window {
    observedAudio: HTMLAudioElement[]
    audioEvents: unknown[]
    blockPlayback: boolean
    audioCommands: unknown[]
    fixtureReset: (options?: Parameters<typeof reset>[0]) => Promise<void>
    staleEnded?: (() => unknown) | null
  }
}
window.observedAudio = []
window.audioEvents = []
window.audioCommands = []
window.blockPlayback = false
const BrowserAudio = window.Audio
window.Audio = new Proxy(BrowserAudio, {
  construct(_target, args: ConstructorParameters<typeof BrowserAudio>) {
    const audio = new BrowserAudio(...args)
    window.observedAudio.push(audio)
    for (const kind of [
      "loadedmetadata",
      "seeking",
      "seeked",
      "playing",
      "pause",
      "ended",
    ]) {
      audio.addEventListener(kind, () => {
        if (audio.getAttribute("src")?.startsWith("/media/")) {
          window.audioEvents.push({
            kind,
            url: audio.getAttribute("src"),
            at: performance.now(),
            time: audio.currentTime,
          })
        }
      })
    }

    return audio
  },
})
const nativeMedia: {
  play: (this: HTMLMediaElement) => ReturnType<HTMLMediaElement["play"]>
} = HTMLMediaElement.prototype
const { play } = nativeMedia
HTMLMediaElement.prototype.play = function controlledMediaPlay(
  this: HTMLMediaElement,
) {
  return window.blockPlayback
    ? Promise.reject(new DOMException("QA autoplay denial", "NotAllowedError"))
    : play.call(this)
}
await i18next.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { extensions: en } },
  interpolation: { escapeValue: false },
})

function isFixtureSnapshot(value: unknown): value is ExtensionStateEnvelope {
  return extensionStateEnvelopeSchema.safeParse(value).success
}

function fixtureSnapshot(value: unknown): ExtensionStateEnvelope {
  if (!isFixtureSnapshot(value)) {
    throw new Error("Invalid fixture state response")
  }

  return value
}

function fixtureCommandState(value: unknown): ExtensionStateEnvelope {
  if (typeof value !== "object" || value === null || !("state" in value)) {
    throw new Error("Invalid fixture command response")
  }

  return fixtureSnapshot(value.state)
}

function Fixture() {
  const [state, setState] = useState<ExtensionStateEnvelope | null>(null)
  const [role, setRole] = useState("manager")
  const [mountKey, setMountKey] = useState(0)
  const [mounted, setMounted] = useState(true)
  useEffect(() => {
    window.fixtureReset = async (options = {}) => {
      window.audioCommands = []
      setRole(String(options.role ?? "manager"))
      const snapshot: unknown = await fetch("/reset", {
        method: "POST",
        body: JSON.stringify(options),
      }).then((r) => r.json())
      setMounted(true)
      setMountKey((key) => key + 1)
      setState(fixtureSnapshot(snapshot))
    }
    const interval = setInterval(() => {
      if (state) {
        void fetch("/snapshot")
          .then((r) => r.json())
          .then((value: unknown) => {
            const fresh = fixtureSnapshot(value)
            setState((old) =>
              old?.seq === fresh.seq && old.gameId === fresh.gameId
                ? old
                : fresh,
            )
          })
      }
    }, 100)

    return () => clearInterval(interval)
  }, [state])
  const send = async (value: ExtensionCommand) => {
    window.audioCommands.push(value)
    const result: unknown = await fetch("/command", {
      method: "POST",
      body: JSON.stringify(value),
    }).then((r) => r.json())
    setState(fixtureCommandState(result))
  }
  const host = (action: "NEXT_SCREEN" | "PAUSE_GAME" | "RESUME_GAME") => {
    if (state) {
      void send({
        v: 1,
        gameId: state.gameId,
        action,
        payload: { epoch: state.epoch },
        requestId: crypto.randomUUID(),
      })
    }
  }
  const step = state?.extras.activeTimelineStep as
    { stepIndex?: number; sceneId?: string } | undefined

  return (
    <I18nextProvider i18n={i18next}>
      <main dir="ltr" style={{ fontFamily: "Arial", padding: 24 }}>
        <h1>Authoritative uploaded song</h1>
        <p>
          Production AudioCuePlayer + NativeAudioControls → ExtensionGameSession
          → StudioShowCoordinator
        </p>
        <button id="start" onClick={() => void window.fixtureReset()}>
          Start
        </button>
        <button id="next" onClick={() => host("NEXT_SCREEN")}>
          Next
        </button>
        <button id="pause" onClick={() => host("PAUSE_GAME")}>
          Pause show
        </button>
        <button id="resume" onClick={() => host("RESUME_GAME")}>
          Resume show
        </button>
        <button id="reconnect" onClick={() => setMountKey((key) => key + 1)}>
          Reconnect presenter
        </button>
        <button id="close" onClick={() => setMounted(false)}>
          Close presenter
        </button>
        <output
          id="state"
          data-step={step?.stepIndex ?? -1}
          data-epoch={state?.epoch}
          data-role={role}
          data-paused={state?.pause?.paused ? "true" : "false"}
        >
          Stage {(step?.stepIndex ?? -1) + 1} · {role}
        </output>
        {mounted && state && (
          <NativeAudioCuePlayer
            key={`${state.gameId}:${mountKey}`}
            extensionState={state}
            isManager={role === "manager"}
            onCommand={(value) => void send(value)}
            gameId={state.gameId}
            activeCardKey={step?.sceneId}
            screenKey={step?.sceneId}
            epoch={state.epoch}
            phase={state.phase}
            sceneAudio={state.extras.sceneAudio as SceneAudio | undefined}
            eventOnly={role === "player"}
            showControls
            paused={state.pause?.paused}
          />
        )}
      </main>
    </I18nextProvider>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing interlude fixture root")
}

createRoot(root).render(<Fixture />)
