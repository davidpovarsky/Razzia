/// <reference types="../../../../../extensions/src/presentation/tadazz-css" />
// This real-wire test also invokes the original client presentation planner.
import { createAdaptorServer } from "@hono/node-server"
import { EVENTS, QUIZZ_MODES, SESSION_ROLES } from "@razzia/common/constants"
import type { QuestionPlayMode, QuizzMode } from "@razzia/common/types/game"
import type {
  ClientToServerEvents,
  ExtensionCommandAck,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import { STATUS } from "@razzia/common/types/game/status"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  quizExtrasV2Schema,
  extensionStateEnvelopeSchema,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import {
  createMediaCompletionCommand,
  mediaCompletionScope,
} from "@razzia/extensions/presentation/media-completion-command"
import { computeShowScene } from "@razzia/extensions/presentation/tadazz-show/presentation-scene"
import { planTransition } from "@razzia/extensions/presentation/tadazz-show/show-director"
import {
  deleteSidecar,
  writeSidecar,
} from "@razzia/extensions/server/storage/sidecar"
import { resultPlaybackElapsed } from "../../../../web/src/features/game/components/tadazz-show/result-playback-clock"
import { getPath } from "@razzia/socket/services/config"
import { app, createSocketServer } from "@razzia/socket/app"
import { mintJoinTicket, mintToken } from "@razzia/socket/services/auth"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import {
  createEstimationQuestion,
  createQuestion,
  createQuizz,
} from "@razzia/socket/test/fixtures"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import { io as connect, type Socket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest"

// Exercise the same supported GAME_SPEED=10 path as the original ordinary
// browser configuration. The platform reveal milestones remain real milliseconds.
const originalGameSpeed = vi.hoisted(() => {
  const original = process.env.GAME_SPEED
  process.env.GAME_SPEED = "10"

  return original
})

type NativeClient = Socket<ServerToClientEvents, ClientToServerEvents>
type StatusEvent = Parameters<
  ServerToClientEvents[typeof EVENTS.GAME.STATUS]
>[0]
interface TimedState {
  state: ExtensionStateEnvelope
  receivedAt: number
}
const server = createAdaptorServer({ fetch: app.fetch })
const io = createSocketServer(server)
let url = ""
const sockets: NativeClient[] = []
const games: Game[] = []
const quizIds: string[] = []

beforeAll(async () => {
  expect(SECOND_MS).toBe(100)
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(() => {
  for (const id of quizIds.splice(0)) {
    deleteSidecar(getPath, id)
  }
  for (const game of games.splice(0)) {
    Registry.getInstance().removeGame(game.gameId)
  }
  for (const socket of sockets.splice(0)) {
    socket.disconnect()
  }
})

afterAll(async () => {
  await io.close()

  if (originalGameSpeed === undefined) {
    delete process.env.GAME_SPEED
  } else {
    process.env.GAME_SPEED = originalGameSpeed
  }
})

async function client(role: "manager" | "player") {
  const { token, clientId } = await mintToken(randomUUID(), role)
  const socket: NativeClient = connect(url, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
  })
  sockets.push(socket)
  const states: TimedState[] = []
  const statuses: StatusEvent[] = []
  const errors: string[] = []
  const countdowns: Array<{ seconds: number; total: number } | null> = []
  socket.on(EVENTS.EXTENSIONS.STATE, (state: unknown) => {
    states.push({
      state: extensionStateEnvelopeSchema.parse(state),
      receivedAt: Date.now(),
    })
  })
  socket.on(EVENTS.GAME.STATUS, (status) => statuses.push(status))
  socket.on(EVENTS.GAME.ERROR_MESSAGE, (error) => errors.push(error))
  socket.on(EVENTS.MANAGER.AUTO_ADVANCE, (countdown) =>
    countdowns.push(countdown),
  )
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve)
    socket.once("connect_error", reject)
    socket.connect()
  })

  return { socket, clientId, states, statuses, errors, countdowns }
}
type Member = Awaited<ReturnType<typeof client>>

