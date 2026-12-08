import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createServer, type AddressInfo } from "node:net"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { io, type Socket } from "socket.io-client"
import { expect, it } from "vitest"

const root = fileURLToPath(new URL("../../../", import.meta.url))
const config = join(root, "packages/e2e/.config")
const fixture = join(root, "extensions/qa/site-fixture-server.ts")
const marker = join(config, "tql-fixture-shutdown-owned")

interface ShutdownObservationRecord {
  schemaVersion: number
  sequence: number
  stage: string
  runId: string
  sourceCommit: string
  observerModuleSha256: string
  pid: number
  parentPid: number
  at: string
  monotonicNs: string
}

interface Exit {
  code: number | null
  signal: NodeJS.Signals | null
}
interface ActivityRow {
  eventId: string
  name: string
  occurredAt: string
}
const activitySnapshot = (): { rows: ActivityRow[]; pending: number } => {
  const db = new DatabaseSync(join(config, "tadazz-activity.sqlite"), {
    readOnly: true,
  })

  try {
    const rows = db
      .prepare(
        `
      SELECT event_id AS eventId,name,json_extract(payload,'$.occurredAt') AS occurredAt
      FROM activity_events
      UNION ALL
      SELECT event_id AS eventId,name,json_extract(payload,'$.occurredAt') AS occurredAt
      FROM activity_outbox
    `,
      )
      .all()
      .map((row) => ({
        eventId: String(row.eventId),
        name: String(row.name),
        occurredAt: String(row.occurredAt),
      }))
    const pending = db
      .prepare("SELECT count(*) AS n FROM activity_outbox")
      .get()

    return { rows, pending: Number(pending?.n ?? 0) }
  } finally {
    db.close()
  }
}
const socketEvent = (socket: Socket, name: string) =>
  new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Missing native event: ${name}`)),
      5000,
    )
    socket.once(name, (value: unknown) => {
      clearTimeout(timer)
      resolve(value)
    })
  })

async function unusedPort() {
  const probe = createServer()
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", resolve)
  })
  const { port } = probe.address() as AddressInfo
  await new Promise<void>((resolve, reject) => {
    probe.close((error) => (error ? reject(error) : resolve()))
  })

  return port
}

it.each(["SIGTERM", "SIGINT"] as const)(
  "real fixture %s preserves genuine disconnect facts without manufacturing shutdown disconnects",
  async (signal) => {
    expect(existsSync(config), "Preserve any existing fixture config").toBe(
      false,
    )
    const owner = randomUUID()
    const observeShutdown = process.env.TQL_SHUTDOWN_OBSERVE === "1"
    const sourceCommit = process.env.TQL_SHUTDOWN_SOURCE
    const evidenceRoot = process.env.TQL_SHUTDOWN_TEST_EVIDENCE

    if (observeShutdown) {
      expect(sourceCommit, "Exact instrumented source is required").toMatch(
        /^[0-9a-f]{40}$/u,
      )
      expect(
        evidenceRoot,
        "Separate private evidence directory is required",
      ).toMatch(/^\//u)
    }

    const shutdownDirectory = evidenceRoot
      ? join(evidenceRoot, signal)
      : undefined
    const shutdownEnvironment: NodeJS.ProcessEnv = observeShutdown
      ? {
          TQL_LOAD_ISOLATED: "1",
          TQL_SHUTDOWN_OBSERVE: "1",
          TQL_SHUTDOWN_SOURCE: sourceCommit,
          TQL_SHUTDOWN_DIRECTORY: shutdownDirectory,
          TQL_SHUTDOWN_RUN: owner,
          TQL_SHUTDOWN_PARENT_PID: String(process.pid),
        }
      : {}
    const port = await unusedPort()
    const api = `http://127.0.0.1:${port}`
    mkdirSync(config, { recursive: true, mode: 0o700 })
    writeFileSync(marker, owner)
    const sockets: Socket[] = []
    const child = spawn(
      process.execPath,
      [
        "--import",
        join(root, "extensions/node_modules/tsx/dist/loader.mjs"),
        fixture,
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          NODE_ENV: "test",
          CONFIG_PATH: config,
          SOCKET_PORT: String(port),
          MANAGER_PASSWORD: "e2e-password",
          JWT_SECRET: "quality-lab-isolated-native-engine-secret-only",
          GAME_SPEED: "1",
          TADAZZ_ACCOUNTS_ENABLED: "false",
          TADAZZ_BILLING_ENABLED: "false",
          TADAZZ_ACTIVITY_ENABLED: "true",
          TADAZZ_ACTIVITY_ENVIRONMENT: "test",
          ...shutdownEnvironment,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
    let serverLog = ""
    let lastHealth = "not requested"
    child.stdout.on("data", (data: Buffer) => {
      serverLog += data.toString()
    })
    child.stderr.on("data", (data: Buffer) => {
      serverLog += data.toString()
    })
    const exited = new Promise<Exit>((resolve, reject) => {
      child.once("error", reject)
      child.once("exit", (code, reason) => resolve({ code, signal: reason }))
    })
    const waitFor = async (check: () => boolean | Promise<boolean>) => {
      const deadline = Date.now() + 15000

      while (Date.now() < deadline) {
        if (await check()) {
          return
        }

        if (child.exitCode !== null || child.signalCode !== null) {
          throw new Error(`Original fixture exited early: ${serverLog}`)
        }

        await delay(20)
      }

      throw new Error(
        `Original fixture condition timed out at ${api}, last health=${lastHealth}: ${serverLog}`,
      )
    }
    const request = async <T>(
      path: string,
      body?: unknown,
      token?: string,
    ): Promise<T> => {
      const response = await fetch(`${api}/api${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Origin: api,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(5000),
      })
      expect(response.ok, `Original HTTP ${path}: ${response.status}`).toBe(
        true,
      )

      return response.json() as Promise<T>
    }
    const connect = async (token: string) => {
      const socket = io(api, {
        path: "/ws",
        auth: { token },
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
        autoConnect: false,
      })
      sockets.push(socket)
      const connected = socketEvent(socket, "connect")
      socket.connect()
      await connected

      return socket
    }

    try {
      await waitFor(async () => {
        try {
          const response = await fetch(`${api}/api/health`, {
            signal: AbortSignal.timeout(500),
          })
          lastHealth = `${response.status}: ${(await response.text()).slice(0, 200)}`

          return response.ok
        } catch (error) {
          lastHealth = String(error)

          return false
        }
      })
      const manager = await request<{ token: string }>("/auth/manager", {
        password: "e2e-password",
      })
      const quiz = await request<{ id: string }>(
        "/quizz",
        {
          gameMode: "quiz",
          subject: "SYNTHETIC TQL fixture shutdown",
          questions: [
            {
              type: "estimation",
              question: "SYNTHETIC exact 50",
              answers: [],
              solutions: [50],
              cooldown: 2,
              time: -1,
              maxPoints: 500,
              options: {
                inputMode: "input",
                min: 0,
                max: 100,
                step: 1,
                margin: 1,
              },
            },
          ],
        },
        manager.token,
      )
      const room = await request<{ gameId: string; inviteCode: string }>(
        "/games",
        {
          quizzId: quiz.id,
          requestId: randomUUID(),
        },
        manager.token,
      )
      const host = await connect(manager.token)
      const hosting = socketEvent(host, "manager:successReconnect")
      host.emit("manager:reconnect", { gameId: room.gameId })
      await hosting
      const players: Socket[] = []
      for (const index of [0, 1, 2]) {
        const session = await request<{ token: string }>("/auth/session", {})
        const admission = await request<{ gameId: string; ticket: string }>(
          "/games/join",
          {
            inviteCode: room.inviteCode,
            username: `SYNTHETIC shutdown ${index}`,
            source: "web",
          },
          session.token,
        )
        expect(admission.gameId).toBe(room.gameId)
        const player = await connect(session.token)
        const joined = socketEvent(player, "game:successJoin")
        player.emit("player:login", { ticket: admission.ticket })
        await joined
        players.push(player)
      }
      expect(
        activitySnapshot().rows.filter((row) => row.name === "player.joined"),
      ).toHaveLength(3)
      players[0].disconnect()
      await waitFor(
        () =>
          activitySnapshot().rows.filter(
            (row) => row.name === "player.disconnected",
          ).length === 1,
      )
      const before = activitySnapshot()
      const genuine = before.rows.filter(
        (row) => row.name === "player.disconnected",
      )
      expect(genuine).toHaveLength(1)
      expect(Number.isFinite(Date.parse(genuine[0].occurredAt))).toBe(true)
      expect(
        players[1].connected && players[2].connected && host.connected,
      ).toBe(true)

      const started = performance.now()
      const force = setTimeout(() => child.kill("SIGKILL"), 5000)
      child.kill(signal)
      const exit = await exited
      clearTimeout(force)
      const after = activitySnapshot()
      const disconnectedAfter = after.rows.filter(
        (row) => row.name === "player.disconnected",
      )
      console.info(
        JSON.stringify({
          type: "real-fixture-shutdown",
          signal,
          exit,
          shutdownMs: performance.now() - started,
          fixtureSha256: createHash("sha256")
            .update(readFileSync(fixture))
            .digest("hex"),
          joinedPlayers: 3,
          stillConnectedAtStop: 2,
          genuineBefore: genuine,
          disconnectedAfter,
          pendingBefore: before.pending,
          pendingAfter: after.pending,
        }),
      )
      expect(exit).toEqual({ code: 0, signal: null })
      expect(
        after.rows.filter((row) => row.name === "player.joined"),
      ).toHaveLength(3)
      expect(
        disconnectedAfter,
        "Server shutdown must not invent extra player-disconnected facts",
      ).toEqual(genuine)
      expect(
        after.pending,
        "Small durable Activity outbox is drained by production shutdown",
      ).toBe(0)

      if (observeShutdown && shutdownDirectory) {
        // Every diagnostic read below occurs after the original actual exit.
        // Child records live outside config, including when an assertion fails.
        const file = join(shutdownDirectory, "server.ndjson")
        expect(lstatSync(shutdownDirectory).mode & 0o7777).toBe(0o700)
        expect(lstatSync(file).mode & 0o7777).toBe(0o600)
        const raw = readFileSync(file, "utf8")
        expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(16 * 1024)
        expect(raw.endsWith("\n")).toBe(true)
        const records = raw
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line) as ShutdownObservationRecord)
        const expectedStages = [
          "signals-armed",
          "handler-enter",
          "registry-returned",
          "reconciliation-returned",
          "activity-returned",
          "io-close-returned",
          "server-close-returned",
          "before-exit",
        ]
        expect(records.map((record) => record.stage)).toEqual(expectedStages)
        const observerHash = createHash("sha256")
          .update(
            readFileSync(
              join(root, "scripts/qa/socket_shutdown_observation.mjs"),
            ),
          )
          .digest("hex")
        let previous = -1n
        for (const [index, record] of records.entries()) {
          expect(record).toMatchObject({
            schemaVersion: 1,
            sequence: index,
            runId: owner,
            sourceCommit,
            observerModuleSha256: observerHash,
            pid: child.pid,
            parentPid: process.pid,
          })
          expect(record.monotonicNs).toMatch(/^[0-9]{1,24}$/u)
          expect(Number.isFinite(Date.parse(record.at))).toBe(true)
          const current = BigInt(record.monotonicNs)
          expect(current >= previous).toBe(true)
          previous = current
        }
        console.info(
          JSON.stringify({
            type: "real-fixture-shutdown-observation",
            diagnosticOnly: true,
            signal,
            stages: expectedStages,
            actualExit: exit,
            sourceCommit,
            observerModuleSha256: observerHash,
            originalAcceptanceOverridden: false,
          }),
        )
      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL")
        await exited
      }

      for (const socket of sockets) {
        socket.disconnect()
      }

      if (existsSync(marker) && readFileSync(marker, "utf8") === owner) {
        rmSync(config, { recursive: true, force: true })
      }
    }
  },
  30000,
)
