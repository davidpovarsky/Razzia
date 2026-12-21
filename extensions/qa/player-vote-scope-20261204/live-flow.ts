import type { Socket as ClientSocket } from "socket.io-client"
import type {
  AnswerSubmissionAck,
  ClientToServerEvents,
  ExtensionCommandAck,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { chromium, expect as baseExpect } from "@playwright/test"
import { EVENTS } from "@razzia/common/constants"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  lobbyPresentationSchema,
  type ExtensionCommand,
  type ExtensionStateEnvelope,
} from "../../../extensions/src/core"
import { createGame } from "../../../packages/e2e/utils/manager"
import { joinGame } from "../../../packages/e2e/utils/player"
import { t } from "../../../packages/e2e/utils/i18n"

type ObservedEvent =
  | typeof EVENTS.EXTENSIONS.STATE
  | typeof EVENTS.GAME.STATUS
  | typeof EVENTS.GAME.UPDATE_QUESTION
  | typeof EVENTS.MANAGER.STATUS_UPDATE
  | typeof EVENTS.GAME.PLAYER_ANSWER
  | typeof EVENTS.MANAGER.SUCCESS_RECONNECT
  | typeof EVENTS.PLAYER.SUCCESS_RECONNECT

// The wire observer records only the existing whitelist. Extension envelopes
// use the native schema type rather than the legacy socket map's open payload.
type ObservedData<Event extends ObservedEvent> =
  Event extends typeof EVENTS.EXTENSIONS.STATE
    ? FixtureEnvelope
    : Parameters<ServerToClientEvents[Event]>[0]
type Observation = {
  [Event in ObservedEvent]: {
    event: Event
    data: ObservedData<Event>
    at: number
  }
}[ObservedEvent]
type ObservedPacket = {
  [Event in ObservedEvent]: [event: Event, data: ObservedData<Event>]
}[ObservedEvent]
interface ResultObservation {
  event: typeof EVENTS.GAME.STATUS
  data: {
    name: typeof STATUS.SHOW_RESULT
    data: StatusDataMap[typeof STATUS.SHOW_RESULT]
  }
  at: number
}
// Polling must retain the original missing-data guards while a snapshot arrives.
interface PendingObservation<Event extends ObservedEvent> {
  data?: Partial<ObservedData<Event>>
}
type NativeSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>
type AnswerPayload = Parameters<
  ClientToServerEvents[typeof EVENTS.PLAYER.SELECTED_ANSWER]
>[0]

// The existing fixture intercepts Socket.IO 4.8.4's mutable emission boundary.
// Payloads crossing this deliberately generic boundary are narrowed per event.
interface InspectableSocket {
  connected: NativeSocket["connected"]
  connect(): InspectableSocket
  disconnect(): InspectableSocket
  emit: (
    this: InspectableSocket,
    event: string,
    ...args: unknown[]
  ) => InspectableSocket
  sendBuffer: Array<
    Omit<NativeSocket["sendBuffer"][number], "data"> & { data?: unknown[] }
  >
  flags: {
    compress?: boolean
    volatile?: boolean
    timeout?: number
    fromQueue?: boolean
  }
}

type FixtureEnvelope = ExtensionStateEnvelope
interface CommandObservation {
  command: ExtensionCommand | AnswerPayload
  at: number
  ackId?: string
  ack?: ExtensionCommandAck | AnswerSubmissionAck
  ackAt?: number
}
type VoteAckArgs =
  | [result: AnswerSubmissionAck]
  | [error: Error | null, result?: AnswerSubmissionAck]
type VoteAckCallback = (...received: VoteAckArgs) => void
type CapturedAnswerResult =
  | AnswerSubmissionAck
  | (Error & { accepted?: never; reason?: never })
  | null
  | undefined
interface VoteCapture {
  payload: AnswerPayload
  userAck?: VoteAckCallback
  result: CapturedAnswerResult
  ackArgs?: VoteAckArgs
}
interface HeldVote extends VoteCapture {
  event: string
  transportFlags: InspectableSocket["flags"]
}
interface SubmissionSound {
  name: string
  identity?: string
}
interface VoteFault {
  mode: "normal" | "hold-packet" | "hold-ack"
  packets: HeldVote[]
  acknowledgements: Array<VoteCapture | undefined>
  sfx: SubmissionSound[]
  voteEvent: string
  releasePacket(index: number): void
  releaseAck(index: number): void
}
interface VoteDetails {
  __socket: InspectableSocket
  __qaVoteFault: VoteFault
}