function latest(member: Member) {
  const observed = member.states.at(-1)

  if (!observed) {
    throw new Error("No authoritative native state received")
  }

  return observed
}

async function barrier(member: Member) {
  await member.socket.timeout(3000).emitWithAck("extensions:clock")
}

async function command(
  member: Member,
  action: "NEXT_SCREEN" | "END_ANSWER_TIMER" | "PAUSE_GAME" | "RESUME_GAME",
): Promise<ExtensionCommandAck> {
  const { state } = latest(member)
  const payload =
    action === "NEXT_SCREEN"
      ? { phase: state.phase, epoch: state.epoch }
      : { epoch: state.epoch }
  const ack = await new Promise<ExtensionCommandAck>((resolve, reject) => {
    const deadline = setTimeout(() => {
      reject(
        new Error("The real host command did not acknowledge in 3 seconds"),
      )
    }, 3000)
    member.socket.emit(
      EVENTS.EXTENSIONS.COMMAND,
      {
        v: 1,
        gameId: state.gameId,
        requestId: randomUUID(),
        action,
        payload,
      },
      (response) => {
        clearTimeout(deadline)
        resolve(response)
      },
    )
  })
  await barrier(member)

  return ack
}

async function reconnect(member: Member, game: Game) {
  const connected = new Promise<void>((resolve) => {
    member.socket.once(EVENTS.MANAGER.SUCCESS_RECONNECT, () => resolve())
  })
  member.socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: game.gameId })
  await connected
  await barrier(member)
}

