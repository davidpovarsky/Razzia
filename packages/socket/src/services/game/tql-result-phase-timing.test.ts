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
  extensionStateEnvelopeSchema,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import { app, createSocketServer } from "@razzia/socket/app"
import { mintJoinTicket, mintToken } from "@razzia/socket/services/auth"
import Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import { io as connect, type Socket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest"
import { z } from "zod"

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

beforeAll(async () => {
  expect(SECOND_MS).toBe(100)
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(() => {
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

async function results({
  playMode = "quiz",
  gameMode = QUIZZ_MODES.QUIZ,
  responsesDelay = 30,
}: {
  playMode?: QuestionPlayMode
  gameMode?: QuizzMode
  responsesDelay?: number
} = {}) {
  const manager = await client(SESSION_ROLES.MANAGER)
  const player = await client(SESSION_ROLES.PLAYER)
  const quizz = Object.assign(
    createQuizz([createQuestion({ playMode, time: 120 })], gameMode),
    { id: randomUUID() },
  )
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
  expect(
    await player.socket
      .timeout(3000)
      .emitWithAck(EVENTS.PLAYER.SELECTED_ANSWER, {
        gameId: game.gameId,
        data: {
          answerKeys: [0],
          epoch: active.epoch,
          questionId: active.questionId!,
        },
      }),
  ).toEqual({ accepted: true })
  expect((await command(manager, "END_ANSWER_TIMER")).success).toBe(true)
  await expect
    .poll(() => latest(manager).state.phase, { timeout: 1000, interval: 10 })
    .toBe("responses")
  await barrier(player)
  const response = latest(manager)
  expect(response.state.extras.resultPlayback).toBeDefined()
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)

  return { game, manager, player, response, points: game.players[0].points }
}

const playbackSchema = z.strictObject({
  elapsedMs: z.number().nonnegative(),
  sampledAt: z.number().positive(),
})

function playback(observed: TimedState) {
  return playbackSchema.parse(observed.state.extras.resultPlayback)
}

function playbackStart(observed: TimedState) {
  const { sampledAt, elapsedMs } = playback(observed)

  return sampledAt - elapsedMs
}

async function completion(manager: Member, response: TimedState) {
  await expect
    .poll(
      () =>
        manager.states.find(
          (observed) =>
            observed.receivedAt >= response.receivedAt &&
            observed.state.phase === "finished",
        ),
      { timeout: 9000, interval: 10 },
    )
    .toBeDefined()
  const terminal = manager.states.find(
    (observed) =>
      observed.receivedAt >= response.receivedAt &&
      observed.state.phase === "finished",
  )

  if (!terminal) {
    throw new Error("No native terminal snapshot received")
  }

  return terminal
}

function receipt(label: string, milliseconds: number) {
  process.stdout.write(
    `TQL_RESULT_PHASE ${JSON.stringify({
      label,
      gameSpeed: 10,
      activeResultMilliseconds: milliseconds,
    })}\n`,
  )
}

it("protects the scored native result through 3000 ms percentages and 2000 ms emphasis before automatic completion", async () => {
  // A scored card inside a survey-mode quiz must use the card's effective mode.
  const { game, manager, player, response, points } = await results({
    gameMode: QUIZZ_MODES.SURVEY,
  })
  const terminal = await completion(manager, response)
  const activeMs = terminal.receivedAt - playbackStart(response)
  receipt("scored-card-in-survey-quiz", activeMs)
  expect(activeMs).toBeGreaterThanOrEqual(5000)
  expect(points).toBeGreaterThan(0)
  expect(
    player.statuses.find((status) => status.name === STATUS.SHOW_RESULT)?.data,
  ).toMatchObject({
    correct: true,
    message: "game:correct",
    points,
    myPoints: points,
    rank: 1,
  })
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  expect(manager.errors).toEqual([])
  expect(player.errors).toEqual([])
}, 16000)

it("holds a survey card for percentages only without correctness or score, even in a quiz-mode game", async () => {
  const { game, manager, player, response } = await results({
    playMode: "survey",
    responsesDelay: 3,
  })
  const terminal = await completion(manager, response)
  const activeMs = terminal.receivedAt - playbackStart(response)
  receipt("survey-card-in-scored-quiz", activeMs)
  expect(activeMs).toBeGreaterThanOrEqual(3000)
  expect(activeMs).toBeLessThan(5000)
  expect(game.players[0].points).toBe(0)
  expect(
    player.statuses.some((status) => status.name === STATUS.SHOW_RESULT),
  ).toBe(false)
  const publicSurvey = manager.statuses.find(
    (status) => status.name === STATUS.SHOW_RESPONSES,
  )?.data
  expect(publicSurvey).toMatchObject({ responses: { 0: 1 } })
  // Socket.IO JSON omits undefined fields; require correctness to be absent on wire.
  expect(publicSurvey).not.toHaveProperty("solutions")
  expect(manager.errors).toEqual([])
  expect(player.errors).toEqual([])
}, 14000)

it("preserves a longer authored auto-advance delay at the original game speed", async () => {
  const { manager, response } = await results({ responsesDelay: 60 })
  const terminal = await completion(manager, response)
  const activeMs = terminal.receivedAt - playbackStart(response)
  receipt("longer-six-second-delay", activeMs)
  expect(activeMs).toBeGreaterThanOrEqual(6000)
}, 17000)

it("freezes the native result floor during host pause and reconnect and resumes without changing score", async () => {
  const { game, manager, response, points } = await results()
  await delay(300)
  expect((await command(manager, "PAUSE_GAME")).success).toBe(true)
  const paused = latest(manager)
  expect(paused.state.pause?.paused).toBe(true)
  const frozenElapsed = playback(paused).elapsedMs
  expect(frozenElapsed).toBeDefined()
  await delay(900)
  await reconnect(manager, game)
  expect(latest(manager).state.phase).toBe("responses")
  expect(latest(manager).state.pause?.paused).toBe(true)
  expect(playback(latest(manager)).elapsedMs).toBe(frozenElapsed)
  expect((await command(manager, "RESUME_GAME")).success).toBe(true)
  const resumed = latest(manager)
  expect(resumed.state.pause?.paused).toBe(false)
  const terminal = await completion(manager, response)
  const activeMs = terminal.receivedAt - playbackStart(resumed)
  receipt("paused-reconnected-resumed", activeMs)
  expect(activeMs).toBeGreaterThanOrEqual(5000)
  expect(terminal.receivedAt - playbackStart(response)).toBeGreaterThanOrEqual(
    5900,
  )
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  expect(manager.errors).toEqual([])
}, 18000)

it("cancels optional auto-advance, reapplies the floor when enabled and permits explicit manual completion without a stale timer", async () => {
  const { game, manager, player, points } = await results()
  const { autoAdvance } = game.settings
  game.updateSettings({ autoAdvance: { ...autoAdvance, enable: false } })
  await barrier(manager)
  await delay(3200)
  expect(latest(manager).state.phase).toBe("responses")
  expect(manager.countdowns.at(-1)).toBeNull()
  const before = manager.countdowns.length
  game.updateSettings({ autoAdvance: { ...autoAdvance, enable: true } })
  await barrier(manager)
  expect(
    manager.countdowns.slice(before).find((countdown) => countdown !== null),
  ).toEqual({
    seconds: 50,
    total: 50,
  })
  expect((await command(manager, "NEXT_SCREEN")).success).toBe(true)
  await expect
    .poll(() => latest(manager).state.phase, { timeout: 1000, interval: 10 })
    .toBe("finished")
  await barrier(player)
  const finishedCount = player.statuses.filter(
    (status) => status.name === STATUS.FINISHED,
  ).length
  expect(finishedCount).toBe(1)
  await delay(5100)
  await barrier(player)
  expect(
    player.statuses.filter((status) => status.name === STATUS.FINISHED),
  ).toHaveLength(finishedCount)
  expect(latest(manager).state.phase).toBe("finished")
  expect(game.players[0].points).toBe(points)
  expect(game.roundManager.getQuestionLedgerEntry(0)?.answers).toHaveLength(1)
  expect(manager.errors).toEqual([])
  expect(player.errors).toEqual([])
}, 20000)
