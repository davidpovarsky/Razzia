import { useLayoutEffect, useRef, useState } from "react"
import type { ExtensionStateEnvelope } from "../../src/core"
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

interface SyntheticHostSnapshot {
  v: 1
  gameId: string
  seq: number
  epoch: number
  phase: string
  questionId: string
  extras: {
    canPrevious: boolean
    willReopenQuestion?: boolean
    viewingHistory?: {
      index: number
      data: {
        questionText: string
        answers: string[]
        solutions: number[]
        playerAnswersCount: number
      }
    }
  }
  pause: { paused: boolean }
  qaCurrentQuestion?: number
}

interface HostFixtureApi {
  update: (patch: Partial<SyntheticHostSnapshot>) => void
  updateBeforeEffects: (
    patch: Partial<SyntheticHostSnapshot>,
    key: string,
  ) => void
  denyFullscreen: () => void
}

function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { extensions: extensionEnglish, common: commonEnglish } },
  interpolation: { escapeValue: false },
})
const root = createRoot(
  requireFixtureValue(document.getElementById("root"), "Missing QA root"),
)
let generation = 0
let api: HostFixtureApi | undefined = undefined
function Fixture({ phase }: { phase: string }) {
  const [state, setState] = useState<SyntheticHostSnapshot>({
    v: 1,
    gameId: `fault-injected-room-${generation}`,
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
  // Keep the original partial synthetic snapshot; this does not test envelope parsing.
  // @ts-expect-error The original QA object deliberately omits required server metadata.
  const hostState: ExtensionStateEnvelope = state
  useHostPresentationCommands({
    enabled: true,
    statusName: status,
    extensionState: hostState,
    currentQuestion,
    onExit: presentation.exit,
  })
  useLayoutEffect(() => {
    const key = layoutKey.current

    if (!key) {
      return
    }

    layoutKey.current = null
    requireFixtureValue(target.current, "Missing QA target").dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    )
  }, [state])
  api = {
    update: (patch: Partial<SyntheticHostSnapshot>) =>
      flushSync(() => setState((old) => ({ ...old, ...patch }))),
    updateBeforeEffects: (
      patch: Partial<SyntheticHostSnapshot>,
      key: string,
    ) => {
      layoutKey.current = key
      flushSync(() => setState((old) => ({ ...old, ...patch })))
    },
    denyFullscreen: () => {
      requireFixtureValue(
        target.current,
        "Missing QA target",
      ).requestFullscreen = () =>
        Promise.reject(new Error("Deliberate QA fullscreen denial"))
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
            extensionState={hostState}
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
    update: (patch: Partial<SyntheticHostSnapshot>) =>
      requireFixtureValue(api, "Missing QA API").update(patch),
    updateBeforeEffects: (patch: Partial<SyntheticHostSnapshot>, key: string) =>
      requireFixtureValue(api, "Missing QA API").updateBeforeEffects(
        patch,
        key,
      ),
    denyFullscreen: () =>
      requireFixtureValue(api, "Missing QA API").denyFullscreen(),
  },
})
await reset()