async function authoredResults({
  durationMs = 500,
  advance = "auto",
  sceneKind = "interimResults",
  beforeQuestion = false,
  emptyOptions = false,
  submitAnswer = true,
  song = false,
  playMode = "quiz",
  gameMode = QUIZZ_MODES.QUIZ,
  responsesDelay = 30,
}: {
  durationMs?: number
  advance?: "auto" | "manual" | "onMediaEnd"
  sceneKind?: "interimResults" | "leaderboard"
  beforeQuestion?: boolean
  emptyOptions?: boolean
  submitAnswer?: boolean
  song?: boolean
  playMode?: QuestionPlayMode
  gameMode?: QuizzMode
  responsesDelay?: number
} = {}) {
  const manager = await client(SESSION_ROLES.MANAGER)
  const player = await client(SESSION_ROLES.PLAYER)
  const quizz = Object.assign(
    createQuizz(
      [
        emptyOptions
          ? createEstimationQuestion({ time: 120 })
          : createQuestion({ playMode, time: 120 }),
      ],
      gameMode,
    ),
    { id: randomUUID() },
  )
  const extras = createDefaultQuizExtrasV2(
    quizz.id,
    quizz.questions.map(() => randomUUID()),
    computeCanonicalBaseDigest(quizz),
  )
  const sceneId = randomUUID()
  extras.scenes[sceneId] = {
    id: sceneId,
    kind: sceneKind,
    title: "Authored percentage results",
    durationMs,
    advance,
    ...(song
      ? {
          audio: {
            mode: "custom" as const,
            url: "/media/synthetic-timing.wav",
            volume: 0.5,
            loop: false,
          },
          mediaEndFallbackMs: 10000,
        }
      : {}),
  }
  const timelineItem = { id: randomUUID(), kind: sceneKind, sceneId }

  if (beforeQuestion) {
    extras.timeline.unshift(timelineItem)
  } else {
    extras.timeline.push(timelineItem)
  }

  writeSidecar(getPath, quizz.id, quizExtrasV2Schema.parse(extras))
  quizIds.push(quizz.id)
  const game = new Game(io, manager.clientId, quizz)
  games.push(game)
  Registry.getInstance().addGame(game)
  game.updateSettings({
    endOnAllAnswered: false,
    autoAdvance: { enable: true, responsesDelay, leaderboardDelay: 30 },
  })
  await reconnect(manager, game)
  for (let index = 0; index < 2; index += 1) {
    expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
  }
  expect(latest(manager).state.extras.presentationLaunch).toMatchObject({
    stage: "lobby",
  })
  const joined = new Promise<void>((resolve) => {
    player.socket.once(EVENTS.GAME.SUCCESS_JOIN, () => resolve())
  })
  player.socket.emit(EVENTS.PLAYER.LOGIN, {
    ticket: await mintJoinTicket(
      player.clientId,
      game.gameId,
      "Synthetic timing player",
    ),
  })
  await joined
  await barrier(manager)
  expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)

  if (beforeQuestion) {
    // The original show startup waits at least1200ms and its cooldown before
    // entering the authored timeline. Use the same initial-engine wait as below.
    const firstScene = () =>
      manager.states.find((entry) => entry.state.phase === "scene")
    await expect.poll(firstScene, { timeout: 6000, interval: 10 }).toBeDefined()
    const response = firstScene()

    if (!response) {
      throw new Error("No original authored opening snapshot")
    }

    expect(response.state.extras.currentScene).toMatchObject({ id: sceneId })
    expect(response.state.extras.activeSceneData).toMatchObject({
      interimResults: null,
    })

    return { game, manager, player, response, points: game.players[0].points }
  }

  await expect
    .poll(
      () =>
        player.statuses.some((status) => status.name === STATUS.SELECT_ANSWER),
      { timeout: 6000, interval: 10 },
    )
    .toBe(true)
  await barrier(player)
  const active = latest(player).state
  expect(active.phase).toBe("question")
  expect(active.questionId).toBeTruthy()

  if (submitAnswer) {
    expect(
      await player.socket
        .timeout(3000)
        .emitWithAck(EVENTS.PLAYER.SELECTED_ANSWER, {
          gameId: game.gameId,
          data: {
            answerKeys: emptyOptions ? [50] : [0],
            epoch: active.epoch,
            questionId: active.questionId!,
          },
        }),
    ).toEqual({ accepted: true })
  }

  expect((await command(manager, "END_ANSWER_TIMER")).success).toBe(true)

  if (sceneKind === "leaderboard") {
    for (
      let step = 0;
      step < 3 && latest(manager).state.phase !== "scene";
      step += 1
    ) {
      expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
    }
  }

  await expect
    .poll(() => latest(manager).state.phase, { timeout: 1000, interval: 10 })
    .toBe("scene")
  await barrier(player)
  const response = latest(manager)
  expect(response.state.extras.currentScene).toMatchObject({
    id: sceneId,
    kind: sceneKind,
    durationMs,
    advance,
  })

  if (sceneKind === "interimResults") {
    expect(response.state.extras.activeSceneData).toMatchObject({
      interimResults: {
        totalResponders: submitAnswer ? 1 : 0,
        options: emptyOptions
          ? []
          : [
              {
                count: submitAnswer ? 1 : 0,
                percentage: submitAnswer ? 100 : 0,
              },
              { count: 0, percentage: 0 },
              { count: 0, percentage: 0 },
              { count: 0, percentage: 0 },
            ],
      },
    })
  }

  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(
    submitAnswer ? 1 : 0,
  )

  return { game, manager, player, response, points: game.players[0].points }
}

function displayedPlan(observed: TimedState) {
  const scene = computeShowScene({
    role: "manager",
    isConnected: true,
    envelope: observed.state,
    status: null,
    questionStates: { current: 1, total: 1 },
  })

  return planTransition(null, scene, { questionKey: null, mode: "custom" })
}

