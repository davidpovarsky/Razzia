import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EVENTS } from "@razzia/common/constants"
import type { AnswerSubmissionAck } from "@razzia/common/types/game/socket"
import {
  ANSWER_ACK_TIMEOUT_MS,
  createPlayerAnswerChannel,
  type PlayerAnswerScope,
  type PlayerAnswerTransport,
} from "./player-answer-channel"

const first: PlayerAnswerScope = {
  gameId: "room-a",
  epoch: 4,
  questionId: "question-one",
  localQuestionKey: "question-one",
}

function fixture() {
  const listeners = new Map<string, Set<() => void>>()
  const sent: Array<{
    message: Parameters<PlayerAnswerTransport["emit"]>[1]
    ack: (_result: AnswerSubmissionAck) => void
  }> = []
  const transport: PlayerAnswerTransport = {
    connected: true,
    emit: (event, message, ack) => {
      expect(event).toBe(EVENTS.PLAYER.SELECTED_ANSWER)
      sent.push({ message, ack })
    },
    on: (event, callback) => {
      if (!listeners.has(event)) {
        listeners.set(event, new Set())
      }

      listeners.get(event)!.add(callback)
    },
    off: (event, callback) => listeners.get(event)?.delete(callback),
  }
  const channel = createPlayerAnswerChannel(transport)
  const unsubscribe = channel.subscribe(() => undefined)
  channel.updateScope(first, true)
  const connection = (connected: boolean) => {
    transport.connected = connected
    listeners.get(connected ? "connect" : "disconnect")?.forEach((fn) => {
      fn()
    })
  }

  return { channel, transport, sent, connection, unsubscribe }
}

