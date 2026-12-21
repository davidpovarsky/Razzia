import { afterAll, beforeAll, expect, vi } from "vitest"
import { createAdaptorServer } from "@hono/node-server"
import { io as connect, type Socket as ClientSocket } from "socket.io-client"
import { app, createSocketServer } from "@razzia/socket/app"
import {
  getAccountDb,
  closeAccountDb,
} from "@razzia/socket/services/account-db"
import { ensureAccountStorage } from "@razzia/socket/services/account-directory"
import { mintToken } from "@razzia/socket/services/auth"
import { requireBilling, closeBilling } from "@razzia/socket/services/billing"
import { withAccount } from "@razzia/socket/services/account-scope"
import { saveQuizz } from "@razzia/socket/services/config"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import Registry from "@razzia/socket/services/registry"
import { SESSION_ROLES, EVENTS } from "@razzia/common/constants"
import {
  EXTENSION_EVENTS,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import { recordPurchase } from "../../../../extensions/src/server/billing/purchases"
import { plan } from "../../../../extensions/src/server/billing/test-fixture"

const server = createAdaptorServer({ fetch: app.fetch })
let sockets: ReturnType<typeof createSocketServer> | undefined = undefined
let address = ""
const clients: ClientSocket[] = []
const http = (path: string, token: string, body?: unknown) =>
  fetch(`${address}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const waitFor = (socket: ClientSocket, event: string) =>
  new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener)
      reject(new Error(`Missing ${event}`))
    }, 5000)
    const listener = (data: unknown) => {
      clearTimeout(timer)
      resolve(data)
    }
    socket.once(event, listener)
  })
async function client(token: string) {
  const socket = connect(address, {
    path: "/ws",
    auth: { token },
    transports: ["websocket"],
    autoConnect: false,
  })
  clients.push(socket)
  const connected = Promise.race([
    waitFor(socket, "connect"),
    new Promise<never>((_resolve, reject) => {
      socket.once("connect_error", reject)
    }),
  ])
  socket.connect()
  await connected

  return socket
}
async function fixture(seats: number) {
  const tenant = crypto.randomUUID()
  getAccountDb()
    .prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,0)")
    .run(
      tenant,
      `${tenant}@example.invalid`,
      "unused",
      "unused",
      Date.now(),
      Date.now(),
    )
  ensureAccountStorage(tenant)
  const { token } = await mintToken(tenant, SESSION_ROLES.MANAGER)
  const quiz = (
    await withAccount(tenant, () =>
      saveQuizz({
        ...createQuizz([createQuestion({ time: 60 })]),
        subject: `TQL ${seats} ${tenant}`,
      }),
    )
  ).id
  const grantId = `tql-${tenant}`
  recordPurchase(requireBilling().database, {
    id: grantId,
    tenantId: tenant,
    plan: {
      ...plan,
      id: `single-${seats}`,
      participants: seats,
      phoneMinutes: 0,
    },
    startsAt: Date.now(),
    expiresAt: null,
    transactionId: `fixture:${tenant}`,
    sourceQuizId: quiz,
  })

  return { tenant, token, quiz, grantId }
}
async function room(
  token: string,
  quiz: string,
  mode: "live" | "practice" = "live",
) {
  const response = await http("/games", token, {
    quizzId: quiz,
    mode,
    requestId: crypto.randomUUID(),
  })
  expect(response.status).toBe(201)
  const created = (await response.json()) as {
    gameId: string
    inviteCode: string
  }
  const native = Registry.getInstance().getGameById(created.gameId)

  if (!native) {
    throw new Error("Native room was not registered")
  }

  return { ...created, native }
}
async function hostStart(token: string, gameId: string) {
  const host = await client(token)
  let state: ExtensionStateEnvelope | undefined = undefined
  const stage = () =>
    (state?.extras.presentationLaunch as { stage?: string } | undefined)?.stage
  host.on(EXTENSION_EVENTS.STATE, (value: ExtensionStateEnvelope) => {
    state = value
  })
  const reconnected = waitFor(host, EVENTS.MANAGER.SUCCESS_RECONNECT)
  host.emit(EVENTS.MANAGER.RECONNECT, { gameId })
  await reconnected
  await vi.waitFor(() => expect(stage()).toBe("standby"))
  const advance = async (expected: string) => {
    host.emit(EVENTS.MANAGER.START_GAME, { gameId })
    await vi.waitFor(() => expect(stage()).toBe(expected))
  }
  await advance("opening")
  await advance("lobby")
  host.emit(EVENTS.MANAGER.START_GAME, { gameId })
  await vi.waitFor(() =>
    expect(
      requireBilling()
        .database.sql.prepare(
          "SELECT started_at FROM billing_games WHERE game_id=?",
        )
        .get(gameId)?.started_at,
    ).toBeTypeOf("number"),
  )

  return host
}
beforeAll(async () => {
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "true")
  vi.stubEnv("TADAZZ_BILLING_LEGACY_BEFORE", "0")
  vi.stubEnv("PADDLE_ENVIRONMENT", "sandbox")
  vi.stubEnv("RESEND_API_KEY", "synthetic-unused")
  vi.stubEnv("TADAZZ_AUTH_EMAIL_FROM", "test@example.invalid")
  sockets = createSocketServer(server)
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  address = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(async () => {
  clients.forEach((socket) => {
    socket.disconnect()
  })
  Registry.getInstance().cleanup()

  if (sockets) {
    const activeSockets = sockets
    await new Promise<void>((resolve) => {
      void activeSockets.close(() => resolve())
    })
  }

  closeBilling()
  closeAccountDb()
  vi.unstubAllEnvs()
})

async function createOwnedQuiz(tenant: string, subject: string) {
  return (
    await withAccount(tenant, () =>
      saveQuizz({ ...createQuizz([createQuestion()]), subject }),
    )
  ).id
}

export { client, fixture, hostStart, http, room, waitFor, createOwnedQuiz }