async function completion(manager: Member, scene: TimedState) {
  await expect
    .poll(
      () =>
        manager.states.find(
          (observed) =>
            observed.receivedAt >= scene.receivedAt &&
            observed.state.phase === "finished",
        ),
      { timeout: 9000, interval: 10 },
    )
    .toBeDefined()
  const terminal = manager.states.find(
    (observed) =>
      observed.receivedAt >= scene.receivedAt &&
      observed.state.phase === "finished",
  )

  if (!terminal) {
    throw new Error("No native terminal snapshot received")
  }

  return terminal
}

it("keeps a populated authored 500 ms interim scene through the actual 3000 ms survey percentage reveal", async () => {
  const { game, manager, player, response, points } = await authoredResults()
  // The real wire snapshot feeds the original native show planner. This is a
  // display-policy assertion, separately from the real engine timing below.
  const reveal = displayedPlan(response).find(
    (step) => step.op === "revealResults",
  )
  expect(reveal).toMatchObject({
    op: "revealResults",
    reveal: {
      mode: "survey",
      counts: [1, 0, 0, 0],
      percentages: [100, 0, 0, 0],
    },
  })
  const terminal = await completion(manager, response)
  const activeMs = terminal.receivedAt - response.state.startedAt
  process.stdout.write(
    `TQL_AUTHORED_RESULT_PHASE ${JSON.stringify({
      requestedDurationMs: 500,
      actualDisplayMode: "survey",
      activeMs,
      scenePhase: response.state.phase,
      finalPhase: terminal.state.phase,
    })}\n`,
  )
  expect(activeMs).toBeGreaterThanOrEqual(3000)
  expect(activeMs).toBeLessThan(5000)
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  expect(manager.errors).toEqual([])
  expect(player.errors).toEqual([])
}, 14000)

function timing(label: string, response: TimedState, terminal: TimedState) {
  const activeMs = terminal.receivedAt - response.state.startedAt
  process.stdout.write(
    `TQL_AUTHORED_RESULT_CONTROL ${JSON.stringify({ label, activeMs })}\n`,
  )

  return activeMs
}

it("preserves a longer authored four-second percentage duration", async () => {
  const { manager, response } = await authoredResults({ durationMs: 4000 })
  const terminal = await completion(manager, response)
  const activeMs = timing("longer-duration", response, terminal)
  expect(activeMs).toBeGreaterThanOrEqual(4000)
  expect(activeMs).toBeLessThan(5000)
}, 15000)

it("keeps a manual 500 ms populated scene until the explicit host command", async () => {
  const { game, manager, response, points } = await authoredResults({
    advance: "manual",
  })
  await delay(3100)
  await barrier(manager)
  expect(latest(manager).state.phase).toBe("scene")
  expect(latest(manager).state.extras.activeTimelineStep).toMatchObject({
    advance: "manual",
    durationMs: 500,
  })
  expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
  const terminal = await completion(manager, response)
  expect(timing("manual-command", response, terminal)).toBeGreaterThanOrEqual(
    3100,
  )
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
}, 15000)

it("keeps an empty placeholder 500 ms instead of applying a blanket result floor", async () => {
  const { manager, response } = await authoredResults({ beforeQuestion: true })
  expect(displayedPlan(response)).toEqual([{ op: "custom" }])
  await expect
    .poll(
      () =>
        manager.states
          .slice(manager.states.indexOf(response) + 1)
          .find(
            (entry) =>
              entry.receivedAt >= response.receivedAt &&
              entry.state.phase !== "scene",
          ),
      { timeout: 5000, interval: 10 },
    )
    .toBeDefined()
  const next = manager.states
    .slice(manager.states.indexOf(response) + 1)
    .find(
      (entry) =>
        entry.receivedAt >= response.receivedAt &&
        entry.state.phase !== "scene",
    )

  if (!next) {
    throw new Error("No native next-question snapshot")
  }

  const activeMs = timing("empty-placeholder", response, next)
  expect(activeMs).toBeGreaterThanOrEqual(500)
  expect(activeMs).toBeLessThan(3000)
}, 12000)

