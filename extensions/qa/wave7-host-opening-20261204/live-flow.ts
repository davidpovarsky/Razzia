import type { Socket as ClientSocket } from "socket.io-client"
import type {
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
  type ActiveSceneData,
  type PlatformOpeningSnapshot,
  type SceneConfig,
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

interface FixtureEnvelope extends Omit<ExtensionStateEnvelope, "extras"> {
  extras: {
    currentScene?:
      | (SceneConfig & {
          preset?: Extract<SceneConfig, { kind: "animation" }>["preset"]
        })
      | null
    presentationLaunch: PlatformOpeningSnapshot
    activeTimelineStep: { stepIndex: number }
    activeSceneData?: ActiveSceneData
  }
}
type PendingEnvelope = Partial<Omit<FixtureEnvelope, "extras">> & {
  extras?: Omit<FixtureEnvelope["extras"], "activeSceneData"> & {
    activeSceneData?: Omit<ActiveSceneData, "leaderboard"> & {
      leaderboard?: Partial<NonNullable<ActiveSceneData["leaderboard"]>>
    }
  }
}
interface CommandObservation {
  command: ExtensionCommand
  at: number
  ackId?: string
  ack?: ExtensionCommandAck
  ackAt?: number
}
interface HostKeyTrace {
  key: string
  now: number
  stamp: number
  target?: string
  testId?: string
  active?: string
  modal: boolean
}
interface JumpAdmission {
  elapsedMs: number
  primary?: boolean
  previous?: boolean
  jump?: boolean
}
interface HostDetails {
  __socket: InspectableSocket
  __qaHostKeys: HostKeyTrace[]
  __qaRestoreJumpEmit?: () => void
  __qaHeldJumpAck?: () => void
  __qaJumpSentAt: number
  __qaJumpAdmission: JumpAdmission
}

// This browser-realm boundary includes fixture-owned fields beyond the unrelated
// tds-browser Window socket observer. The transport and wire payloads remain typed.
type HostWindow = Window & HostDetails

function requireObserved<Value>(
  value: Value | null | undefined,
  message: string,
): Value {
  assert(value !== null && value !== undefined, message)

  return value
}

const baseURL = "http://127.0.0.1:33761"
// The unaccelerated native start sequence exceeds Playwright's default 5 s matcher budget.
const expect = baseExpect.configure({ timeout: 20000 })
const root = path.resolve(import.meta.dirname, "../../..")
const out = path.join(root, ".wave-evidence/wave7-native-attempt5/live-flow")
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
        ;[row.ack] = JSON.parse(text.slice(start)) as [ExtensionCommandAck]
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
    if (role !== "host" || !text.startsWith("42")) {
      return
    }

    const start = text.indexOf("[")

    if (start < 0) {
      return
    }

    const [event, data] = JSON.parse(text.slice(start)) as [
      string,
      ExtensionCommand,
    ]

    if (event !== EVENTS.EXTENSIONS.COMMAND) {
      return
    }

    const ackId = text.slice(2, start)
    const row = { command: data, at: Date.now(), ackId }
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
const double = async (key: string) => {
  await host.keyboard.press(key)
  await host.keyboard.press(key)
}
const shell = host.getByTestId("tadazz-show")
const focusStage = async () => {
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
const earlierInputTrace: unknown[] = []

try {
  const ids = [randomUUID(), randomUUID()]
  const title = `Owned ACK two-round QA ${randomUUID()}`
  const quizz = {
    subject: title,
    gameMode: "quiz" as const,
    questions: ids.map((_, index) => ({
      type: "single" as const,
      question: `Round ${index + 1}: choose One`,
      answers: ["One", "Two"],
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
  extras.defaults.showTheme = {
    id: "tadazz-classic",
    version: "1.0.0",
    overrides: {},
  }
  extras.defaults.advanceMode = "manual"
  extras.defaults.lobby = {
    ...lobbyPresentationSchema.parse({
      joinMode: "web-only",
      showQr: true,
      showPin: true,
    }),
    showRoster: false,
  }
  const round = (preset: "round-one" | "round-two", number: number) => {
    const id = randomUUID()
    extras.scenes[id] = {
      id,
      kind: "animation",
      preset,
      round: number,
      advance: "manual",
      durationMs: 10000,
    }

    return { id: randomUUID(), kind: "animation" as const, sceneId: id }
  }
  const final = randomUUID()
  extras.scenes[final] = {
    id: final,
    kind: "leaderboard",
    title: "Owned QA final scores",
    advance: "manual",
    durationMs: 5000,
  }
  extras.timeline = [
    round("round-one", 1),
    { id: randomUUID(), kind: "question", questionId: ids[0] },
    round("round-two", 2),
    { id: randomUUID(), kind: "question", questionId: ids[1] },
    { id: randomUUID(), kind: "leaderboard", sceneId: final },
  ]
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
  // A cold native Vite page can mount its login form after the shared helper's 2s probe.
  // Explicitly await either normal authenticated navigation or the real password form.
  await host.goto("/manager")
  const passwordInput = host.getByPlaceholder(t("manager:passwordPlaceholder"))
  await expect
    .poll(
      async () =>
        host.url().includes("/manager/config") ||
        (await passwordInput.isVisible()),
      { timeout: 60000 },
    )
    .toBe(true)
  let loginPath = "existing authenticated redirect"

  if (!host.url().includes("/manager/config")) {
    await passwordInput.fill("e2e-password")
    await host
      .getByRole("button", { name: t("common:submit"), exact: true })
      .click()
    await expect(host).toHaveURL(/\/manager\/config$/u, { timeout: 60000 })
    loginPath = "real password form submission"
  }

  pass(
    "ordinary native manager authentication completes before quiz selection",
    { loginPath },
  )
  const pin = await createGame(host, title)
  await expect
    .poll(
      () =>
        commands.filter((row) => row.command.action === "NEXT_SCREEN").length,
    )
    .toBe(2)
  await expect
    .poll(() => commands.every((row) => row.ack?.success === true))
    .toBe(true)
  pass(
    "actual platform opening Start and Skip each receive a successful authoritative acknowledgement",
  )
  const emptyStartCount = commands.length
  await host.locator('[data-presentation-action="next"]').click()
  await expect.poll(() => commands.length).toBe(emptyStartCount + 1)
  await expect.poll(() => commands.at(-1)?.ack?.success).toBe(false)
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").phase,
    "lobby",
  )
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").extras
      .presentationLaunch.stage,
    "lobby",
  )
  await expect(host.getByTestId("host-command-feedback")).toBeVisible()
  pass(
    "empty native lobby rejects Start through its ACK without beginning the timeline",
  )
  const originalUrl = host.url()
  ;[, gameId] = requireObserved(
    /manager\/([^/?#]+)/u.exec(originalUrl),
    "Expected created manager room URL",
  )
  await host.evaluate(() => {
    const win = window as unknown as HostWindow
    win.__qaHostKeys = []
    window.addEventListener(
      "keydown",
      (event) => {
        if (
          !["ArrowRight", "ArrowLeft", " ", "Enter", "Escape", "r"].includes(
            event.key,
          )
        ) {
          return
        }

        const target = event.target as
          (Element & { dataset?: DOMStringMap }) | null
        win.__qaHostKeys.push({
          key: event.key,
          now: Date.now(),
          stamp: event.timeStamp,
          target: target?.tagName,
          testId: target?.dataset?.testid,
          active: document.activeElement?.tagName,
          modal: Boolean(
            document.querySelector(
              "[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']",
            ),
          ),
        })
      },
      { capture: true },
    )
  })
  await host.getByRole("button", { name: "Game settings", exact: true }).click()
  const settings = host.getByRole("dialog")
  const completion = settings.getByTestId("settings-end-on-all-answered")

  if ((await completion.getAttribute("aria-checked")) === "true") {
    await completion.click()
  }

  const autoSwitches = settings.getByRole("switch")
  const labels = await autoSwitches.evaluateAll((nodes) =>
    nodes.map((node) => ({
      id: node.id,
      label: node.getAttribute("aria-label"),
      checked: node.getAttribute("aria-checked"),
    })),
  )
  const autoByLabel = settings.getByRole("switch", {
    name: t("game:settings.autoAdvance.label"),
    exact: true,
  })

  if ((await autoByLabel.getAttribute("aria-checked")) === "true") {
    await autoByLabel.click()
  }

  await expect(autoByLabel).toHaveAttribute("aria-checked", "false")
  await expect(completion).toHaveAttribute("aria-checked", "false")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(settings).toBeHidden()
  await joinGame(player, pin, "Owned QA Voter")
  await display.goto(`/display/${gameId}`)
  await expect(display.getByText(pin, { exact: true }).first()).toBeVisible()
  pass(
    "ordinary manager login, native game creation, independent player and display join",
    { gameId, syntheticOnly: true, settingsSwitches: labels },
  )

  const lobbyStartAt = commands.length
  await host.locator('[data-presentation-action="next"]').click()
  await expect.poll(() => commands.length).toBe(lobbyStartAt + 1)
  await expect.poll(() => commands.at(-1)?.ack?.success).toBe(true)
  await expect
    .poll(
      () =>
        (state() as PendingEnvelope | undefined)?.extras?.currentScene?.preset,
    )
    .toBe("round-one")
  pass(
    "enhanced lobby pointer Start uses canonical NEXT_SCREEN and reaches the authored first round",
  )
  await host.getByTestId("host-present-from-host-btn").click()
  await expect(shell).toHaveAttribute("data-host-presenting", "true")
  assert.equal(
    await host.evaluate(() => Boolean(document.fullscreenElement)),
    true,
  )
  await expect(host.getByTestId("manager-control-toolbar")).toHaveCount(0)
  await expect(host.getByTestId("host-shortcuts-btn")).toHaveCount(0)
  await expect(host.getByTestId("host-shortcuts-dialog")).toHaveCount(0)
  await expect(host.getByTestId("tadazz-host-controls")).toHaveCount(0)
  await expect(host.getByRole("dialog")).toHaveCount(0)
  await host.screenshot({
    path: path.join(out, "round-one-public-fullscreen.png"),
  })
  pass(
    "full native host presentation hides the private keymap trigger, dialog, toolbar and footer",
  )
  await double("ArrowRight")
  await expect(
    player.getByRole("button", { name: "1 One", exact: true }),
  ).toBeVisible()
  await expect(shell).toHaveAttribute("data-show-scene", "voting")
  pass(
    "native fullscreen keyboard advances through authored first round into real voting",
  )

  await double("Space")
  await expect(shell).toHaveAttribute("data-game-paused", "true")
  const timer = host.locator('[data-testid="tadazz-timer"]:visible')
  const pausedText = await timer.innerText()
  await host.waitForTimeout(1100)
  assert.equal(await timer.innerText(), pausedText)
  await expect(
    player.getByRole("button", { name: "1 One", exact: true }),
  ).toBeDisabled()
  await double("Space")
  await expect(shell).toHaveAttribute("data-game-paused", "false")
  pass("same mounted keyboard owner pauses and resumes authoritative countdown")

  await player.getByRole("button", { name: "1 One", exact: true }).click()
  await expect
    .poll(() => latest("host", EVENTS.GAME.PLAYER_ANSWER)?.data)
    .toBe(1)
  const resultCount = observations.player.filter(
    (row) =>
      row.event === EVENTS.GAME.STATUS && row.data.name === STATUS.SHOW_RESULT,
  ).length
  await double("Enter")
  await expect(shell).toHaveAttribute("data-show-scene", "results")
  await expect(player.getByText("Nice!", { exact: true })).toBeVisible()
  const firstResult = requireObserved(
    playerResult(),
    "Expected first player result",
  )
  const firstEnd = requireObserved(
    commands.filter((row) => row.command.action === "END_ANSWER_TIMER").at(-1),
    "Expected End Timer command",
  )
  await expect.poll(() => firstEnd.ack?.success).toBe(true)
  assert(firstResult.data.data.points > 0)
  assert.equal(firstResult.data.data.myPoints, firstResult.data.data.points)
  const endToPlayerMs = firstResult.at - firstEnd.at
  assert(
    endToPlayerMs < 900,
    `Manual timer abort reached player in ${endToPlayerMs}ms`,
  )
  await host.waitForTimeout(350)
  assert.equal(
    observations.player.filter(
      (row) =>
        row.event === EVENTS.GAME.STATUS &&
        row.data.name === STATUS.SHOW_RESULT,
    ).length,
    resultCount + 1,
  )
  await host.screenshot({
    path: path.join(out, "round-one-results-fullscreen.png"),
  })
  pass(
    "End Timer ACK resolves once, immediately shows the player's real score and holds results for Next",
    { endToPlayerMs, points: firstResult.data.data.points },
  )

  await host.keyboard.press("Escape")
  await expect(host.getByTestId("manager-control-toolbar")).toBeVisible()
  await host.getByTestId("host-previous-screen-btn").click()
  await expect(host.getByRole("alertdialog")).toBeVisible()
  await expect(display.getByRole("alertdialog")).toHaveCount(0)
  const previousEpoch = requireObserved(
    state(),
    "Expected authoritative room state",
  ).epoch
  await host.getByTestId("confirm-reopen-question-btn").click()
  await expect.poll(() => state()?.epoch).toBeGreaterThan(previousEpoch)
  await expect(
    player.getByRole("button", { name: "1 One", exact: true }),
  ).toBeEnabled()
  const reopenedEpoch = requireObserved(
    state(),
    "Expected authoritative room state",
  ).epoch
  pass(
    "Previous requires the actual private confirmation and reopens the question under a fresh epoch",
    { previousEpoch, reopenedEpoch },
  )

  await player.reload()
  await expect(
    player.getByRole("button", { name: "1 One", exact: true }),
  ).toBeVisible()
  await expect
    .poll(
      () =>
        (
          latest("player", EVENTS.PLAYER.SUCCESS_RECONNECT) as
            | PendingObservation<typeof EVENTS.PLAYER.SUCCESS_RECONNECT>
            | undefined
        )?.data?.player?.points,
    )
    .toBe(0)
  pass(
    "player reconnect after Previous restores the question and rolled-back score, without old votes",
  )

  const countBeforeDisconnect = commands.length
  const generationBefore = connectionCounts.host
  await host.evaluate(() =>
    (window as unknown as HostWindow).__socket.disconnect(),
  )
  await expect(host.getByTestId("host-end-timer-btn")).toBeDisabled()
  await expect(host.getByTestId("host-command-feedback")).toContainText(
    "Disconnected",
  )
  await focusStage()
  await double("Enter")
  assert.equal(commands.length, countBeforeDisconnect)
  assert.equal(
    await host.evaluate(
      () => (window as unknown as HostWindow).__socket.sendBuffer.length,
    ),
    0,
  )
  await host.evaluate(() =>
    (window as unknown as HostWindow).__socket.connect(),
  )
  await expect
    .poll(() => connectionCounts.host)
    .toBeGreaterThan(generationBefore)
  await expect(host.getByTestId("host-end-timer-btn")).toBeEnabled()
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").gameId,
    gameId,
  )
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").epoch,
    reopenedEpoch,
  )
  assert.equal(commands.length, countBeforeDisconnect)
  assert.equal(host.url(), originalUrl)
  pass(
    "actual Socket.IO disconnect blocks mouse/keyboard and reconnect restores same room without buffered replay",
  )

  await player.getByRole("button", { name: "1 One", exact: true }).click()
  await expect
    .poll(() => latest("host", EVENTS.GAME.PLAYER_ANSWER)?.data)
    .toBe(1)
  await host.getByTestId("host-end-timer-btn").click()
  await expect(shell).toHaveAttribute("data-show-scene", "results")
  await expect(player.getByText("Nice!", { exact: true })).toBeVisible()
  const replayResult = requireObserved(
    playerResult(),
    "Expected observed player result",
  ).data.data
  assert(replayResult.points > 0)
  assert.equal(replayResult.myPoints, replayResult.points)
  pass(
    "re-vote replaces the original question's score instead of scoring it twice",
    replayResult,
  )

  await next()
  await expect
    .poll(
      () =>
        (state() as PendingEnvelope | undefined)?.extras?.currentScene?.preset,
    )
    .toBe("round-two")
  const roundTwoEpoch = requireObserved(
    state(),
    "Expected authoritative room state",
  ).epoch
  earlierInputTrace.push(
    ...(await host.evaluate(
      () =>
        (window as unknown as Window & Partial<HostDetails>).__qaHostKeys ?? [],
    )),
  )
  await host.reload()
  await expect
    .poll(
      () =>
        (state() as PendingEnvelope | undefined)?.extras?.currentScene?.preset,
    )
    .toBe("round-two")
  await expect(host.getByTestId("manager-control-toolbar")).toBeVisible()
  await expect
    .poll(
      () =>
        (
          latest("host", EVENTS.MANAGER.SUCCESS_RECONNECT) as
            | PendingObservation<typeof EVENTS.MANAGER.SUCCESS_RECONNECT>
            | undefined
        )?.data?.gameId,
    )
    .toBe(gameId)
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").epoch,
    roundTwoEpoch,
  )
  await host.screenshot({ path: path.join(out, "round-two-reconnected.png") })
  pass(
    "manager page reload rejoins the authored second-round scene without starting over or advancing it",
  )

  const beforeJump = commands.length
  const beforeJumpEpoch = requireObserved(
    state(),
    "Expected authoritative room state",
  ).epoch
  const beforeJumpObservations = observations.host.length
  await host.evaluate(() => {
    const win = window as unknown as HostWindow
    const socket = win.__socket
    const original = socket.emit
    win.__qaRestoreJumpEmit = () => {
      socket.emit = original
    }
    socket.emit = function interceptJumpEmit(
      this: InspectableSocket,
      event: string,
      ...args: unknown[]
    ) {
      if (
        (args[0] as ExtensionCommand | undefined)?.action === "JUMP_TIMELINE" &&
        typeof args.at(-1) === "function"
      ) {
        const callback = args.at(-1) as (ack: ExtensionCommandAck) => void
        win.__qaJumpSentAt = Date.now()
        setTimeout(() => {
          win.__qaJumpAdmission = {
            elapsedMs: Date.now() - win.__qaJumpSentAt,
            primary: document.querySelector<HTMLButtonElement>(
              '[data-presentation-action="next"]',
            )?.disabled,
            previous: document.querySelector<HTMLButtonElement>(
              '[data-testid="host-previous-screen-btn"]',
            )?.disabled,
            jump: document.querySelector<HTMLButtonElement>(
              '[data-testid="host-jump-to-slide"]',
            )?.disabled,
          }
        }, 0)
        args[args.length - 1] = (ack: unknown) => {
          win.__qaHeldJumpAck = () => callback(ack as ExtensionCommandAck)
        }
      }

      return original.call(this, event, ...args)
    }
  })
  await host.getByTestId("host-jump-to-slide").click()
  await host.getByTestId("host-jump-target").selectOption("3")
  await host.getByRole("dialog").locator('button[type="submit"]').click()
  await expect.poll(() => commands.length).toBe(beforeJump + 1)
  await expect.poll(() => commands.at(-1)?.ack?.success).toBe(true)
  await host.waitForFunction(
    () =>
      typeof (window as unknown as HostWindow).__qaHeldJumpAck === "function",
  )
  assert.equal(commands.at(-1)?.command.action, "JUMP_TIMELINE")
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").extras
      .activeTimelineStep.stepIndex,
    3,
  )
  assert.equal(
    requireObserved(state(), "Expected authoritative room state").epoch,
    beforeJumpEpoch + 1,
  )
  const admission = await host.evaluate(
    () => (window as unknown as HostWindow).__qaJumpAdmission,
  )
  assert(
    admission.elapsedMs < 3000,
    "Admission snapshot must precede the real ACK timeout",
  )
  assert.deepEqual(
    {
      primary: admission.primary,
      previous: admission.previous,
      jump: admission.jump,
    },
    { primary: true, previous: true, jump: true },
  )
  const locked = await host.evaluate(() => ({
    elapsedMs: Date.now() - (window as unknown as HostWindow).__qaJumpSentAt,
    primary: document.querySelector<HTMLButtonElement>(
      '[data-presentation-action="next"]',
    )?.disabled,
    previous: document.querySelector<HTMLButtonElement>(
      '[data-testid="host-previous-screen-btn"]',
    )?.disabled,
    jump: document.querySelector<HTMLButtonElement>(
      '[data-testid="host-jump-to-slide"]',
    )?.disabled,
    feedback:
      document.querySelector('[data-testid="host-command-feedback"]')
        ?.textContent ?? "",
  }))
  const timedOut = locked.elapsedMs >= 3000

  if (timedOut) {
    assert.match(locked.feedback, /No acknowledgement/u)
    assert.equal(locked.previous, false)
    assert.equal(locked.jump, false)
  } else {
    assert.deepEqual(
      { primary: locked.primary, previous: locked.previous, jump: locked.jump },
      { primary: true, previous: true, jump: true },
    )
  }

  assert.equal(commands.length, beforeJump + 1)
  assert.deepEqual(
    [
      ...new Set(
        observations.host
          .slice(beforeJumpObservations)
          .filter(
            (row) =>
              row.event === EVENTS.EXTENSIONS.STATE &&
              row.data.epoch > beforeJumpEpoch,
          )
          .map((row) => (row.data as FixtureEnvelope).epoch),
      ),
    ],
    [beforeJumpEpoch + 1],
  )
  await host.evaluate(() => {
    const win = window as unknown as HostWindow
    {
      if (!win.__qaHeldJumpAck) {
        throw new Error("Expected the real JUMP ACK to be held")
      }

      win.__qaHeldJumpAck()

      if (!win.__qaRestoreJumpEmit) {
        throw new Error("Expected original socket emitter restoration")
      }

      win.__qaRestoreJumpEmit()
      delete win.__qaHeldJumpAck
      delete win.__qaRestoreJumpEmit
    }
  })

  if (timedOut) {
    await host.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        }),
    )
    await expect(host.getByTestId("host-command-feedback")).toContainText(
      "No acknowledgement",
    )
  }

  await expect(
    player.getByRole("button", { name: "1 One", exact: true }),
  ).toBeVisible()
  await expect(host.getByTestId("host-end-timer-btn")).toBeEnabled()
  pass(
    "real slide selector enters the shared ACK lock, preserves target and advances exactly one epoch; bounded timeout ownership is respected",
    {
      admission,
      locked,
      timedOut,
      fromEpoch: beforeJumpEpoch,
      targetEpoch: requireObserved(state(), "Expected authoritative room state")
        .epoch,
      keyboardPendingGate: "separate12-group actual component fault receipt",
    },
  )
  await player.getByRole("button", { name: "1 One", exact: true }).click()
  await expect
    .poll(() => latest("host", EVENTS.GAME.PLAYER_ANSWER)?.data)
    .toBe(1)
  await host.getByTestId("host-end-timer-btn").click()
  await expect(shell).toHaveAttribute("data-show-scene", "results")
  await expect(player.getByText("Nice!", { exact: true })).toBeVisible()
  const secondResult = requireObserved(
    playerResult(),
    "Expected observed player result",
  ).data.data
  assert.equal(secondResult.myPoints, replayResult.points + secondResult.points)
  await next()
  await expect
    .poll(
      () =>
        (state() as PendingEnvelope | undefined)?.extras?.currentScene?.kind,
    )
    .toBe("leaderboard")
  await expect
    .poll(
      () =>
        (state() as PendingEnvelope | undefined)?.extras?.activeSceneData
          ?.leaderboard?.entries?.[0]?.points,
    )
    .toBe(secondResult.myPoints)
  await host.screenshot({ path: path.join(out, "two-round-final.png") })
  await display.screenshot({ path: path.join(out, "two-round-display.png") })
  pass(
    "second-round genuine vote and final leaderboard preserve exactly one contribution per question",
    { total: secondResult.myPoints },
  )

  const controlledCommands = commands.filter((row) =>
    row.command.requestId.startsWith("host-"),
  )
  await expect
    .poll(() =>
      controlledCommands.every((row) => typeof row.ack?.success === "boolean"),
    )
    .toBe(true)
  assert.equal(controlledCommands.length, commands.length)
  assert.equal(
    controlledCommands.filter((row) => row.ack?.success === false).length,
    1,
  )
  assert.equal(
    new Set(commands.map((row) => row.command.requestId)).size,
    commands.length,
  )
  assert.equal(errors.length, 0, JSON.stringify(errors))
  pass(
    "every opening/lobby/toolbar/keyboard command has a unique request id and matching ACK; the only rejection is the intentional empty lobby",
    {
      acknowledgedControls: controlledCommands.length,
      platformSetupCommands: commands.length - controlledCommands.length,
    },
  )
} catch (error) {
  failure =
    error instanceof Error ? (error.stack ?? error.message) : String(error)
  console.error(failure)
  await host
    .screenshot({ path: path.join(out, "failure-host.png") })
    .catch(() => undefined)
  fs.writeFileSync(
    path.join(out, "failure-dom.txt"),
    await host
      .locator("body")
      .innerText()
      .catch(() => "unavailable"),
  )
} finally {
  const sourceFiles = [
    "packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx",
    "packages/web/src/features/game/components/PlatformGameOpening.tsx",
    "packages/web/src/features/game/components/host-command-channel.ts",
    "packages/web/src/features/game/components/use-host-game-command.ts",
    "packages/web/src/features/game/components/ManagerControlToolbar.tsx",
    "packages/web/src/features/game/components/host-presentation-controller.ts",
  ]
  const inputTrace = [
    ...earlierInputTrace,
    ...(await host
      .evaluate(
        () =>
          (window as unknown as Window & Partial<HostDetails>).__qaHostKeys ??
          [],
      )
      .catch(() => [])),
  ]
  const receipt = {
    status: failure ? "failed" : "passed",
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
    inputTrace,
    loopbackOnly: true,
    productionAcceptance: false,
    ownedFixture:
      "two authored rounds, 2 native questions, 1 real browser player and independent display; no PSTN gateway claim",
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
}

if (failure) {
  process.exitCode = 1
}
