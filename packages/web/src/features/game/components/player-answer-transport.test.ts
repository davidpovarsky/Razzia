import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { io, type Socket } from "socket.io-client"
import { EVENTS } from "@razzia/common/constants"
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import { ANSWER_ACK_TIMEOUT_MS } from "./player-answer-channel"
import { createPlayerAnswerTransport } from "./player-answer-transport"

type Client = Socket<ServerToClientEvents, ClientToServerEvents>
const clients: Client[] = []

function expiredPingSocket(writable = true) {
  // Exercise the installed real Socket.IO emit/ACK/queue implementation without networking.
  const socket: Client = io("http://127.0.0.1:1", {
    autoConnect: false,
    forceNew: true,
  })
  clients.push(socket)
  socket.connected = true
  Object.defineProperty(socket.io, "engine", {
    configurable: true,
    value: { transport: { writable }, _hasPingExpired: () => true },
  })

  return socket
}

describe("native player answer transport", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    for (const socket of clients.splice(0)) {
      socket.connected = false
      Object.defineProperty(socket.io, "engine", { value: undefined })
      socket.disconnect()
    }

    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it("reproduces native buffering when connected is true but the heartbeat expired", () => {
    const socket = expiredPingSocket()
    const message = {
      gameId: "room",
      data: { answerKeys: [0], epoch: 2, questionId: "q" },
    }
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, message)
    expect(socket.connected).toBe(true)
    expect(socket.sendBuffer).toHaveLength(1)
    expect((socket.sendBuffer[0].data as unknown[])[1]).toBe(message)
  })

  it("removes only its exact new vote and bounds its ACK registration without disturbing another queue entry", () => {
    const socket = expiredPingSocket()
    const message = {
      gameId: "room",
      data: { answerKeys: [0], epoch: 2, questionId: "q" },
    }
    const unrelated = { ...message, data: { ...message.data } }
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, unrelated, () => undefined)
    socket.emit("extensions:clock", () => undefined)
    const originalQueue = [...socket.sendBuffer]
    const ackMap = Reflect.get(socket, "acks") as Record<string, unknown>
    const originalAckKeys = Object.keys(ackMap)
    const acknowledge = vi.fn()
    createPlayerAnswerTransport(socket).emit(
      EVENTS.PLAYER.SELECTED_ANSWER,
      message,
      acknowledge,
    )
    expect(socket.sendBuffer).toEqual(originalQueue)
    expect((socket.sendBuffer[0].data as unknown[])[1]).toBe(unrelated)
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith({
      accepted: false,
      reason: "answer_not_connected",
    })
    expect(Object.keys(ackMap)).toHaveLength(originalAckKeys.length + 1)

    vi.advanceTimersByTime(ANSWER_ACK_TIMEOUT_MS)
    expect(Object.keys(ackMap)).toEqual(originalAckKeys)
    expect(socket.sendBuffer).toEqual(originalQueue)
    expect(acknowledge).toHaveBeenCalledTimes(1)
  })

  it("a late native successful ACK cannot supersede the immediate buffered-vote rejection", () => {
    const socket = expiredPingSocket()
    const acknowledge = vi.fn()
    createPlayerAnswerTransport(socket).emit(
      EVENTS.PLAYER.SELECTED_ANSWER,
      {
        gameId: "room",
        data: { answerKeys: [0], epoch: 2, questionId: "q" },
      },
      acknowledge,
    )
    const ackMap = Reflect.get(socket, "acks") as Record<
      string,
      (...args: unknown[]) => void
    >
    Object.values(ackMap)[0](null, { accepted: true })
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith({
      accepted: false,
      reason: "answer_not_connected",
    })
    expect(socket.sendBuffer).toHaveLength(0)
  })

  it("a non-writable transport drops the volatile vote and releases its ACK at the bound", () => {
    const socket = expiredPingSocket(false)
    const acknowledge = vi.fn()
    createPlayerAnswerTransport(socket).emit(
      EVENTS.PLAYER.SELECTED_ANSWER,
      {
        gameId: "room",
        data: { answerKeys: [0], epoch: 2, questionId: "q" },
      },
      acknowledge,
    )
    expect(socket.sendBuffer).toHaveLength(0)
    expect(acknowledge).not.toHaveBeenCalled()
    vi.advanceTimersByTime(ANSWER_ACK_TIMEOUT_MS)
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith({
      accepted: false,
      reason: "answer_ack_unavailable",
    })
    expect(
      Object.keys(Reflect.get(socket, "acks") as Record<string, unknown>),
    ).toHaveLength(0)
  })
})