it("keeps an ordinary 500 ms leaderboard separate from percentage results", async () => {
  const { manager, response } = await authoredResults({
    sceneKind: "leaderboard",
  })
  const plan = displayedPlan(response)
  expect(plan.some((step) => step.op === "showLeaderboard")).toBe(true)
  expect(plan.some((step) => step.op === "revealResults")).toBe(false)
  const terminal = await completion(manager, response)
  const activeMs = timing("ordinary-leaderboard", response, terminal)
  expect(activeMs).toBeGreaterThanOrEqual(500)
  expect(activeMs).toBeLessThan(3000)
}, 15000)

it("freezes the authored percentage clock during pause and reconnect without resetting its remainder", async () => {
  const { game, manager, response, points } = await authoredResults()
  await delay(100)
  expect((await command(manager, "PAUSE_GAME")).success).toBe(true)
  const paused = latest(manager)
  expect(paused.state.pause?.paused).toBe(true)
  const elapsedMs = paused.state.extras.sceneElapsedMs
  expect(elapsedMs).toBeGreaterThanOrEqual(100)
  await delay(900)
  await reconnect(manager, game)
  expect(latest(manager).state.phase).toBe("scene")
  expect(latest(manager).state.extras.sceneElapsedMs).toBe(elapsedMs)
  expect((await command(manager, "RESUME_GAME")).success).toBe(true)
  const resumed = latest(manager)
  const terminal = await completion(manager, response)
  const activeMs = timing("pause-reconnect-resume", resumed, terminal)
  expect(activeMs).toBeGreaterThanOrEqual(3000)
  expect(activeMs).toBeLessThan(4000)
  expect(terminal.receivedAt - response.state.startedAt).toBeGreaterThanOrEqual(
    3900,
  )
  expect(game.players[0].points).toBe(points)
}, 16000)

it("allows explicit host Next before the floor and cancels the pending automatic transition", async () => {
  const { manager, response, player } = await authoredResults()
  expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
  const terminal = await completion(manager, response)
  expect(timing("manual-override", response, terminal)).toBeLessThan(3000)
  await barrier(player)
  const count = player.statuses.filter(
    (status) => status.name === STATUS.FINISHED,
  ).length
  expect(count).toBe(1)
  await delay(3100)
  await barrier(player)
  expect(
    player.statuses.filter((status) => status.name === STATUS.FINISHED),
  ).toHaveLength(count)
  expect(latest(manager).state.phase).toBe("finished")
}, 15000)

it("keeps an early authorized soundtrack completion behind the same populated percentage floor", async () => {
  const { manager, response, game, points } = await authoredResults({
    advance: "onMediaEnd",
    song: true,
  })
  await delay(100)
  const { state } = latest(manager)
  const event = createMediaCompletionCommand(state, true, {
    source: "soundtrack",
    url: "/media/synthetic-timing.wav",
    completionScope: mediaCompletionScope(state),
    reason: "ended",
  })
  expect(event).not.toBeNull()

  if (!event) {
    throw new Error("Original media completion factory rejected matching scene")
  }

  // Deliberately synthetic media-ended callback, delivered over the real socket.
  // No sound playback, provider or browser completion is claimed by this check.
  const ack: unknown = await manager.socket
    .timeout(3000)
    .emitWithAck(EVENTS.EXTENSIONS.COMMAND, event)
  expect(ack).toMatchObject({ success: true })
  const terminal = await completion(manager, response)
  const activeMs = timing("early-authorized-media-ended", response, terminal)
  expect(activeMs).toBeGreaterThanOrEqual(3000)
  expect(activeMs).toBeLessThan(5000)
  expect(game.players[0].points).toBe(points)
}, 16000)

