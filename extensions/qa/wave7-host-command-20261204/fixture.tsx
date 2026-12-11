import { useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { STATUS } from "../../../packages/common/src/types/game/status"
import { ManagerControlToolbar } from "../../../packages/web/src/features/game/components/ManagerControlToolbar"
import {
  useHostPresentation,
  useHostPresentationCommands,
} from "../../../packages/web/src/features/game/components/host-presentation-controller"
import extensionEnglish from "../../src/locales/en/extensions.json"
import commonEnglish from "../../../packages/web/src/locales/en/common.json"
import { sent, setConnected } from "./socket-fixture"

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { extensions: extensionEnglish, common: commonEnglish } },
  interpolation: { escapeValue: false },
})
const root = createRoot(document.getElementById("root")!)
let generation = 0
let api: any = undefined
function Fixture({ phase }: { phase: string }) {
  const [state, setState] = useState<any>({
    v: 1,
    gameId: "fault-injected-room-" + generation,
    seq: 1,
    epoch: 7,
    phase,
    questionId: "qa-question",
    extras: { canPrevious: true, willReopenQuestion: true },
    pause: { paused: false },
  })
  const target = useRef<HTMLDivElement>(null)
  const layoutKey = useRef<string | null>(null)
  const presentation = useHostPresentation(true)
  const presenting = presentation.isPresenting || presentation.isPending
  const status =
    phase === "responses" ? STATUS.SHOW_RESPONSES : STATUS.SELECT_ANSWER
  const currentQuestion = state.qaCurrentQuestion ?? 2
  useHostPresentationCommands({
    enabled: true,
    statusName: status,
    extensionState: state,
    currentQuestion,
    onExit: presentation.exit,
  })
  useLayoutEffect(() => {
    const key = layoutKey.current

    if (!key) {
      return
    }

    layoutKey.current = null
    target.current!.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    )
  }, [state])
  api = {
    update: (patch: any) =>
      flushSync(() => setState((old: any) => ({ ...old, ...patch }))),
    updateBeforeEffects: (patch: any, key: string) => {
      layoutKey.current = key
      flushSync(() => setState((old: any) => ({ ...old, ...patch })))
    },
    denyFullscreen: () => {
      target.current!.requestFullscreen = async () => {
        throw new Error("Deliberate QA fullscreen denial")
      }
    },
  }

  return (
    <div
      ref={target}
      data-testid="fixture-stage"
      style={{ background: "#122145", color: "white", minHeight: "100vh" }}
    >
      <div
        data-testid="fixture-state"
        data-presenting={presenting}
        data-error={presentation.error ?? ""}
      />
      {!presenting && (
        <>
          <button
            data-testid="enter-fullscreen"
            onClick={() => void presentation.enter(target.current)}
          >
            Present
          </button>
          <input aria-label="QA editable input" />
          <ManagerControlToolbar
            statusName={status}
            extensionState={state}
            questionStates={{ current: currentQuestion, total: 4 }}
            onExit={() => undefined}
          />
        </>
      )}
      <div data-testid="public-game" style={{ padding: 24 }}>
        Synthetic QA game surface
      </div>
    </div>
  )
}
async function reset(options: { connected?: boolean; phase?: string } = {}) {
  setConnected(false)
  generation += 1
  sent.length = 0
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Fixture key={generation} phase={options.phase ?? "answering"} />
      </I18nextProvider>,
    ),
  )
  setConnected(options.connected ?? true)
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  })
}
Object.assign(window, {
  hostCommandQa: {
    reset,
    records: () =>
      sent.map(({ event, command, ack, buffered }) => ({
        event,
        command,
        hasAck: Boolean(ack),
        buffered,
      })),
    ack: (index: number, success = true) =>
      sent[index]?.ack?.({
        success,
        error: success ? undefined : "Deliberate QA rejection",
      }),
    connect: setConnected,
    update: (patch: any) => api.update(patch),
    updateBeforeEffects: (patch: any, key: string) =>
      api.updateBeforeEffects(patch, key),
    denyFullscreen: () => api.denyFullscreen(),
  },
})
await reset()
