import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { EVENTS } from "@razzia/common/constants"
import {
  EXTENSION_EVENTS,
  extensionStateEnvelopeSchema,
  type ExtensionStateEnvelope,
  type HostPresenceSnapshot,
} from "@razzia/extensions/core"
import { useGameExtensionConnection } from "@razzia/web/features/game/components/tadazz-show/use-game-extension-connection"
import { useQuestionPresentation } from "@razzia/web/features/game/components/tadazz-show/use-question-presentation"
import {
  ExtensionStateProvider,
  useExtensionState,
} from "@razzia/web/features/game/contexts/extension-state-context"
import { socketClient } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  deferRoster,
  presence,
  resetRoster,
  resolveRoster,
} from "./mock-roster"

interface Props {
  manager?: boolean
  roomId?: string
}
type Snapshot = ReturnType<typeof summarize>
interface View {
  hook: Snapshot
  context: Snapshot
  question: Snapshot
}
interface Check {
  name: string
  passed: boolean
  actual: unknown
  expected: unknown
}
interface Report {
  status: "PASS" | "FAIL"
  checks: Check[]
  socketConnected: boolean
  remainingStateListeners: number
  remainingPresenceListeners: number
  fetches: string[]
  error?: string
}

declare global {
  interface Window {
    reconnectScopeReport?: Report
  }
}

// This adapter also compiles the exact counterexample against the old one-argument hook.
const useConnectionForFixture: (
  manager: boolean | undefined,
  roomId: string | undefined,
) => ReturnType<typeof useGameExtensionConnection> = useGameExtensionConnection

const checks: Check[] = []
const fetches: string[] = []
let root: Root | undefined = undefined
function fixtureContainer() {
  const element = document.getElementById("root")

  if (!element) {
    throw new Error("Missing owned fixture container")
  }

  return element
}

const container = fixtureContainer()

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") {
    return input
  }

  if (input instanceof URL) {
    return input.href
  }

  return input.url
}

window.fetch = (input) => {
  const url = requestUrl(input)
  fetches.push(url)

  if (!/^\/api\/games\/fixture-room-[A-C]\/display-media$/.test(url)) {
    throw new Error(`Unexpected fixture fetch: ${url}`)
  }

  return Promise.resolve(new Response(null, { status: 200 }))
}

function envelope({
  gameId,
  epoch,
  seq,
  marker = "public-fixture",
}: {
  gameId: string
  epoch: number
  seq: number
  marker?: string
}): ExtensionStateEnvelope {
  return extensionStateEnvelopeSchema.parse({
    v: 1,
    gameId,
    epoch,
    seq,
    phase: "question",
    startedAt: 1,
    extras: { fixtureMarker: marker },
  })
}

function summarize(value: ExtensionStateEnvelope | null) {
  return value
    ? {
        gameId: value.gameId,
        epoch: value.epoch,
        seq: value.seq,
        marker: value.extras.fixtureMarker,
      }
    : null
}

function Consumer() {
  const context = useExtensionState()
  const question = useQuestionPresentation(
    "Synthetic reconnect fixture",
    "show",
  )

  return (
    <>
      <output data-observation="context">
        {JSON.stringify(summarize(context))}
      </output>
      <output data-observation="question">
        {JSON.stringify(summarize(question.effectiveExtensionState))}
      </output>
    </>
  )
}

function Probe({ manager, roomId }: Props) {
  const { extensionState } = useConnectionForFixture(manager, roomId)

  return (
    <>
      <output data-observation="hook">
        {JSON.stringify(summarize(extensionState))}
      </output>
      <ExtensionStateProvider value={extensionState}>
        <Consumer />
      </ExtensionStateProvider>
    </>
  )
}

function readView(): View {
  const read = (name: string): Snapshot => {
    const text = document.querySelector(
      `[data-observation="${name}"]`,
    )?.textContent

    if (!text) {
      throw new Error(`Missing rendered observation: ${name}`)
    }

    return JSON.parse(text) as Snapshot
  }

  return {
    hook: read("hook"),
    context: read("context"),
    question: read("question"),
  }
}

function check(name: string, actual: unknown, expected: unknown) {
  checks.push({
    name,
    actual,
    expected,
    passed: JSON.stringify(actual) === JSON.stringify(expected),
  })
}