// This browser-realm boundary includes fixture-owned fields beyond the unrelated
// tds-browser Window socket observer. The transport and wire payloads remain typed.
type VoteWindow = Window & VoteDetails

function requireObserved<Value>(
  value: Value | null | undefined,
  message: string,
): Value {
  assert(value !== null && value !== undefined, message)

  return value
}

const baseURL = "http://127.0.0.1:33751"
// The unaccelerated native start sequence exceeds Playwright's default 5 s matcher budget.
const expect = baseExpect.configure({ timeout: 20000 })
const root = path.resolve(import.meta.dirname, "../../..")
const baseline = process.env.TADAZZ_QA_BASELINE === "1"

if (baseline) {
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
    "b972ffb3c8dec9fa17b3ebdcb552b32ce4237e8a",
    "Baseline labeling requires its recorded source parent",
  )
  execFileSync(
    "git",
    [
      "diff",
      "--exit-code",
      "--",
      "packages/common/src/validators/socket.ts",
      "packages/socket/src/handlers/game.ts",
      "packages/socket/src/services/game/index.ts",
      "packages/web/src/features/game/components/states/Answers.tsx",
      "packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx",
    ],
    { cwd: root, stdio: "pipe" },
  )
}

const themeId = process.env.TADAZZ_QA_THEME ?? "tadazz-classic"
assert(["tadazz-classic", "razzia-original"].includes(themeId))
const out = path.join(
  root,
  ".wave-player-vote-evidence",
  baseline ? "before" : "after",
  themeId,
)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const contexts = await Promise.all([
  browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } }),
  browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
  browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } }),
])
const [host, player, display] = await Promise.all(
  contexts.map((context) => context.newPage()),
)
for (const page of [host, player, display]) {
  page.setDefaultTimeout(20000)
  // The first development-page load may compile new Vite modules; gameplay assertions remain 20 s.
  page.setDefaultNavigationTimeout(60000)
}
const errors: string[] = []
const checks: Array<{ name: string; passed: boolean; detail?: unknown }> = []
const observations: Record<string, Observation[]> = {
  host: [],
  player: [],
  display: [],
}
const commands: CommandObservation[] = []
const connectionCounts = { host: 0, player: 0, display: 0 }
for (const [role, page] of [
  ["host", host],
  ["player", player],
  ["display", display],
] as const) {
  page.on("pageerror", (error) => errors.push(`${role}: ${error.message}`))
  const connections = new Map<string, Map<string, (typeof commands)[number]>>()
  const pendingFor = (url: string) => {
    const sid = new URL(url).searchParams.get("sid") ?? "initial-handshake"

    if (!connections.has(sid)) {
      connections.set(sid, new Map())
    }

    return requireObserved(
      connections.get(sid),
      "Expected registered polling connection",
    )
  }
  const receive = (
    text: string,
    pending: Map<string, (typeof commands)[number]>,
  ) => {
    const start = text.indexOf("[")

    if (start < 0) {
      return
    }

    if (text.startsWith("43")) {
      const row = pending.get(text.slice(2, start))

      if (row) {
        ;[row.ack] = JSON.parse(text.slice(start)) as [
          ExtensionCommandAck | AnswerSubmissionAck,
        ]
        row.ackAt = Date.now()
      }

      return
    }

    if (!text.startsWith("42")) {
      return
    }

    const [event, data] = JSON.parse(text.slice(start)) as ObservedPacket

    if (
      [
        EVENTS.EXTENSIONS.STATE,
        EVENTS.GAME.STATUS,
        EVENTS.GAME.UPDATE_QUESTION,
        EVENTS.MANAGER.STATUS_UPDATE,
        EVENTS.GAME.PLAYER_ANSWER,
        EVENTS.MANAGER.SUCCESS_RECONNECT,
        EVENTS.PLAYER.SUCCESS_RECONNECT,
      ].includes(event)
    ) {
      observations[role].push({ event, data, at: Date.now() } as Observation)
    }
  }
  const send = (
    text: string,
    pending: Map<string, (typeof commands)[number]>,
  ) => {
    if (!text.startsWith("42")) {
      return
    }

    const start = text.indexOf("[")

    if (start < 0) {
      return
    }

    const [event, data] = JSON.parse(text.slice(start)) as [
      string,
      ExtensionCommand | AnswerPayload,
    ]

    if (!(
      (role === "host" && event === EVENTS.EXTENSIONS.COMMAND) ||
      (role === "player" && event === EVENTS.PLAYER.SELECTED_ANSWER)
    )) {
      return
    }

    const ackId = text.slice(2, start)
    const row = { command: data, role, event, at: Date.now(), ackId }
    commands.push(row)

    if (ackId) {
      pending.set(ackId, row)
    }
  }
  // Native Socket.IO begins with HTTP polling; reconnect snapshots can precede its WebSocket upgrade.
  // Parse only whitelisted game events. Authentication packets are never recorded.
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (
      url.pathname.replace(/\/$/u, "") !== "/ws" ||
      url.searchParams.get("transport") !== "polling" ||
      request.method() !== "POST"
    ) {
      return
    }

    for (const packet of (request.postData() ?? "").split("\x1e")) {
      send(packet, pendingFor(request.url()))
    }
  })
  page.on("response", (response) => {
    const url = new URL(response.url())

    if (
      url.pathname.replace(/\/$/u, "") !== "/ws" ||
      url.searchParams.get("transport") !== "polling" ||
      response.request().method() !== "GET"
    ) {
      return
    }

    void response
      .text()
      .then((body) => {
        for (const packet of body.split("\x1e")) {
          receive(packet, pendingFor(response.url()))
        }
      })
      // An intentionally disconnected long poll may not have a response body.
      .catch(() => undefined)
  })
  page.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname.replace(/\/$/u, "") !== "/ws") {
      return
    }

    connectionCounts[role] += 1
    const pending = pendingFor(socket.url())
    socket.on("framesent", ({ payload }) => {
      send(String(payload), pending)
    })
    socket.on("framereceived", ({ payload }) => {
      receive(String(payload), pending)
    })
  })
}
const latest = <Event extends ObservedEvent>(role: string, event: Event) =>
  observations[role].filter((row) => row.event === event).at(-1) as
    Extract<Observation, { event: Event }> | undefined
