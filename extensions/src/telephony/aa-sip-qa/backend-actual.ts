import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { randomBytes } from "node:crypto"
import type { Socket } from "socket.io-client"

const fixture = process.env.TADAZZ_QA_FIXTURE
const callerCount = Number(process.env.TADAZZ_QA_CALLERS)
assert.ok(fixture && Number.isSafeInteger(callerCount) && callerCount > 0)
assert.ok(process.env.TADA_PILOT_SECRET)
process.env.CONFIG_PATH = fixture
process.env.TADAZZ_ACCOUNTS_ENABLED = "false"
process.env.TADAZZ_BILLING_ENABLED = "false"
process.env.MANAGER_PASSWORD = randomBytes(24).toString("hex")
process.env.JWT_SECRET = randomBytes(32).toString("hex")
process.env.GAME_SPEED = "1"

const definitions = [
  { id: "qa-alpha", index: 4 },
  { id: "qa-beta", index: 2 },
]
mkdirSync(join(fixture, "quizz"), { recursive: true })
for (const room of definitions) {
  writeFileSync(
    join(fixture, "quizz", `${room.id}.json`),
    JSON.stringify({
      id: room.id,
      subject: room.id,
      gameMode: "quiz",
      questions: [0, 1].map((index) => ({
        type: "single",
        question: `Synthetic question ${index}`,
        answers: ["One", "Two", "Three", "Four", "Five"],
        solutions: [room.index],
        cooldown: 3,
        time: 25,
      })),
    }),
  )
}

const { createAdaptorServer } = await import("@hono/node-server")
const { app, createSocketServer } = await import("@razzia/socket/app")
const { initConfig } = await import("@razzia/socket/services/config")
const { default: Registry } = await import("@razzia/socket/services/registry")
const { EVENTS } = await import("@razzia/common/constants")
const { io: connect } = await import("socket.io-client")
const registry = Registry.getInstance()
const base = "http://127.0.0.1:3019"

type Game = NonNullable<ReturnType<typeof registry.getGameById>>
interface Room {
  game: Game
  socket: Socket
  code: string
  roster: Map<string, string>
  expected: number
}
const rooms: Room[] = []
const counters = {
  joins: 0,
  reconnects: 0,
  polls: 0,
  accepted: 0,
  answerRequests: 0,
  hangups: 0,
  duplicateAnswers: 0,
  bindingErrors: 0,
  failures: 0,
  wrongRoom: 0,
  changedRoster: 0,
}
const answered = new Set<string>()
let hostSequenceStarted = false

function report() {
  return {
    ...counters,
    rooms: rooms.map(({ game, code, roster, expected }, index) => {
      const states = [...roster.values()].map((id) =>
        game.getQuestionStateForGateway(id),
      )
      const active = [...roster.values()].filter(
        (id) => game.getRosterEntry(id)?.status === "connected",
      )
      const current = game.getQuestionStateForGateway()

      return {
        id: definitions[index].id,
        code,
        expected,
        roster: roster.size,
        active: active.length,
        answered: states.filter((state) => state.answeredCurrentQuestion)
          .length,
        points: states.reduce((total, state) => total + state.points, 0),
        scored: states.filter((state) => state.points > 0).length,
        correctVerdicts: states.filter(
          (state) => state.lastVerdict?.correct === true,
        ).length,
        wrongVerdicts: states.filter(
          (state) => state.lastVerdict?.correct === false,
        ).length,
        open: current.epoch === 1 && current.acceptingAnswers,
      }
    }),
  }
}

function launchRooms() {
  if (
    hostSequenceStarted ||
    rooms.length !== 2 ||
    !rooms.every(({ roster, expected }) => roster.size === expected)
  ) {
    return
  }

  hostSequenceStarted = true
  for (const { game, socket, expected } of rooms) {
    if (!expected) {
      continue
    }

    const start = () => {
      if (!game.started) {
        socket.emit(EVENTS.MANAGER.START_GAME, { gameId: game.gameId })
      }
    }
    start()
    // Advance the normal host-controlled launch stages if this game has them.
    const timer = setInterval(() => {
      if (game.started) {
        clearInterval(timer)
      } else {
        start()
      }
    }, 350)
    timer.unref()
  }
}

