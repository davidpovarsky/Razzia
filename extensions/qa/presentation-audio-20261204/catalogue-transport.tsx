import { useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { useCatalogueAudio } from "../../src/site/web/marketing/use-catalogue-audio"
import { createPlatformAudioExtras } from "../../src/core/platform-audio-defaults"
function Fixture() {
  const [enabled, setEnabled] = useState(false),
    [mode, setMode] = useState("stage"),
    [epoch, setEpoch] = useState(1)
  const audio = useMemo(() => {
    const value = createPlatformAudioExtras()
    const { soundtrack } = value

    if (!soundtrack) {
      throw new Error(
        "Missing soundtrack defaults for catalogue transport fixture",
      )
    }

    soundtrack.voting = {
      mode: "media",
      url: "/tadazz-show/music/cutie-patootie.mp3",
      volume: 0.4,
      loop: true,
      fadeMs: new URLSearchParams(location.search).has("fade") ? 1200 : 0,
      startOffsetSeconds: 2,
      maxDurationMs: new URLSearchParams(location.search).has("fade")
        ? 4000
        : 1400,
    }

    return value
  }, [])
  const scene = useMemo(
    () =>
      mode === "scene"
        ? {
            mode: "custom" as const,
            url: new URLSearchParams(location.search).has("slow")
              ? "/tadazz-show/music/epic-main-menu.mp3"
              : "/tadazz-show/music/cutie-patootie.mp3",
            fadeMs: new URLSearchParams(location.search).has("fade") ? 1200 : 0,
            volume: 0.35,
            loop: true,
            startOffsetSeconds: 3.5,
          }
        : undefined,
    [mode],
  )
  const { musicUrl, audioPlayer } = useCatalogueAudio({
    enabled,
    slot: mode === "stage" ? "voting" : "leaderboard",
    screenKey: `${mode}:${epoch}`,
    audio,
    sceneAudio: scene,
  })
  Object.assign(window, { catalogueTransport: { ready: true } })
  const start = (next: string) =>
    flushSync(() => {
      setMode(next)
      setEpoch((n) => n + 1)
      setEnabled(true)
    })

  return (
    <>
      {audioPlayer}
      <button data-testid="start-stage" onClick={() => start("stage")}>
        Start authored stage
      </button>
      <button data-testid="start-scene" onClick={() => start("scene")}>
        Start authored scene
      </button>
      <button
        data-testid="transport-mute"
        onClick={() => setEnabled((e) => !e)}
      >
        Mute/unmute
      </button>
      <button data-testid="transport-close" onClick={() => root.unmount()}>
        Close
      </button>
      <output data-testid="transport-source">{musicUrl}</output>
    </>
  )
}
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("Missing catalogue transport fixture root")
}

const root = createRoot(rootElement)
root.render(<Fixture />)
