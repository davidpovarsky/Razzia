import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import {
  backgroundFillImage,
  type BackgroundFill,
} from "../../src/core/background-fill"
import { runtimeSnapshotSchema } from "../../src/core/packages/protocol"
import { usePackageBackgroundFill } from "../../src/presentation/package-runtime/use-package-background-fill"
import { projectPackageScene } from "../../src/presentation/package-runtime/projection"

declare global {
  interface Window {
    packageFillQa: Record<string, unknown>
    packageFillDraws: number
    packageFillObservers: number
    restorePackageEncoder: () => void
  }
}

function Harness({ unmount }: { unmount: () => void }) {
  const [fill, setFill] = useState<BackgroundFill | undefined>()
  const [size, setSize] = useState({ width: 512, height: 288 })
  const [clock, setClock] = useState(0)
  const { observeViewport, result } = usePackageBackgroundFill(fill, true)
  const projection = projectPackageScene({
    scene: {
      kind: "prepared",
      key: "prepared:1",
      questionNumber: 1,
      totalAnswers: 0,
    },
    serverTime: clock,
    paused: false,
    backgroundFillImage: result.status === "ready" ? result.image : undefined,
  })
  const snapshot = {
    ...projection,
    roomId: "synthetic-preview",
    questionId: "q1",
    epoch: 1,
    sequence: clock,
    role: "manager",
    locale: "en",
    reducedMotion: true,
    serverTime: clock,
    remainingMs: 0,
    deadline: null,
    paused: false,
    canAnswer: false,
    labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
  }
  window.packageFillQa = {
    fill: (value: unknown) => setFill(value as BackgroundFill | undefined),
    size: setSize,
    tick: () => setClock((current) => current + 1),
    unmount,
    snapshot: () => ({
      status: result.status,
      reason: result.status === "unavailable" ? result.reason : undefined,
      width: result.status === "ready" ? result.width : undefined,
      height: result.status === "ready" ? result.height : undefined,
      image: result.status === "ready" ? result.image : undefined,
      clock,
      draws: window.packageFillDraws,
      protocolAccepted: runtimeSnapshotSchema.safeParse(snapshot).success,
      protocolImageMatches:
        result.status !== "ready" || snapshot.backgroundImage === result.image,
      leaksTypedFill: Object.hasOwn(snapshot, "backgroundFill"),
    }),
  }

  return (
    <main>
      <p data-testid="status">{result.status}</p>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <div
          data-testid="css-reference"
          style={{
            ...size,
            flexShrink: 0,
            backgroundImage: backgroundFillImage(fill),
          }}
        />
        <div
          ref={observeViewport}
          data-testid="package-box"
          data-result={result.status}
          data-runtime-error={
            result.status === "unavailable" ? result.reason : undefined
          }
          style={{ ...size, flexShrink: 0 }}
        >
          {result.status === "ready" && (
            <img
              data-testid="png-projection"
              src={result.image}
              alt="Generated package background"
              style={{ display: "block", width: "100%", height: "100%" }}
            />
          )}
        </div>
      </div>
    </main>
  )
}

function App() {
  const [visible, setVisible] = useState(true)

  return visible ? (
    <Harness unmount={() => setVisible(false)} />
  ) : (
    <p data-testid="unmounted">Unmounted</p>
  )
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing package-fill fixture root")
}

createRoot(root).render(<App />)