const state = () => latest("host", EVENTS.EXTENSIONS.STATE)?.data
const playerResult = () =>
  observations.player
    .filter(
      (row) =>
        row.event === EVENTS.GAME.STATUS &&
        row.data.name === STATUS.SHOW_RESULT,
    )
    .at(-1) as ResultObservation | undefined
const pass = (name: string, detail?: unknown) => {
  checks.push({ name, passed: true, detail })
  console.log("PASS", name)
}
const _double = async (key: string) => {
  await host.keyboard.press(key)
  await host.keyboard.press(key)
}
const shell = host.getByTestId("tadazz-show")
const _focusStage = async () => {
  await shell.evaluate((node: HTMLElement) => {
    node.tabIndex = -1
    node.focus()
  })
}
const next = async () => {
  const btn = host.getByTestId("host-next-screen-btn")
  await expect(btn).toBeEnabled()
  await btn.click()
}
let failure: string | null = null
let gameId = ""
const _earlierInputTrace: unknown[] = []

try {
  const ids = [randomUUID(), randomUUID()]
  const title = `Owned vote-scope QA ${themeId} ${randomUUID()}`
  const quizz = {
    subject: title,
    gameMode: "quiz" as const,
    questions: ids.map((_, index) => ({
      type: "single" as const,
      question: `Question ${index + 1}: select the first answer`,
      answers: index === 0 ? ["One", "Two"] : ["Three", "Four"],
      solutions: [0],
      cooldown: 3,
      time: 120,
    })),
  }
  const extras = createDefaultQuizExtrasV2(
    "draft",
    ids,
    computeCanonicalBaseDigest(quizz),
  )
  extras.defaults.showTheme = { id: themeId, version: "1.0.0", overrides: {} }
  extras.defaults.advanceMode = "manual"
  extras.defaults.lobby = {
    ...lobbyPresentationSchema.parse({
      joinMode: "web-only",
      showQr: true,
      showPin: true,
    }),
    showRoster: false,
  }
  extras.timeline = ids.map((questionId) => ({
    id: randomUUID(),
    kind: "question" as const,
    questionId,
  }))
  const auth = await host.request.post("/api/auth/manager", {
    data: { password: "e2e-password" },
  })
  assert.equal(auth.status(), 200)
  const { token } = (await auth.json()) as { token: string }
  const save = await host.request.post("/api/extensions/quizzes", {
    headers: { Authorization: `Bearer ${token}` },
    data: { quizz, extras },
  })
  assert.equal(save.ok(), true, await save.text())
  const pin = await createGame(host, title)
  ;[, gameId] = requireObserved(
    /manager\/([^/?#]+)/u.exec(host.url()),
    "Expected created manager room URL",
  )
  await host.getByRole("button", { name: "Game settings", exact: true }).click()
  const settings = host.getByRole("dialog")
  const completion = settings.getByTestId("settings-end-on-all-answered")

  if ((await completion.getAttribute("aria-checked")) === "true") {
    await completion.click()
  }

  const auto = settings.getByRole("switch", {
    name: t("game:settings.autoAdvance.label"),
    exact: true,
  })

  if ((await auto.getAttribute("aria-checked")) === "true") {
    await auto.click()
  }

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(settings).toBeHidden()
  await joinGame(player, pin, "Owned scoped voter")
  await display.goto(`/display/${gameId}`)
  await host.locator('[data-presentation-action="next"]').click()
  const firstButton = player.getByRole("button", {
    name: "1 One",
    exact: true,
  })
  const secondButton = player.getByRole("button", {
    name: "1 Three",
    exact: true,
  })
  await expect(firstButton).toBeEnabled()
  await player.evaluate((voteEvent) => {
    const win = window as unknown as VoteWindow,
      socket = win.__socket as InspectableSocket | undefined

    if (!socket?.connected) {
      throw new Error("Native player Socket.IO transport is not connected")
    }

    const original = socket.emit
    const fault: Omit<VoteFault, "releasePacket" | "releaseAck"> &
      Partial<Pick<VoteFault, "releasePacket" | "releaseAck">> = {
      mode: "normal",
      packets: [],
      acknowledgements: [],
      sfx: [],
      voteEvent,
    }
    socket.emit = function interceptVoteEmit(
      event: string,
      ...args: unknown[]
    ) {
      if (event !== voteEvent || fault.mode === "normal") {
        return original.apply(socket, [event, ...args])
      }

      const { mode } = fault
      fault.mode = "normal"
      const userAck =
        typeof args.at(-1) === "function"
          ? (args.at(-1) as VoteAckCallback)
          : undefined
      const transportFlags = { ...socket.flags }
      socket.flags = {}

      if (mode === "hold-packet") {
        fault.packets.push({
          event,
          payload: args[0] as AnswerPayload,
          userAck,
          transportFlags,
          result: undefined,
        })

        return socket
      }

      const entry: VoteCapture = {
        payload: args[0] as AnswerPayload,
        userAck,
        result: undefined,
      }
      fault.acknowledgements.push(entry)
      socket.flags = transportFlags

      return original.call(
        socket,
        event,
        args[0],
        (...received: VoteAckArgs) => {
          entry.ackArgs = received
          entry.result = received.length > 1 ? received[1] : received[0]
        },
      )
    }
    fault.releasePacket = (index: number) => {
      const entry = fault.packets[index]
      socket.flags = entry.transportFlags
      original.call(
        socket,
        entry.event,
        entry.payload,
        (...received: VoteAckArgs) => {
          entry.result = received.length > 1 ? received[1] : received[0]
          entry.userAck?.(...received)
        },
      )
    }
    fault.releaseAck = (index: number) => {
      const entry = fault.acknowledgements[index]

      if (!entry?.result) {
        throw new Error("No authoritative ACK captured")
      }

      if (!entry.ackArgs) {
        throw new Error("No authoritative ACK arguments captured")
      }

      entry.userAck?.(...entry.ackArgs)
    }
    window.addEventListener("tadazz:sfx", (event: Event) => {
      const { detail } = event as CustomEvent<SubmissionSound | undefined>

      if (detail?.name === "answer-submitted") {
        fault.sfx.push({ name: detail.name, identity: detail.identity })
      }
    })
    win.__qaVoteFault = fault as VoteFault
  }, EVENTS.PLAYER.SELECTED_ANSWER)
  pass(
    "native authenticated manager, browser player and independent display reach real voting",
    { themeId, gameId, syntheticOnly: true },
  )

  const check = (name: string, passed: boolean, detail?: unknown) => {
    checks.push({ name, passed, detail })
    console.log(passed ? "PASS" : "FAIL", name, JSON.stringify(detail ?? {}))
  }
  const end = async () => {
    await expect(host.getByTestId("host-end-timer-btn")).toBeEnabled()
    await host.getByTestId("host-end-timer-btn").click()
    await expect.poll(() => state()?.phase).toBe("responses")
  }
  const reopen = async () => {
    const oldEpoch = requireObserved(
      state(),
      "Expected authoritative room state",
    ).epoch
    await host.getByTestId("host-previous-screen-btn").click()
    const confirm = host.getByTestId("confirm-reopen-question-btn")
    await expect(confirm).toBeVisible()
    await confirm.click()
    await expect.poll(() => state()?.epoch).toBeGreaterThan(oldEpoch)
    await expect(secondButton).toBeEnabled()

    return {
      oldEpoch,
      newEpoch: requireObserved(state(), "Expected authoritative room state")
        .epoch,
    }
  }

  // Hold the genuine first question's payload, then deliver it over the same actual socket in Q2.
  const oldQuestion = {
    epoch: requireObserved(state(), "Expected authoritative room state").epoch,
    questionId: requireObserved(state(), "Expected authoritative room state")
      .questionId,
  }
  await player.evaluate(() => {
    ;(window as unknown as VoteWindow).__qaVoteFault.mode = "hold-packet"
  })
  await firstButton.click()
  await expect
    .poll(() =>
      player.evaluate(
        () => (window as unknown as VoteWindow).__qaVoteFault.packets.length,
      ),
    )
    .toBe(1)
  await end()
  await next()
  await expect(secondButton).toBeEnabled()
  await expect.poll(() => state()?.questionId).toBe(ids[1])
  await expect.poll(() => state()?.phase).toBe("question")
  const newQuestion = {
    epoch: requireObserved(state(), "Expected authoritative room state").epoch,
    questionId: requireObserved(state(), "Expected authoritative room state")
      .questionId,
  }
  assert.notEqual(newQuestion.questionId, oldQuestion.questionId)
  await player.evaluate(() =>
    (window as unknown as VoteWindow).__qaVoteFault.releasePacket(0),
  )
  await expect
    .poll(() =>
      player.evaluate(
        () =>
          (window as unknown as VoteWindow).__qaVoteFault.packets[0].result !==
          undefined,
      ),
    )
    .toBe(true)
  const delayedPacket = await player.evaluate(() => {
    const [row] = (window as unknown as VoteWindow).__qaVoteFault.packets

    if (!row.result) {
      throw new Error("Expected delayed packet response")
    }

    return { payload: row.payload, result: row.result }
  })
  check(
    "a genuine delayed Q1 payload cannot be accepted as a Q2 answer",
    delayedPacket.result.accepted === false &&
      (["stale_epoch", "stale_question"] as Array<string | undefined>).includes(
        delayedPacket.result.reason,
      ),
    { oldQuestion, newQuestion, ...delayedPacket },
  )
  await player.screenshot({
    path: path.join(out, "after-delayed-question-packet.png"),
  })
  await end()
  await reopen()

  // Exercise the real Socket.IO disconnected send buffer through an ordinary answer click.
  await player.evaluate(() =>
    (window as unknown as VoteWindow).__socket.disconnect(),
  )
  const offlineEnabled = await secondButton.isEnabled()

  if (offlineEnabled) {
    await secondButton.click()
  }

  const bufferedVotes = await player.evaluate(
    (event) =>
      (window as unknown as VoteWindow).__socket.sendBuffer.filter(
        (packet) => packet.data?.[0] === event,
      ).length,
    EVENTS.PLAYER.SELECTED_ANSWER,
  )
  check(
    "an offline browser answer never enters the Socket.IO send buffer",
    bufferedVotes === 0,
    { bufferedVotes, answerEnabledWhileOffline: offlineEnabled },
  )
  await player.screenshot({
    path: path.join(out, "offline-answer-control.png"),
  })
  const reconnectCount = connectionCounts.player
  await player.evaluate(() =>
    (window as unknown as VoteWindow).__socket.connect(),
  )
  await expect
    .poll(() => connectionCounts.player)
    .toBeGreaterThan(reconnectCount)
  await expect
    .poll(
      () =>
        (
          latest("player", EVENTS.PLAYER.SUCCESS_RECONNECT) as
            | PendingObservation<typeof EVENTS.PLAYER.SUCCESS_RECONNECT>
            | undefined
        )?.data?.gameId,
    )
    .toBe(gameId)
  await end()
  await reopen()

  // Let the engine accept a vote, hold only its actual ACK, then reopen under a new epoch.
  const ackEpoch = requireObserved(
    state(),
    "Expected authoritative room state",
  ).epoch
  await player.evaluate(() => {
    ;(window as unknown as VoteWindow).__qaVoteFault.mode = "hold-ack"
  })
  await secondButton.click()
  await expect
    .poll(() =>
      player.evaluate(
        () =>
          (window as unknown as VoteWindow).__qaVoteFault.acknowledgements[0]
            ?.result?.accepted,
      ),
    )
    .toBe(true)
  await end()
  const reopened = await reopen()
  const sfxBefore = await player.evaluate(
    () => (window as unknown as VoteWindow).__qaVoteFault.sfx.length,
  )
  await player.evaluate(() =>
    (window as unknown as VoteWindow).__qaVoteFault.releaseAck(0),
  )
  await player.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
  const enabledAfterOldAck = await secondButton.isEnabled()
  const sfxAfter = await player.evaluate(
    () => (window as unknown as VoteWindow).__qaVoteFault.sfx.length,
  )
  check(
    "a delayed successful ACK cannot lock or select an answer in a reopened question",
    enabledAfterOldAck,
    { ackEpoch, reopened, enabledAfterOldAck },
  )
  check(
    "a delayed successful ACK cannot emit a submission sound for an expired epoch",
    sfxAfter === sfxBefore,
    { sfxBefore, sfxAfter },
  )
  await player.screenshot({
    path: path.join(out, "after-delayed-ack-new-epoch.png"),
  })

  if (!enabledAfterOldAck) {
    await player.reload()
  }

  await expect(secondButton).toBeEnabled()

  if (!baseline) {
    // The real control must recover from a missing ACK; no automatic resend is permitted.
    const heldIndex = await player.evaluate(
      () => (window as unknown as VoteWindow).__qaVoteFault.packets.length,
    )
    await player.evaluate(() => {
      ;(window as unknown as VoteWindow).__qaVoteFault.mode = "hold-packet"
    })
    const began = Date.now()
    await secondButton.click()
    await expect(secondButton).toBeDisabled()
    await expect(secondButton).toBeEnabled()
    const elapsedMs = Date.now() - began
    const packetsAfterTimeout = await player.evaluate(
      () => (window as unknown as VoteWindow).__qaVoteFault.packets.length,
    )
    check(
      "a missing ACK releases the real input after its bound without replaying the answer",
      elapsedMs >= 2800 &&
        elapsedMs < 10000 &&
        packetsAfterTimeout === heldIndex + 1,
      { elapsedMs, packetsAfterTimeout },
    )
    await end()
    await reopen()
    await player.evaluate(
      (index) =>
        (window as unknown as VoteWindow).__qaVoteFault.releasePacket(index),
      heldIndex,
    )
    await expect
      .poll(() =>
        player.evaluate(
          (index) =>
            (window as unknown as VoteWindow).__qaVoteFault.packets[index]
              .result !== undefined,
          heldIndex,
        ),
      )
      .toBe(true)
    const lateTimedOut = await player.evaluate((index) => {
      const { result } = (window as unknown as VoteWindow).__qaVoteFault
        .packets[index]

      if (!result) {
        throw new Error("Expected expired attempt response")
      }

      return result
    }, heldIndex)
    check(
      "an expired attempt cannot become a new vote after reopening the same question",
      lateTimedOut.accepted === false && lateTimedOut.reason === "stale_epoch",
      lateTimedOut,
    )
  }

  const currentSfxBefore = await player.evaluate(
    () =>
      (window as unknown as Window & Partial<VoteDetails>).__qaVoteFault?.sfx
        .length ?? 0,
  )
  await secondButton.click()
  await expect
    .poll(() => latest("host", EVENTS.GAME.PLAYER_ANSWER)?.data)
    .toBe(1)

  if (!baseline) {
    await expect
      .poll(() =>
        player.evaluate(
          () => (window as unknown as VoteWindow).__qaVoteFault.sfx.length,
        ),
      )
      .toBe(currentSfxBefore + 1)
    check(
      "the current accepted vote still emits exactly one native submission sound",
      true,
      { currentSfxBefore, currentSfxAfter: currentSfxBefore + 1 },
    )
  }

  const priorResults = observations.player.filter(
    (row) =>
      row.event === EVENTS.GAME.STATUS && row.data.name === STATUS.SHOW_RESULT,
  ).length
  await end()
  await expect
    .poll(
      () =>
        observations.player.filter(
          (row) =>
            row.event === EVENTS.GAME.STATUS &&
            row.data.name === STATUS.SHOW_RESULT,
        ).length,
    )
    .toBe(priorResults + 1)
  await expect
    .poll(
      () =>
        ((
          playerResult() as
            | {
                data?: {
                  data?: Partial<StatusDataMap[typeof STATUS.SHOW_RESULT]>
                }
              }
            | undefined
        )?.data?.data?.points ?? 0) > 0,
    )
    .toBe(true)
  const result = requireObserved(
    playerResult(),
    "Expected observed player result",
  ).data.data
  check(
    "a deliberate current-epoch answer still earns one score after the fault scenarios",
    result.myPoints === result.points && result.points > 0,
    result,
  )
  assert.equal(errors.length, 0, JSON.stringify(errors))
} catch (error) {
  failure =
    error instanceof Error ? (error.stack ?? error.message) : String(error)
  console.error(failure)
  await host
    .screenshot({ path: path.join(out, "failure-host.png") })
    .catch(() => undefined)
  await player
    .screenshot({ path: path.join(out, "failure-player.png") })
    .catch(() => undefined)
  fs.writeFileSync(
    path.join(out, "failure-player-dom.txt"),
    await player
      .locator("body")
      .innerText()
      .catch(() => "unavailable"),
  )
} finally {
  const sourceFiles = [
    "packages/common/src/validators/socket.ts",
    "packages/socket/src/handlers/game.ts",
    "packages/socket/src/services/game/index.ts",
    "packages/web/src/features/game/components/states/Answers.tsx",
    "packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx",
    "packages/web/src/features/game/components/player-answer-channel.ts",
    "packages/web/src/features/game/components/player-answer-transport.ts",
    "packages/web/src/features/game/components/use-player-answer.ts",
    "packages/web/src/features/game/components/player-answer-provider.tsx",
    "packages/web/src/features/game/components/GameWrapper.tsx",
  ].filter((file) => fs.existsSync(path.join(root, file)))
  const receipt = {
    status:
      failure ||
      checks.some((check) => !check.passed) ||
      checks.length !== (baseline ? 6 : 9)
        ? "failed"
        : "passed",
    baseline,
    themeId,
    harnessSha256: createHash("sha256")
      .update(fs.readFileSync(import.meta.filename))
      .digest("hex"),
    head: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
    browser: browser.version(),
    sourceHashes: Object.fromEntries(
      sourceFiles.map((file) => [
        file,
        createHash("sha256")
          .update(fs.readFileSync(path.join(root, file)))
          .digest("hex"),
      ]),
    ),
    checks,
    errors,
    failure,
    commands,
    connectionCounts,
    gameId,
    loopbackOnly: true,
    productionAcceptance: false,
    scope:
      "Original web/socket gameplay with QA-only delay of genuine vote/ACK and actual Socket.IO disconnect; synthetic accounts and game only",
  }
  fs.writeFileSync(
    path.join(out, "receipt.json"),
    JSON.stringify(receipt, null, 2),
  )
  fs.writeFileSync(
    path.join(out, "wire-observations.json"),
    JSON.stringify(observations, null, 2),
  )
  await browser.close()
  console.log(
    JSON.stringify({
      status: receipt.status,
      checks: checks.length,
      failure,
      errors,
    }),
  )

  if (receipt.status !== "passed") {
    process.exitCode = 1
  }
}
