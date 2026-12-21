import type {
  ExtensionStateEnvelope,
  ExtensionCommand,
  PlatformOpeningSnapshot,
  QuizExtrasV2,
} from "../../src/core"
import type { ExtensionCommandAck } from "../../../packages/common/src/types/game/socket"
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

interface OpeningOptions {
  stage?: PlatformOpeningSnapshot["stage"]
  paused?: boolean
  manager?: boolean
  legacy?: boolean
  connected?: boolean
}
interface OpeningFixtureState extends Omit<ExtensionStateEnvelope, "extras"> {
  extras: {
    presentationLaunch: PlatformOpeningSnapshot
    defaults: Pick<QuizExtrasV2["defaults"], "showTheme">
  }
}
interface OpeningFixtureApi {
  stage(value: PlatformOpeningSnapshot["stage"]): void
  pause(value: boolean): void
}
// The local socket fixture records these native command/ACK packets.
interface CommandRecord {
  event: string
  command: ExtensionCommand
  ack?: (value: ExtensionCommandAck) => void
  buffered: boolean
}

function requireFixtureValue<Value>(
  value: Value | null | undefined,
  message: string,
): Value {
  if (value === null || value === undefined) {
    throw new Error(message)
  }

  return value
}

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
const root = createRoot(
  requireFixtureValue(document.getElementById("root"), "Missing fixture root"),
)
let generation = 0,
  api: OpeningFixtureApi | undefined = undefined,
  fallbackStarts = 0,
  unlocks = 0
window.addEventListener("tadazz:audio-unlock", () => {
  unlocks += 1
})
function Fixture({ options }: { options: OpeningOptions }) {
  const stage = options.stage ?? "standby"
  const [state, setState] = useState<OpeningFixtureState>({
    v: 1,
    gameId: `opening-fault-room-${generation}`,
    seq: 1,
    epoch: 0,
    phase: "lobby",
    startedAt: 1,
    extras: {
      presentationLaunch: {
        stage,
        startedAt: stage === "opening" ? Date.now() : null,
      },
      defaults: {
        showTheme: { id: "tadazz-classic", version: "1.0.0", overrides: {} },
      },
    },
    pause: {
      paused: Boolean(options.paused),
      remainingMs: null,
      deadline: null,
      phase: "lobby",
      epoch: 0,
    },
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
  const { presentationLaunch: launch } = state.extras
  api = {
    stage: (value: PlatformOpeningSnapshot["stage"]) =>
      flushSync(() =>
        setState((old) => ({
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
        setState((old) => ({
          ...old,
          pause: {
            paused: value,
            remainingMs: 10000,
            deadline: null,
            phase: old.phase,
            epoch: old.epoch,
          },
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
async function reset(options: OpeningOptions = {}) {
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
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  })
}
Object.assign(window, {
  openingQa: {
    reset,
    stage: (value: PlatformOpeningSnapshot["stage"]) =>
      requireFixtureValue(api, "Fixture API is not mounted").stage(value),
    pause: (value: boolean) =>
      requireFixtureValue(api, "Fixture API is not mounted").pause(value),
    connect: setConnected,
    records: () =>
      (sent as CommandRecord[])
        .filter((row) => row.event === "extensions:command")
        .map(({ command, ack, buffered }) => ({
          command,
          hasAck: Boolean(ack),
          buffered,
        })),
    ack: (index: number, success = true) => {
      const records = (sent as CommandRecord[]).filter(
        (row) => row.event === "extensions:command",
      )

      return records[index]?.ack?.({ success })
    },
    counts: () => ({ fallbackStarts, unlocks }),
  },
})
await reset()