const server = createAdaptorServer({
  fetch: async (req) => {
    const path = new URL(req.url).pathname

    if (path === "/qa/receipt") {
      return Response.json(report())
    }

    if (req.method !== "POST" || path !== "/api/games/pilot-phone") {
      return app.fetch(req)
    }

    const frame = await req.clone().json()
    const res = await app.fetch(req)
    const result = await res.clone().json()
    const callerIndex = Number(String(frame.phone).slice(-4))
    const expectedRoom = rooms[callerIndex % 2]

    if (frame.action === "join_or_poll" && frame.inviteCode) {
      if (!res.ok) {
        counters.failures += 1
      } else {
        const actualRoom = rooms.find(
          (room) => room.game.gameId === result.state.gameId,
        )

        if (!actualRoom || actualRoom !== expectedRoom) {
          counters.wrongRoom += 1
        } else {
          const prior = actualRoom.roster.get(frame.phone)

          if (prior) {
            counters.reconnects += 1

            if (prior !== result.rosterPlayerId) {
              counters.changedRoster += 1
            }
          } else {
            counters.joins += 1
          }

          actualRoom.roster.set(frame.phone, result.rosterPlayerId)
          launchRooms()
        }
      }
    } else {
      if (!expectedRoom || frame.gameId !== expectedRoom.game.gameId) {
        counters.wrongRoom += 1
      }

      if (res.status === 403) {
        counters.bindingErrors += 1
      }

      if (!res.ok) {
        counters.failures += 1
      }

      if (frame.action === "join_or_poll") {
        counters.polls += 1
      }

      if (frame.action === "hangup" && result.disconnected) {
        counters.hangups += 1
      }

      if (frame.action === "answer") {
        counters.answerRequests += 1

        if (result.accepted) {
          const key =
            frame.gameId + ":" + frame.rosterPlayerId + ":" + frame.epoch

          if (answered.has(key)) {
            counters.duplicateAnswers += 1
          }

          answered.add(key)
          counters.accepted += 1
        }
      }
    }

    return res
  },
})
const io = createSocketServer(server)
initConfig()
await new Promise<void>((resolve) => server.listen(3019, "127.0.0.1", resolve))

async function api(path: string, payload: object, token?: string) {
  const response = await fetch(base + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(6_000),
  })
  assert.ok(response.ok, `Fixture API ${path} failed with ${response.status}`)

  return response.json()
}

function waitEvent(socket: Socket, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Socket event timed out: ${name}`)),
      5_000,
    )
    socket.once(name, () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

const { token } = await api("/api/auth/manager", {
  password: process.env.MANAGER_PASSWORD,
})
for (const [index, definition] of definitions.entries()) {
  const { gameId, inviteCode } = await api(
    "/api/games",
    { quizzId: definition.id },
    token,
  )
  const game = registry.getGameById(gameId)
  assert.ok(game && /^[0-9]{6}$/.test(inviteCode))
  const socket = connect(base, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    autoConnect: false,
    reconnection: false,
    forceNew: true,
  })
  const connected = waitEvent(socket, "connect")
  socket.connect()
  await connected
  const reconnected = waitEvent(socket, EVENTS.MANAGER.SUCCESS_RECONNECT)
  socket.emit(EVENTS.MANAGER.RECONNECT, { gameId })
  await reconnected
  rooms.push({
    game,
    socket,
    code: inviteCode,
    roster: new Map(),
    expected: Math.floor((callerCount + 1 - index) / 2),
  })
}

process.on("SIGTERM", () => {
  for (const { game, socket } of rooms) {
    socket.disconnect()
    registry.removeGame(game.gameId)
  }
  registry.cleanup()
  io.close()
})