function checkView(name: string, expected: ExtensionStateEnvelope | null) {
  const value = summarize(expected)
  check(name, readView(), { hook: value, context: value, question: value })
}

async function update(action: () => void) {
  await act(async () => {
    action()
    // Include promise callbacks from the real hook's asynchronous effects.
    await Promise.resolve()
  })
}

async function render(props: Props) {
  await update(() => {
    root?.render(<Probe {...props} />)
  })
}

async function mount(
  props: Props,
  {
    stored = null,
    roster = stored ? presence(stored.gameId) : null,
    holdRoster = false,
  }: {
    stored?: ExtensionStateEnvelope | null
    roster?: HostPresenceSnapshot | null
    holdRoster?: boolean
  } = {},
) {
  await update(() => {
    root?.unmount()
  })
  resetRoster()

  if (holdRoster) {
    deferRoster()
  }

  useManagerStore.getState().resetManager()
  usePlayerStore.getState().resetPlayer()
  useManagerStore.getState().updateManager({
    gameId: stored?.gameId ?? (props.manager ? (props.roomId ?? null) : null),
    extensionState: stored,
    hostPresence: roster,
  })
  usePlayerStore
    .getState()
    .updatePlayer({ gameId: props.manager ? null : (props.roomId ?? null) })
  root = createRoot(container)
  await render(props)
}

async function state(payload: ExtensionStateEnvelope) {
  await update(() => {
    for (const listener of socketClient.listeners(EXTENSION_EVENTS.STATE)) {
      listener(payload)
    }
  })
}

async function hostPresence(payload: HostPresenceSnapshot) {
  await update(() => {
    for (const listener of socketClient.listeners(
      EVENTS.MANAGER.HOST_PRESENCE,
    )) {
      listener(payload)
    }
  })
}

const A = "fixture-room-A"
const B = "fixture-room-B"
const C = "fixture-room-C"

