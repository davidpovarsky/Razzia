/** Real original Hono/Game/Socket.IO protocol load. No fake engine or provider. */
import assert from "node:assert/strict"
import { parseSocketLoadOptions } from "./socket_load_options.mjs"
import { createDriverShutdownObservation } from "./socket_shutdown_observation.mjs"
import { waitForLoadFixtureReady } from "./socket_load_startup.mjs"
import { spawn, execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { randomUUID, randomBytes, createHash } from "node:crypto"
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  createWriteStream,
  rmSync,
  openSync,
  closeSync,
  renameSync,
  unlinkSync,
} from "node:fs"
import { resolve, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { availableParallelism, loadavg } from "node:os"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const require = createRequire(
  new URL("../../extensions/package.json", import.meta.url),
)
const { io } = require("socket.io-client")
const load = parseSocketLoadOptions(
  process.argv.slice(2),
  join(root, "work/quality-lab/socket-load"),
)
const { count, roomCount, seatsPerRoom, output } = load
assert.equal(process.env.TQL_LOAD_ISOLATED, "1")
assert.notEqual(process.env.NODE_ENV, "production")
let api = null
const config = join(root, "packages/e2e/.config")
const phasePath = join(output, "phase.txt")
const sockets = [],
  rooms = [],
  participants = [],
  checkpoints = [],
  health = [],
  errors = []
const reconnectObservations = []
let roomConcurrencyObservation = null
const reconnectingParticipants = () =>
  participants.filter((participant, index) =>
    load.schemaVersion === 1
      ? index % 10 === 0
      : participant.index % 10 === Math.floor(participant.index / 10) % 2,
  )
const matrixObservations = () =>
  load.schemaVersion === 2
    ? {
        roomConcurrencyObservation,
        reconnectObservations,
        roomBindings: rooms.map((room) => ({
          roomIndex: room.roomIndex,
          gameId: room.gameId,
          quizId: room.quizId,
        })),
      }
    : {}
let phase = "preflight",
  child = undefined,
  healthTimer = undefined,
  sampling = false,
  failed = false,
  maxClients = 0
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")
const now = () => new Date().toISOString()
const delay = (ms) =>
  new Promise((done) => {
    setTimeout(done, ms)
  })
const series = (items, action) =>
  items.reduce(
    (previous, item, index) => previous.then(() => action(item, index)),
    Promise.resolve(),
  )
const repeatWhile = (iterations, condition, action) => {
  async function next(index) {
    if (index >= iterations || !condition()) {
      return
    }

    await action(index)

    return next(index + 1)
  }

  return next(0)
}
const stats = (values) => {
  if (!values.length) {
    return { count: 0, p50: null, p95: null, p99: null, max: null }
  }

  const sorted = [...values].sort((a, b) => a - b)
  const p = (value) => sorted[Math.ceil(sorted.length * value) - 1]

  return {
    count: values.length,
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    max: sorted.at(-1),
  }
}
const mark = (name) => {
  phase = name
  const pendingPhasePath = `${phasePath}.${randomUUID()}.tmp`
  const descriptor = openSync(pendingPhasePath, "wx", 0o600)
  let published = false

  try {
    try {
      writeFileSync(descriptor, name)
    } finally {
      closeSync(descriptor)
    }

    renameSync(pendingPhasePath, phasePath)
    published = true
  } finally {
    if (!published) {
      unlinkSync(pendingPhasePath)
    }
  }

  checkpoints.push({ phase, at: now() })
}
const availableMemory = () =>
  Number(
    /^MemAvailable:\s+(\d+)/m.exec(
      readFileSync("/proc/meminfo", "utf8"),
    )?.[1] ?? 0,
  ) * 1024
const assertResourceBudget = () => {
  assert(
    availableMemory() > 1_073_741_824,
    "RESOURCE_HOLD: less than 1 GiB shared memory available",
  )
  assert(
    process.memoryUsage().rss < 1_073_741_824,
    "RESOURCE_HOLD: owned client exceeded 1 GiB RSS",
  )
}
const until = (fn, label, timeout = 20000) => {
  const deadline = Date.now() + timeout

  async function poll() {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out: ${label}`)
    }

    assertResourceBudget()
    const value = await fn()

    if (value) {
      return value
    }

    if (child && child.exitCode !== null) {
      throw new Error("Owned original server exited")
    }

    await delay(50)

    return poll()
  }

  return poll()
}
const call = async (path, body, token) => {
  const method = body === undefined ? "GET" : "POST"
  const response = await fetch(`${api}/api${path}`, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      Origin: api,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const value = await response.json()

  if (!response.ok) {
    throw new Error(
      `${method} ${path}: ${response.status} ${JSON.stringify(value)}`,
    )
  }

  return value
}
const waitEvent = (socket, event, timeout = 15000) =>
  new Promise((done, reject) => {
    const finish = (value) => {
      clearTimeout(timer)
      socket.off("connect_error", bad)
      done(value)
    }
    const bad = (error) => {
      clearTimeout(timer)
      socket.off(event, finish)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
    const timer = setTimeout(() => {
      socket.off(event, finish)
      socket.off("connect_error", bad)
      reject(new Error(`Socket event timeout: ${event}`))
    }, timeout)
    socket.once(event, finish)
    socket.once("connect_error", bad)
  })
const connect = async (token) => {
  const socket = io(api, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
  })
  sockets.push(socket)
  socket.on("game:errorMessage", (message) => errors.push({ phase, message }))
  socket.on("game:reset", (message) => errors.push({ phase, reset: message }))
  const promise = waitEvent(socket, "connect")
  socket.connect()
  await promise
  maxClients = Math.max(maxClients, sockets.filter((s) => s.connected).length)

  return socket
}
const ack = (socket, event, payload) =>
  new Promise((done, reject) => {
    socket
      .timeout(15000)
      .emit(event, payload, (error, value) =>
        error ? reject(error) : done(value),
      )
  })
const bounded = (items, action, concurrency = 10) => {
  const batches = Array.from(
    { length: Math.ceil(items.length / concurrency) },
    (_, index) => items.slice(index * concurrency, (index + 1) * concurrency),
  )

  return series(batches, (batch) => {
    assertResourceBudget()

    return Promise.all(batch.map(action))
  })
}
const publicParticipant = (p) => ({
  index: p.index,
  roomIndex: p.roomIndex,
  username: p.username,
  joinMs: p.joinMs,
  accepted: p.accepted,
  duplicates: p.duplicates,
  resultPoints: p.resultPoints,
  finalStatus: p.status.name,
  finalExpectedPoints: p.index % 2 === 0 ? 500 : 700,
})
const receipt = {
  schemaVersion: load.schemaVersion,
  ...(load.schemaVersion === 2
    ? {
        targetSeatsPerRoom: seatsPerRoom,
        loadScope: {
          participantUnit: "per-room",
          rooms: roomCount,
          participantsPerRoom: seatsPerRoom,
          totalParticipants: count,
          licenceCapacityAcceptance: false,
        },
        optionsModuleSha256: digest(
          readFileSync(new URL("./socket_load_options.mjs", import.meta.url)),
        ),
      }
    : {}),
  startedAt: now(),
  status: "NOT_RUN",
  candidate: {
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
    imageDigest: null,
  },
  workingTreeDirty: Boolean(
    execFileSync("git", ["status", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
  ),
  environment:
    "isolated original Hono/Game server, loopback Socket.IO websocket protocol clients",
  productionAcceptance: false,
  harnessSha256: digest(readFileSync(fileURLToPath(import.meta.url))),
  cpuProfiled: process.env.TQL_LOAD_CPU_PROFILE === "1",
  targetParticipants: count,
  targetRooms: roomCount,
  config: {
    accountsEnabled: false,
    billingEnabled: false,
    activityEnabled: true,
    gameSpeed: 1,
    apiPort: null,
    joinConcurrency: 10,
  },
  hostBefore: {
    loadavg: loadavg(),
    availableParallelism: availableParallelism(),
    availableMemoryBytes: availableMemory(),
  },
  expected: {
    joined: count,
    rooms: roomCount,
    acceptedAnswers: count * 2,
    noDuplicateScoring: true,
    correctEstimationPoints: [500, 700],
    farOutsideMarginPoints: 0,
    finalPointsEven: 500,
    finalPointsOdd: 700,
    crossRoomRosterLeak: false,
  },
  sourceSha256: Object.fromEntries(
    [
      "packages/socket/src/app.ts",
      "packages/socket/src/services/game/index.ts",
      "packages/socket/src/services/game/round-manager.ts",
      "packages/socket/src/services/activity-store.ts",
      "extensions/src/server/game/audience.ts",
      "extensions/qa/site-fixture-server.ts",
      "scripts/qa/socket_load_startup.mjs",
    ].map((path) => [path, digest(readFileSync(join(root, path)))]),
  ),
  limitations: [
    load.schemaVersion === 1
      ? "Node protocol clients, not 250 rendered browsers, physical devices or PSTN calls"
      : "Node protocol clients, not rendered browsers, physical devices or PSTN calls",
    "Billing/accounts disabled by the existing isolated fixture; no tier-entitlement capacity acceptance",
    load.schemaVersion === 1
      ? "Two short rooms and bounded reconnect exercise, not five-room soak or production SLA"
      : `${roomCount} concurrent short rooms with ${seatsPerRoom} clients each and bounded reconnect; no long soak or production SLA`,
    "Shared development-host contention is recorded; no live customer data or external provider traffic",
  ],
}
const shutdownObservation = createDriverShutdownObservation({
  enabled: process.env.TQL_SHUTDOWN_OBSERVE === "1",
  sourceCommit: receipt.candidate.commit,
  outputDirectory: output,
})
mkdirSync(output, { recursive: true })
let ownedConfig = false

try {
  assertResourceBudget()

  if (count >= 250 && loadavg()[0] > availableParallelism() * 2) {
    throw new Error(
      "RESOURCE_HOLD: shared one-minute load exceeds twice available CPUs",
    )
  }

  assert(
    !existsSync(config),
    "Existing isolated config must be preserved; choose a clean owned worktree",
  )
  mkdirSync(config, { recursive: true, mode: 0o700 })
  writeFileSync(join(config, "tql-load-owned"), "isolated")
  ownedConfig = true
  mark("startup")
  const startupBeganMs = Date.now()
  const startupDeadline = startupBeganMs + 60000
  const startupBeganAt = new Date(startupBeganMs).toISOString()
  const startupChallenge = randomBytes(32).toString("hex")
  const env = {
    ...process.env,
    NODE_ENV: "test",
    CONFIG_PATH: config,
    MANAGER_PASSWORD: "e2e-password",
    JWT_SECRET: "quality-lab-isolated-native-engine-secret-only",
    SOCKET_PORT: "0",
    TQL_LOAD_STARTUP_CHALLENGE: startupChallenge,
    GAME_SPEED: "1",
    TADAZZ_ACCOUNTS_ENABLED: "false",
    TADAZZ_BILLING_ENABLED: "false",
    TADAZZ_ACTIVITY_ENABLED: "true",
    TADAZZ_ACTIVITY_ENVIRONMENT: "test",
    TQL_LOAD_MONITOR_OUTPUT: join(output, "server-metrics.ndjson"),
    TQL_LOAD_PHASE_FILE: phasePath,
    ...shutdownObservation.environment,
  }
  child = spawn(
    process.execPath,
    [
      ...(process.env.TQL_LOAD_CPU_PROFILE === "1"
        ? [
            "--cpu-prof",
            `--cpu-prof-dir=${output}`,
            "--cpu-prof-name=original-server.cpuprofile",
          ]
        : []),
      "--import",
      join(root, "extensions/node_modules/tsx/dist/loader.mjs"),
      "--import",
      join(root, "scripts/qa/socket_load_monitor.mjs"),
      "extensions/qa/site-fixture-server.ts",
    ],
    {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  )
  shutdownObservation.bindChild(child.pid)
  const serverLog = createWriteStream(join(output, "server.log"))
  child.stdout.pipe(serverLog)
  child.stderr.pipe(serverLog)
  const startupBinding = await waitForLoadFixtureReady(
    child,
    startupChallenge,
    startupDeadline - Date.now(),
  )
  api = `http://${startupBinding.boundHost}:${startupBinding.boundPort}`
  receipt.config.apiPort = startupBinding.boundPort
  receipt.startupBinding = {
    ...startupBinding,
    origin: api,
    beganAt: startupBeganAt,
    readyReceivedAt: now(),
    budgetMs: 60000,
  }
  await until(
    async () => {
      try {
        const remaining = startupDeadline - Date.now()
        assert(remaining > 0, "Timed out: original server startup")

        const response = await fetch(`${api}/api/health`, {
          method: "GET",
          signal: AbortSignal.timeout(Math.min(15000, remaining)),
          headers: { Origin: api },
        })
        const value = await response.json()

        return response.ok && value.status === "ok"
      } catch {
        return false
      }
    },
    "original server startup",
    startupDeadline - Date.now(),
  )
  assert.equal(child.exitCode, null)
  assert.equal(child.signalCode, null)
  const healthVerifiedMs = Date.now()
  assert(
    healthVerifiedMs < startupDeadline,
    "Timed out: original server startup",
  )
  receipt.startupBinding.healthVerifiedAt = new Date(
    healthVerifiedMs,
  ).toISOString()
  receipt.startupBinding.elapsedMs = healthVerifiedMs - startupBeganMs
  mark("warmup")
  async function warmupProbe() {
    await call("/health")
    await delay(100)
  }
  await series(Array.from({ length: 5 }), warmupProbe)
  healthTimer = setInterval(async () => {
    if (sampling) {
      return
    }

    sampling = true
    const started = performance.now(),
      currentPhase = phase

    try {
      const value = await call("/health")
      health.push({
        phase: currentPhase,
        at: now(),
        durationMs: performance.now() - started,
        ok: value.status === "ok",
      })
    } catch (error) {
      health.push({
        phase: currentPhase,
        at: now(),
        durationMs: performance.now() - started,
        ok: false,
        error: error.message,
      })
    } finally {
      sampling = false
    }
  }, 250)
  mark("create-rooms")
  async function createRoom(roomIndex) {
    const owner = await call("/auth/manager", { password: "e2e-password" })
    const quiz = await call(
      "/quizz",
      {
        gameMode: "quiz",
        subject: `SYNTHETIC TQL load room ${roomIndex}`,
        questions: [50, 25].map((solution, index) => ({
          type: "estimation",
          question: `SYNTHETIC exact ${solution}`,
          answers: [],
          solutions: [solution],
          cooldown: 2,
          time: -1,
          maxPoints: index === 0 ? 500 : 700,
          options: { inputMode: "input", min: 0, max: 100, step: 1, margin: 1 },
        })),
      },
      owner.token,
    )
    const room = await call(
      "/games",
      { quizzId: quiz.id, requestId: randomUUID() },
      owner.token,
    )
    const manager = await connect(owner.token)
    const observations = []
    const extension = { current: null }
    manager.on("extensions:state", (value) => {
      extension.current = value
    })
    manager.on("game:status", (value) =>
      observations.push({ at: performance.now(), ...value }),
    )
    const joined = waitEvent(manager, "manager:successReconnect")
    manager.emit("manager:reconnect", { gameId: room.gameId })
    await joined
    rooms.push({
      ...room,
      owner,
      manager,
      quizId: quiz.id,
      observations,
      extension,
      roomIndex,
      results: [],
    })
  }
  await series(
    Array.from({ length: roomCount }, (_, index) => index),
    createRoom,
  )
  mark("join-ramp")
  await bounded(
    Array.from({ length: count }, (_, index) => index),
    async (index) => {
      const roomIndex = index % roomCount,
        room = rooms[roomIndex]
      // Alternate scores within each room, independent of which room is selected.
      const playerIndex = Math.floor(index / roomCount)
      const username = `TQL ${roomIndex} ${String(playerIndex).padStart(3, "0")}`
      const started = performance.now()
      const session = await call("/auth/session", {})
      const admission = await call(
        "/games/join",
        { inviteCode: room.inviteCode, username, source: "web" },
        session.token,
      )
      assert.equal(admission.gameId, room.gameId)
      assert(admission.ticket)
      const socket = await connect(session.token)
      const participant = {
        index: playerIndex,
        roomIndex,
        username,
        token: session.token,
        socket,
        status: { name: "SHOW_ROOM" },
        statusHistory: [],
        resultPoints: [],
        accepted: [],
        duplicates: [],
        joinMs: 0,
      }
      socket.on("game:status", (value) => {
        participant.status = value
        participant.statusHistory.push({
          at: performance.now(),
          name: value.name,
          questionNumber: value.data?.questionNumber,
        })

        if (value.name === "SHOW_RESULT") {
          participant.resultPoints.push(value.data)
        }
      })
      const joined = waitEvent(socket, "game:successJoin")
      socket.emit("player:login", { ticket: admission.ticket })
      await joined
      participant.joinMs = performance.now() - started
      participants.push(participant)
    },
  )
  assert.equal(participants.length, count)
  assert.equal(participants.filter((p) => p.socket.connected).length, count)
  async function verifyRoomAudience(room) {
    const check = waitEvent(room.manager, "manager:successReconnect")
    room.manager.emit("manager:reconnect", { gameId: room.gameId })
    const snapshot = await check
    assert.equal(snapshot.players.length, seatsPerRoom)
    assert(
      snapshot.players.every((p) =>
        p.username.startsWith(`TQL ${room.roomIndex} `),
      ),
    )
  }
  await series(rooms, verifyRoomAudience)
  mark("start-rooms")
  // Follow the original explicit host opening, skip-to-lobby and game-start
  // sequence. Each transition is observed from the native server snapshot.
  async function runHostStage(stage) {
    for (const room of rooms) {
      room.manager.emit("manager:startGame", { gameId: room.gameId })
    }
    await until(
      () =>
        rooms.every(
          (room) =>
            room.extension.current?.extras?.presentationLaunch?.stage === stage,
        ),
      `host presentation stage ${stage}`,
      15000,
    )
  }
  await series(["opening", "lobby", "running"], runHostStage)
  await until(
    () => participants.every((p) => p.status.name === "SELECT_ANSWER"),
    "first voting window",
    30000,
  )

  if (load.schemaVersion === 2) {
    roomConcurrencyObservation = {
      at: now(),
      rooms: rooms.map((room) => ({
        roomIndex: room.roomIndex,
        gameId: room.gameId,
        managerConnected: room.manager.connected,
        phase: room.extension.current?.phase,
        connectedParticipants: participants.filter(
          (participant) =>
            participant.roomIndex === room.roomIndex &&
            participant.socket.connected,
        ).length,
      })),
    }
    for (const room of roomConcurrencyObservation.rooms) {
      assert.equal(room.managerConnected, true)
      assert.equal(room.phase, "question")
      assert.equal(room.connectedParticipants, seatsPerRoom)
    }
  }

  const answerRounds = []
  async function runAnswerRound(round) {
    mark(`answer-burst-${round + 1}`)
    const started = performance.now()
    const roundAcks = []
    // All clients emit without a bounded join-ramp throttle, representing synchronized answers.
    await Promise.all(
      participants.map(async (participant) => {
        const room = rooms[participant.roomIndex]
        const correct = (round === 0) === (participant.index % 2 === 0)
        const solution = round === 0 ? 50 : 25
        const value = correct ? solution : 0
        const at = performance.now()
        const payload = { gameId: room.gameId, data: { answerKeys: [value] } }
        const response = await ack(
          participant.socket,
          "player:selectedAnswer",
          payload,
        )
        assert.equal(response.accepted, true)
        participant.accepted.push(response)
        const duplicate = await ack(
          participant.socket,
          "player:selectedAnswer",
          payload,
        )
        assert.equal(duplicate.accepted, false)
        assert(
          ["duplicate_answer", "not_accepting_answers"].includes(
            duplicate.reason,
          ),
          JSON.stringify(duplicate),
        )
        participant.duplicates.push(duplicate)
        roundAcks.push(performance.now() - at)
      }),
    )
    await until(
      () => participants.every((p) => p.resultPoints.length === round + 1),
      "round score fanout",
      20000,
    )
    for (const p of participants) {
      const correct = (round === 0) === (p.index % 2 === 0)
      const result = p.resultPoints[round]
      const maximumPoints = round === 0 ? 500 : 700
      const points = correct ? maximumPoints : 0
      const finalPoints = p.index % 2 === 0 ? 500 : 700
      assert.equal(result.points, points)
      assert.equal(result.myPoints, round === 0 ? points : finalPoints)
    }
    answerRounds.push({
      round: round + 1,
      accepted: roundAcks.length,
      duplicateRejections: participants.length,
      ackIncludingDuplicateMs: stats(roundAcks),
      burstAndResultFanoutMs: performance.now() - started,
    })

    if (round === 0) {
      mark("reconnect-after-score")
      const reconnecting = reconnectingParticipants()
      await bounded(
        reconnecting,
        async (p) => {
          const previousSocketId = p.socket.id
          p.socket.disconnect()
          const socket = await connect(p.token)
          p.socket = socket
          socket.on("game:status", (value) => {
            p.status = value
            p.statusHistory.push({
              at: performance.now(),
              name: value.name,
              questionNumber: value.data?.questionNumber,
            })

            if (value.name === "SHOW_RESULT") {
              p.resultPoints.push(value.data)
            }
          })
          const resumed = waitEvent(socket, "player:successReconnect")
          socket.emit("player:reconnect", { gameId: rooms[p.roomIndex].gameId })
          const state = await resumed
          assert.equal(state.player.username, p.username)
          assert.equal(state.player.points, p.index % 2 === 0 ? 500 : 0)

          if (load.schemaVersion === 2) {
            assert.notEqual(socket.id, previousSocketId)
            reconnectObservations.push({
              roomIndex: p.roomIndex,
              index: p.index,
              username: p.username,
              previousSocketId,
              socketId: socket.id,
              points: state.player.points,
              at: now(),
            })
          }
        },
        5,
      )
      mark("advance-second-question")
      const allVoting = () =>
        participants.every(
          (p) =>
            p.status.name === "SELECT_ANSWER" &&
            p.status.data.questionNumber === 2,
        )
      await repeatWhile(
        8,
        () => !allVoting(),
        async () => {
          for (const room of rooms) {
            const own = participants.filter(
              (p) => p.roomIndex === room.roomIndex,
            )

            if (
              !own.every(
                (p) =>
                  p.status.name === "SELECT_ANSWER" &&
                  p.status.data.questionNumber === 2,
              )
            ) {
              room.manager.emit("manager:advance", { gameId: room.gameId })
            }
          }

          if (
            participants.every(
              (p) =>
                p.status.name === "SELECT_ANSWER" &&
                p.status.data.questionNumber === 2,
            )
          ) {
            return
          }

          await delay(500)
        },
      )
      await until(
        () =>
          participants.every(
            (p) =>
              p.status.name === "SELECT_ANSWER" &&
              p.status.data.questionNumber === 2,
          ),
        "second voting window",
        15000,
      )
    }
  }
  await series([0, 1], runAnswerRound)
  mark("finish-and-persist")
  await repeatWhile(
    12,
    () => !participants.every((p) => p.status.name === "FINISHED"),
    async () => {
      for (const room of rooms) {
        if (
          participants.some(
            (p) =>
              p.roomIndex === room.roomIndex && p.status.name !== "FINISHED",
          )
        ) {
          room.manager.emit("manager:advance", { gameId: room.gameId })
        }
      }
      await delay(500)
    },
  )
  assert(participants.every((p) => p.status.name === "FINISHED"))
  const resultLedgers = []
  async function verifyResultLedger(room) {
    const listing = await call("/results", undefined, room.owner.token)
    const matches = listing.results.filter(
      (row) => row.subject === `SYNTHETIC TQL load room ${room.roomIndex}`,
    )
    assert.equal(matches.length, 1)
    const result = await call(
      `/results/${matches[0].id}`,
      undefined,
      room.owner.token,
    )
    assert.equal(result.quizId, room.quizId)
    assert.equal(result.players.length, seatsPerRoom)
    const expectedPlayers = participants.filter(
      (p) => p.roomIndex === room.roomIndex,
    )
    assert.equal(
      new Set(result.players.map((p) => p.username)).size,
      seatsPerRoom,
    )
    for (const expected of expectedPlayers) {
      const persisted = result.players.find(
        (p) => p.username === expected.username,
      )
      assert(persisted)
      assert.equal(persisted.points, expected.index % 2 === 0 ? 500 : 700)
    }
    assert.equal(result.questions.length, 2)
    for (const [round, question] of result.questions.entries()) {
      assert.equal(question.playerAnswersCount, seatsPerRoom)
      assert.equal(question.playerAnswers.length, seatsPerRoom)
      assert.equal(
        new Set(question.playerAnswers.map((a) => a.playerName)).size,
        seatsPerRoom,
      )
      for (const expected of expectedPlayers) {
        const answer = question.playerAnswers.find(
          (a) => a.playerName === expected.username,
        )
        assert(answer)
        const correct = (round === 0) === (expected.index % 2 === 0)
        assert.equal(answer.correct, correct)
        const maximumPoints = round === 0 ? 500 : 700
        const solution = round === 0 ? 50 : 25
        assert.equal(answer.points, correct ? maximumPoints : 0)
        assert.deepEqual(answer.answerIds, [correct ? solution : 0])
      }
    }
    resultLedgers.push(result)
  }
  await series(rooms, verifyResultLedger)
  assert.equal(errors.length, 0, JSON.stringify(errors))
  Object.assign(receipt, {
    status: "PASS",
    completedAt: now(),
    actualParticipants: participants.length,
    maximumSimultaneousSocketConnectionsIncludingManagers: maxClients,
    answerRounds,
    joinMs: stats(participants.map((p) => p.joinMs)),
    participants: participants.map(publicParticipant),
    resultLedgers,
    reconnects: reconnectingParticipants().length,
    ...matrixObservations(),
    checkpoints,
    health,
    errors,
    hostAfter: { loadavg: loadavg(), availableMemoryBytes: availableMemory() },
  })
} catch (error) {
  failed = true
  Object.assign(receipt, {
    status: String(error.message).includes("RESOURCE_HOLD")
      ? "BLOCKED"
      : "FAIL",
    completedAt: now(),
    error: error.stack ?? String(error),
    phase,
    ...matrixObservations(),
    checkpoints,
    health,
    errors,
    actualParticipants: participants.length,
    participants: participants.map(publicParticipant),
    hostAfter: { loadavg: loadavg(), availableMemoryBytes: availableMemory() },
  })
} finally {
  clearInterval(healthTimer)
  shutdownObservation.disconnectsBegin(sockets.length)
  for (const socket of sockets) {
    socket.disconnect()
  }
  shutdownObservation.disconnectsEnd()

  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((done) => {
      child.once("exit", (code, signal) => {
        receipt.serverExit = { code, signal }
        shutdownObservation.childExited(code, signal)
        done()
      })
    })
    shutdownObservation.signalRequested("SIGTERM")
    const sigtermSent = child.kill("SIGTERM")
    const timer = setTimeout(() => {
      shutdownObservation.guardFired()
      const sigkillSent = child.kill("SIGKILL")
      shutdownObservation.guardSignalSent(sigkillSent)
    }, 5000)
    shutdownObservation.signalSent(sigtermSent)
    await exited
    clearTimeout(timer)
  }

  if (process.env.TQL_SHUTDOWN_OBSERVE === "1") {
    receipt.shutdownDiagnostic = shutdownObservation.writeAfterExit(child)
  }

  if (ownedConfig && existsSync(join(config, "tql-load-owned"))) {
    rmSync(config, { recursive: true, force: true })
  }

  const monitor = join(output, "server-metrics.ndjson")

  if (existsSync(monitor)) {
    const samples = readFileSync(monitor, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((row) => JSON.parse(row))
    const active = samples.filter(
      (row) => !["startup", "warmup"].includes(row.phase),
    )
    receipt.serverResources = {
      samples: samples.length,
      activeSamples: active.length,
      maxRssBytes: Math.max(0, ...active.map((row) => row.memory.rss)),
      activeCpuMs: active.reduce((n, row) => n + row.cpuMs, 0),
      perSecondEventLoopP99Ms: stats(
        active.map((row) => row.eventLoopDelayMs.p99),
      ),
      largestEventLoopDelayMs: Math.max(
        0,
        ...active.map((row) => row.eventLoopDelayMs.max),
      ),
    }
  }

  receipt.httpHealthLatencyMs = stats(health.map((row) => row.durationMs))
  receipt.httpHealthFailures = health.filter((row) => !row.ok).length
  writeFileSync(
    join(output, "socket-load.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  )
}

console.log(
  JSON.stringify({
    status: receipt.status,
    participants: receipt.actualParticipants,
    phase: receipt.phase,
    error: receipt.error,
    joinMs: receipt.joinMs,
    answerRounds: receipt.answerRounds,
    serverResources: receipt.serverResources,
    httpHealthLatencyMs: receipt.httpHealthLatencyMs,
  }),
)
process.exitCode = failed ? 1 : 0
