import { useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { ThemeSandboxHost } from "../../src/presentation/package-runtime/ThemeSandboxHost"
import { captureApplicationPoster } from "../../src/presentation/show-library-preview/capture-application-poster"
import type { RuntimeSnapshot } from "../../src/core/packages/protocol"

const runtimeUrl = new URLSearchParams(location.search).get("runtime") ?? ""

if (!runtimeUrl) {
  throw new Error("Fixture runtime URL is missing")
}

const initial: RuntimeSnapshot = {
  roomId: "poster-proof",
  questionId: "current-question",
  epoch: 1,
  sequence: 1,
  role: "spectator",
  phase: "voting",
  locale: "en",
  reducedMotion: true,
  title: "Actual external theme",
  question: "Which answer?",
  answers: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
  ],
  leaders: [],
  personalResult: null,
  serverTime: 0,
  deadline: null,
  remainingMs: 0,
  paused: true,
  canAnswer: false,
  media: { key: "clip", type: "video", fit: "contain" },
  labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
}

let rootElement: HTMLDivElement | null = null
let changeAppearance = () => undefined
let gameplayActions = 0
let fallbacks = 0

function App() {
  const [snapshot, setSnapshot] = useState(initial)
  changeAppearance = () => {
    flushSync(() =>
      setSnapshot((previous) => ({ ...previous, title: "New appearance" })),
    )

    return undefined
  }

  return (
    <div
      id="stage"
      ref={(element) => {
        rootElement = element
      }}
      style={{
        position: "relative",
        width: 640,
        height: 360,
        overflow: "hidden",
      }}
    >
      <ThemeSandboxHost
        url={runtimeUrl}
        snapshot={snapshot}
        allowPosterCapture
        minimumSnapshotMetadataVersion={3}
        onAnswer={() => {
          gameplayActions += 1
        }}
        onReady={() => {
          document.body.dataset.ready = "yes"
        }}
        onFallback={() => {
          fallbacks += 1
        }}
        fallback={<div>Unavailable</div>}
        title="Trusted poster fixture"
        trustedMedia={
          <video
            id="native-video"
            src="/media/intro.mp4"
            preload="auto"
            muted
            playsInline
            style={{
              width: "100%",
              height: "100%",
              objectFit: "fill",
              display: "block",
            }}
          />
        }
        overlay={
          <div
            id="native-stamp"
            style={{
              position: "absolute",
              left: 20,
              top: 310,
              width: 100,
              height: 30,
              background: "#00bb77",
              zIndex: 3,
            }}
          />
        }
      />
    </div>
  )
}

async function pixels() {
  if (!rootElement) {
    throw new Error("Preview fixture is not mounted")
  }

  const video = document.getElementById(
    "native-video",
  ) as HTMLVideoElement | null

  if (!video || video.readyState < 2) {
    throw new Error("Native video is not ready")
  }

  const reference = document.createElement("canvas")
  reference.width = 192
  reference.height = 144
  const referenceContext = reference.getContext("2d")

  if (!referenceContext) {
    throw new Error("Canvas is unavailable")
  }

  referenceContext.drawImage(video, 0, 0, 192, 144)
  let point = {
    x: 96,
    y: 72,
    pixel: Array.from(referenceContext.getImageData(96, 72, 1, 1).data),
    distance: 0,
  }
  for (const x of [24, 72, 120, 168]) {
    for (const y of [24, 72, 120]) {
      const pixel = Array.from(referenceContext.getImageData(x, y, 1, 1).data)
      const distance =
        Math.abs(pixel[0] - 16) +
        Math.abs(pixel[1] - 32) +
        Math.abs(pixel[2] - 48)

      if (distance > point.distance) {
        point = { x, y, pixel, distance }
      }
    }
  }

  const frame = rootElement.querySelector("iframe")
  const blob = await captureApplicationPoster(
    rootElement,
    new AbortController().signal,
  )
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Invalid bitmap"))
    reader.onerror = () =>
      reject(reader.error ?? new Error("Bitmap read failed"))
    reader.readAsDataURL(blob)
  })
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext("2d")

  if (!context) {
    throw new Error("Canvas is unavailable")
  }

  context.drawImage(image, 0, 0)
  const sample = (x: number, y: number) =>
    Array.from(
      context.getImageData(
        Math.round((x * canvas.width) / 640),
        Math.round((y * canvas.height) / 360),
        1,
        1,
      ).data,
    )

  return {
    dataUrl,
    width: image.naturalWidth,
    height: image.naturalHeight,
    background: sample(600, 20),
    externalCard: sample(40, 40),
    nativeStamp: sample(40, 325),
    nativeVideo: sample(352 + point.x, 126 + point.y),
    videoReference: point.pixel,
    videoReferenceDistance: point.distance,
    framePreserved:
      frame === rootElement.querySelector("iframe") && frame?.isConnected,
    temporaryMarkers: rootElement.querySelectorAll(
      "[data-tadazz-poster-replacement]",
    ).length,
    gameplayActions,
    fallbacks,
  }
}

Object.assign(window, {
  posterQA: {
    pixels,
    async interrupted() {
      if (!rootElement) {
        throw new Error("Preview fixture is not mounted")
      }

      const pending = captureApplicationPoster(
        rootElement,
        new AbortController().signal,
      )
      changeAppearance()

      try {
        await pending

        return "fulfilled"
      } catch (error) {
        return error instanceof Error ? error.name : "unknown"
      }
    },
    async cancelled() {
      if (!rootElement) {
        throw new Error("Preview fixture is not mounted")
      }

      const controller = new AbortController()
      const pending = captureApplicationPoster(rootElement, controller.signal)
      controller.abort()

      try {
        await pending

        return "fulfilled"
      } catch (error) {
        return error instanceof Error ? error.name : "unknown"
      }
    },
  },
})

const root = document.getElementById("root")

if (!root) {
  throw new Error("Fixture root is missing")
}

createRoot(root).render(<App />)