async function run() {
  const privateA = envelope({
    gameId: A,
    epoch: 9,
    seq: 90,
    marker: "manager-only-fixture",
  })
  const publicB = envelope({ gameId: B, epoch: 1, seq: 1 })

  await mount({ manager: false, roomId: B }, { stored: privateA })
  checkView("Player awaiting B does not inherit cached manager A", null)
  await state(publicB)
  checkView(
    "Player B accepts its first lower-epoch envelope despite cached manager A",
    publicB,
  )

  await mount({ manager: false, roomId: B })
  const currentB = envelope({ gameId: B, epoch: 2, seq: 10 })
  await state(currentB)
  checkView("Player accepts current room B", currentB)
  await state(
    envelope({
      gameId: A,
      epoch: 99,
      seq: 900,
      marker: "foreign-room-fixture",
    }),
  )
  checkView(
    "Foreign high-epoch A cannot overwrite B at hook or consumers",
    currentB,
  )

  await mount({ manager: false, roomId: B })
  await state(currentB)
  await state(envelope({ gameId: B, epoch: 2, seq: 9 }))
  checkView("Same-room lower sequence is ignored", currentB)
  await state(
    envelope({
      gameId: B,
      epoch: 2,
      seq: 10,
      marker: "duplicate-mutation-fixture",
    }),
  )
  checkView("Same-room duplicate sequence is ignored", currentB)
  await state(envelope({ gameId: B, epoch: 1, seq: 9999 }))
  checkView(
    "Same-room older epoch is ignored even with higher sequence",
    currentB,
  )
  const nextB = envelope({ gameId: B, epoch: 2, seq: 11 })
  await state(nextB)
  checkView("Same-room new sequence is accepted", nextB)
  const replayB = envelope({ gameId: B, epoch: 3, seq: 0 })
  await state(replayB)
  checkView("Same-room new epoch is accepted with reset sequence", replayB)

  const managerB = envelope({
    gameId: B,
    epoch: 4,
    seq: 30,
    marker: "manager-only-fixture",
  })
  await mount({ manager: true, roomId: B }, { stored: managerB })
  checkView("Manager retains its current-room store authority", managerB)
  await state(envelope({ gameId: B, epoch: 4, seq: 29 }))
  checkView(
    "Manager ignores local envelope older than its current-room store",
    managerB,
  )
  const managerNextB = envelope({
    gameId: B,
    epoch: 4,
    seq: 31,
    marker: "manager-only-fixture",
  })
  await state(managerNextB)
  checkView("Manager accepts newer local envelope in its room", managerNextB)
  const managerStoreNextB = envelope({
    gameId: B,
    epoch: 4,
    seq: 32,
    marker: "manager-only-fixture",
  })
  await update(() => {
    useManagerStore
      .getState()
      .updateManager({ extensionState: managerStoreNextB })
  })
  checkView(
    "Manager accepts newer current-room store updates",
    managerStoreNextB,
  )

  await mount({ manager: true, roomId: B }, { stored: privateA })
  checkView("Manager entering B does not inherit cached manager A", null)
  await state(publicB)
  checkView(
    "Manager entering B accepts its first lower-epoch envelope",
    publicB,
  )
  await state(envelope({ gameId: A, epoch: 99, seq: 999 }))
  checkView("Manager in B ignores foreign A envelope", publicB)

  await mount({ manager: true, roomId: B }, { stored: managerB })
  await state(managerNextB)
  await render({ manager: false, roomId: B })
  checkView(
    "Role change to player clears previously accepted manager snapshot",
    null,
  )
  const publicRoleB = envelope({ gameId: B, epoch: 4, seq: 31 })
  await state(publicRoleB)
  checkView(
    "Player accepts public same-room snapshot independently of manager cache",
    publicRoleB,
  )

  await render({ manager: false, roomId: C })
  checkView("Room change clears previously accepted room B snapshot", null)
  await state(envelope({ gameId: B, epoch: 99, seq: 999 }))
  checkView("Room C ignores delayed room B envelope", null)
  const publicC = envelope({ gameId: C, epoch: 0, seq: 0 })
  await state(publicC)
  checkView(
    "Room C accepts its first envelope with reset epoch and sequence",
    publicC,
  )

  await mount({ manager: false })
  await state(publicB)
  checkView("Missing room identity admits no envelope", null)

  await mount({ manager: undefined, roomId: B }, { stored: privateA })
  await state(publicB)
  checkView(
    "Public spectator-like connection does not use manager cache",
    publicB,
  )

  await mount(
    { manager: true, roomId: B },
    { stored: managerB, roster: presence(B, 10) },
  )
  await hostPresence(presence(A, 99))
  check(
    "Foreign host presence is ignored",
    useManagerStore.getState().hostPresence,
    presence(B, 10),
  )
  await hostPresence(presence(B, 11))
  check(
    "Matching host presence is accepted",
    useManagerStore.getState().hostPresence,
    presence(B, 11),
  )

  await mount({ manager: true, roomId: A }, { holdRoster: true })
  await update(() => {
    useManagerStore.getState().updateManager({ gameId: B, hostPresence: null })
  })
  await render({ manager: true, roomId: B })
  await update(() => {
    resolveRoster(B, 20)
  })
  check(
    "Current-room roster request is accepted",
    useManagerStore.getState().hostPresence,
    presence(B, 20),
  )
  await update(() => {
    resolveRoster(A, 19)
  })
  check(
    "Late previous-room roster response cannot overwrite current room",
    useManagerStore.getState().hostPresence,
    presence(B, 20),
  )
}

async function main() {
  try {
    await run()
  } catch (error: unknown) {
    const message =
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    check("Fixture completed without an exception", message, null)
  } finally {
    await update(() => {
      root?.unmount()
    })
    const remainingStateListeners = socketClient.listeners(
      EXTENSION_EVENTS.STATE,
    ).length
    const remainingPresenceListeners = socketClient.listeners(
      EVENTS.MANAGER.HOST_PRESENCE,
    ).length
    check("Real socket stays disconnected", socketClient.connected, false)
    check("State subscriptions are cleaned up", remainingStateListeners, 0)
    check(
      "Presence subscriptions are cleaned up",
      remainingPresenceListeners,
      0,
    )
    window.reconnectScopeReport = {
      status: checks.every((entry) => entry.passed) ? "PASS" : "FAIL",
      checks,
      socketConnected: socketClient.connected,
      remainingStateListeners,
      remainingPresenceListeners,
      fetches,
    }
  }
}

void main()
