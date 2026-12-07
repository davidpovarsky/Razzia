import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { Tooltip } from "radix-ui"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { STATUS } from "../../../packages/common/src/types/game/status"
import { PlatformGameOpening } from "../../../packages/web/src/features/game/components/PlatformGameOpening"
import { ManagerControlToolbar } from "../../../packages/web/src/features/game/components/ManagerControlToolbar"
import {
  useHostPresentation,
  useHostPresentationCommands,
} from "../../../packages/web/src/features/game/components/host-presentation-controller"
import extensionEnglish from "../../src/locales/en/extensions.json"
import commonEnglish from "../../../packages/web/src/locales/en/common.json"
import gameEnglish from "../../../packages/web/src/locales/en/game.json"
import { sent, setConnected } from "./socket-fixture"

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: {
    en: {
      extensions: extensionEnglish,
      common: commonEnglish,
      game: gameEnglish,
    },
  },
  interpolation: { escapeValue: false },
})
const root = createRoot(document.getElementById("root")!)
let generation = 0,
  api: any,
  fallbackStarts = 0,
  unlocks = 0
window.addEventListener("tadazz:audio-unlock", () => {
  unlocks += 1
})
function Fixture({ options }: { options: any }) {
  const stage = options.stage ?? "standby"
  const [state, setState] = useState<any>({
    v: 1,
    gameId: "opening-fault-room-" + generation,
    seq: 1,
    epoch: 0,
    phase: "lobby",
    extras: {
      presentationLaunch: {
        stage,
        startedAt: stage === "opening" ? Date.now() : null,
      },
      defaults: {
        showTheme: { id: "tadazz-classic", version: "1.0.0", overrides: {} },
      },
    },
    pause: { paused: Boolean(options.paused) },
  })
  const manager = options.manager !== false
  const legacy = Boolean(options.legacy)
  const target = useRef<HTMLDivElement>(null)
  const presentation = useHostPresentation(manager)
  const presenting = presentation.isPresenting || presentation.isPending
  useHostPresentationCommands({
    enabled: manager && !legacy,
    statusName: STATUS.SHOW_ROOM,
    extensionState: state,
    currentQuestion: 0,
    onExit: presentation.exit,
  })
  const launch = state.extras.presentationLaunch
  api = {
    stage: (value: string) =>
      flushSync(() =>
        setState((old: any) => ({
          ...old,
          seq: old.seq + 1,
          extras: {
            ...old.extras,
            presentationLaunch: {
              stage: value,
              startedAt: value === "opening" ? Date.now() : null,
            },
          },
        })),
      ),
    pause: (value: boolean) =>
      flushSync(() =>
        setState((old: any) => ({
          ...old,
          pause: { paused: value, remainingMs: 10000 },
        })),
      ),
  }

  return (
    <div
      ref={target}
      data-testid="qa-opening-root"
      style={{ minHeight: "100vh", background: "#122145" }}
    >
      <div
        data-testid="qa-key-target"
        tabIndex={-1}
        style={{ position: "fixed", zIndex: 9999, bottom: 0, right: 0 }}
      >
        Synthetic transport fixture
      </div>
      {launch.stage === "standby" || launch.stage === "opening" ? (
        <PlatformGameOpening
          launch={launch}
          extensionState={state}
          manager={manager}
          isHostPresenting={presenting}
          onPresent={() => void presentation.enter(target.current)}
          onExit={() => undefined}
        />
      ) : (
        manager && (
          <ManagerControlToolbar
            statusName={STATUS.SHOW_ROOM}
            extensionState={legacy ? null : state}
            questionStates={null}
            onStartGame={() => {
              fallbackStarts += 1
            }}
            onExit={() => undefined}
          />
        )
      )}
    </div>
  )
}
async function reset(options: any = {}) {
  setConnected(false)
  generation += 1
  sent.length = 0
  fallbackStarts = 0
  unlocks = 0
  flushSync(() =>
    root.render(
      <Tooltip.Provider>
        <I18nextProvider i18n={i18n}>
          <Fixture key={generation} options={options} />
        </I18nextProvider>
      </Tooltip.Provider>,
    ),
  )
  setConnected(options.connected ?? true)
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  )
}
Object.assign(window, {
  openingQa: {
    reset,
    stage: (value: string) => api.stage(value),
    pause: (value: boolean) => api.pause(value),
    connect: setConnected,
    records: () =>
      sent
        .filter((row) => row.event === "extensions:command")
        .map(({ command, ack, buffered }) => ({
          command,
          hasAck: Boolean(ack),
          buffered,
        })),
    ack: (index: number, success = true) =>
      sent
        .filter((row) => row.event === "extensions:command")
        [index]?.ack?.({ success }),
    counts: () => ({ fallbackStarts, unlocks }),
  },
})
await reset()