describe("player answer ownership", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("sends the current authoritative identity and settles one accepted callback", () => {
    const { channel, sent, unsubscribe } = fixture()
    const accepted = vi.fn()
    const keys = [0]
    expect(channel.send(first, keys, accepted)).toBe(true)
    keys.push(1)
    expect(sent[0].message).toEqual({
      gameId: "room-a",
      data: { answerKeys: [0], epoch: 4, questionId: "question-one" },
    })
    expect(channel.getSnapshot().pending).toBe(true)
    sent[0].ack({ accepted: true })
    sent[0].ack({ accepted: true })
    expect(accepted).toHaveBeenCalledTimes(1)
    expect(channel.getSnapshot().pending).toBe(false)
    unsubscribe()
  })

  it("does not emit while disconnected, even before React receives the disconnect event", () => {
    const { channel, transport, sent, unsubscribe } = fixture()
    transport.connected = false
    expect(channel.send(first, [0], vi.fn())).toBe(false)
    expect(sent).toHaveLength(0)
    expect(channel.getSnapshot().pending).toBe(false)
    unsubscribe()
  })

  it("admits only one click synchronously, before a pending render", () => {
    const { channel, sent, unsubscribe } = fixture()
    expect(channel.send(first, [0], vi.fn())).toBe(true)
    expect(channel.send(first, [1], vi.fn())).toBe(false)
    expect(sent).toHaveLength(1)
    unsubscribe()
  })

  it("bounds a lost ACK without replay, and a timed-out ACK cannot settle a newer attempt", () => {
    const { channel, sent, unsubscribe } = fixture()
    const oldAccepted = vi.fn()
    const newAccepted = vi.fn()
    channel.send(first, [0], oldAccepted)
    vi.advanceTimersByTime(ANSWER_ACK_TIMEOUT_MS)
    expect(channel.getSnapshot().pending).toBe(false)
    expect(sent).toHaveLength(1)
    expect(channel.send(first, [1], newAccepted)).toBe(true)
    sent[0].ack({ accepted: true })
    expect(channel.getSnapshot().pending).toBe(true)
    expect(oldAccepted).not.toHaveBeenCalled()
    sent[1].ack({ accepted: true })
    expect(newAccepted).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it.each([
    ["Previous epoch", { ...first, epoch: 5 }],
    ["different question", { ...first, questionId: "question-two" }],
    ["different room", { ...first, gameId: "room-b" }],
  ])("ignores successful ACKs from %s without selection or SFX", (_, next) => {
    const { channel, sent, unsubscribe } = fixture()
    const effects = vi.fn()
    channel.send(first, [0], effects)
    channel.updateScope(next, true)
    expect(channel.getSnapshot().pending).toBe(false)
    sent[0].ack({ accepted: true })
    expect(effects).not.toHaveBeenCalled()
    expect(channel.send(first, [0], effects)).toBe(false)
    expect(channel.send(next, [0], effects)).toBe(true)
    unsubscribe()
  })

  it("allows the current question's valid ACK after authoritative WAIT disables new input", () => {
    const { channel, sent, unsubscribe } = fixture()
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    channel.updateScope(first, false)
    expect(channel.send(first, [1], accepted)).toBe(false)
    sent[0].ack({ accepted: true })
    expect(accepted).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it("invalidates old callbacks on disconnect and never replays them at reconnect", () => {
    const { channel, sent, connection, unsubscribe } = fixture()
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    connection(false)
    expect(channel.getSnapshot()).toEqual({ connected: false, pending: false })
    connection(true)
    expect(sent).toHaveLength(1)
    sent[0].ack({ accepted: true })
    expect(accepted).not.toHaveBeenCalled()
    expect(channel.send(first, [1], accepted)).toBe(true)
    sent[1].ack({ accepted: true })
    expect(accepted).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it("ignores an expired question's ACK even when no new request is pending", () => {
    const { channel, sent, unsubscribe } = fixture()
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    channel.updateScope(null, false)
    sent[0].ack({ accepted: true })
    expect(accepted).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("drops unmounted callback ownership and cancels its timeout", () => {
    const { channel, sent, unsubscribe } = fixture()
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    unsubscribe()
    expect(channel.send(first, [1], accepted)).toBe(false)
    sent[0].ack({ accepted: true })
    expect(accepted).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("retains the current WAIT acknowledgement while the room owns the channel, then cancels on room exit", () => {
    const { channel, sent, unsubscribe } = fixture()
    const leaveRoom = channel.subscribe(() => undefined)
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    channel.updateScope(first, false)
    unsubscribe()
    sent[0].ack({ accepted: true })
    expect(accepted).toHaveBeenCalledTimes(1)

    channel.updateScope({ ...first, epoch: 5 }, true)
    channel.send({ ...first, epoch: 5 }, [0], accepted)
    leaveRoom()
    sent[1].ack({ accepted: true })
    expect(accepted).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("a rejection releases input without a selection or submission sound", () => {
    const { channel, sent, unsubscribe } = fixture()
    const accepted = vi.fn()
    channel.send(first, [0], accepted)
    sent[0].ack({ accepted: false, reason: "stale_epoch" })
    expect(accepted).not.toHaveBeenCalled()
    expect(channel.getSnapshot().pending).toBe(false)
    unsubscribe()
  })

  it("preserves unscoped legacy wire compatibility while still isolating local question callbacks", () => {
    const { channel, sent, unsubscribe } = fixture()
    const legacy = { gameId: "legacy-room", localQuestionKey: "1:Question" }
    const accepted = vi.fn()
    channel.updateScope(legacy, true)
    channel.send(legacy, [-2.5], accepted)
    expect(sent[0].message).toEqual({
      gameId: "legacy-room",
      data: { answerKeys: [-2.5] },
    })
    channel.updateScope({ ...legacy, localQuestionKey: "2:Question" }, true)
    sent[0].ack({ accepted: true })
    expect(accepted).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("never sends an incomplete authoritative identity", () => {
    const { channel, sent, unsubscribe } = fixture()
    const partial = {
      gameId: first.gameId,
      epoch: first.epoch,
      localQuestionKey: first.localQuestionKey,
    }
    channel.updateScope(partial, true)
    expect(channel.send(partial, [0], vi.fn())).toBe(false)
    expect(sent).toHaveLength(0)
    unsubscribe()
  })
})