it("keeps an actual completed estimation summary with zero options as a 500 ms placeholder", async () => {
  const { manager, response, game, points } = await authoredResults({
    emptyOptions: true,
  })
  expect(response.state.extras.activeSceneData).toMatchObject({
    interimResults: { options: [], totalResponders: 1 },
  })
  expect(displayedPlan(response)).toEqual([{ op: "custom" }])
  const terminal = await completion(manager, response)
  const activeMs = timing(
    "zero-option-estimation-placeholder",
    response,
    terminal,
  )
  expect(activeMs).toBeGreaterThanOrEqual(500)
  expect(activeMs).toBeLessThan(3000)
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
}, 15000)

it("keeps percentage bars for a completed question with no votes when options are present", async () => {
  const { manager, response, game } = await authoredResults({
    submitAnswer: false,
  })
  expect(
    displayedPlan(response).find((step) => step.op === "revealResults"),
  ).toMatchObject({
    reveal: { mode: "survey", counts: [0, 0, 0, 0], percentages: [0, 0, 0, 0] },
  })
  const terminal = await completion(manager, response)
  const activeMs = timing("zero-votes-with-options", response, terminal)
  expect(activeMs).toBeGreaterThanOrEqual(3000)
  expect(activeMs).toBeLessThan(5000)
  expect(game.players[0].points).toBe(0)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(0)
}, 15000)

it("anchors the actual client percentage clock to a paused and reconnected authored scene", async () => {
  const { game, manager, response, points } = await authoredResults({
    advance: "manual",
  })
  await delay(150)
  expect((await command(manager, "PAUSE_GAME")).success).toBe(true)
  const paused = latest(manager)
  const elapsedMs = paused.state.extras.sceneElapsedMs
  expect(elapsedMs).toBeGreaterThanOrEqual(150)
  expect(
    displayedPlan(paused).find((step) => step.op === "revealResults"),
  ).toMatchObject({ reveal: { mode: "survey" } })
  await delay(350)
  await reconnect(manager, game)
  const reconnected = latest(manager)
  expect(reconnected.state.pause?.paused).toBe(true)
  expect(reconnected.state.extras.sceneElapsedMs).toBe(elapsedMs)
  const pausedClientMs = resultPlaybackElapsed(
    paused.state,
    0,
    Date.now() + 10000,
  )
  const reconnectClientMs = resultPlaybackElapsed(
    reconnected.state,
    undefined,
    Date.now() + 10000,
  )
  expect((await command(manager, "RESUME_GAME")).success).toBe(true)
  const resumed = latest(manager)
  await delay(70)
  const sent = Date.now()
  const serverNow: unknown = await manager.socket
    .timeout(3000)
    .emitWithAck("extensions:clock")
  const received = Date.now()

  if (typeof serverNow !== "number" || !Number.isFinite(serverNow)) {
    throw new Error("Original server did not return a finite clock sample")
  }

  const offset = serverNow - (sent + received) / 2
  const resumedClientMs = resultPlaybackElapsed(resumed.state, offset, received)
  const expectedRunningMs = Math.max(
    0,
    received + offset - resumed.state.startedAt,
  )
  const unacknowledgedClientMs = resultPlaybackElapsed(
    resumed.state,
    undefined,
    received + 10000,
  )
  expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
  await completion(manager, response)
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  process.stdout.write(
    `TQL_AUTHORED_CLIENT_CLOCK ${JSON.stringify({
      phase: paused.state.phase,
      pausedServerElapsedMs: elapsedMs,
      pausedClientMs: pausedClientMs ?? null,
      reconnectClientMs: reconnectClientMs ?? null,
      resumedClientMs: resumedClientMs ?? null,
      expectedRunningMs,
      unacknowledgedClientMs: unacknowledgedClientMs ?? null,
      resumedServerElapsedMs: resumed.state.extras.sceneElapsedMs,
    })}\n`,
  )
  expect(pausedClientMs).toBe(elapsedMs)
  expect(reconnectClientMs).toBe(elapsedMs)
  expect(resumedClientMs).toBe(expectedRunningMs)
  expect(unacknowledgedClientMs).toBe(resumed.state.extras.sceneElapsedMs)
}, 14000)
