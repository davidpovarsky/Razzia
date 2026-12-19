import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ExtensionCommandAck } from "@razzia/common/types/game/socket"
import type { ExtensionCommand } from "@razzia/extensions/core"
import {
  createHostCommandChannel,
  HOST_COMMAND_TIMEOUT_MS,
  type HostCommandTransport,
} from "./host-command-channel"

function fixture(initiallyConnected = true) {
  const callbacks = new Map<string, Set<() => void>>()
  const sent: Array<{
    command: ExtensionCommand
    ack: (result: ExtensionCommandAck) => void
  }> = []
  const buffered: ExtensionCommand[] = []
  const socket = {
    connected: initiallyConnected,
    emit: vi.fn<HostCommandTransport["emit"]>((_event, command, ack) => {
      if (!socket.connected) {
        buffered.push(command)
      }

      sent.push({ command, ack })
    }),
    on: (event: string, handler: () => void) => {
      if (!callbacks.has(event)) {
        callbacks.set(event, new Set())
      }

      callbacks.get(event)!.add(handler)
    },
    off: (event: string, handler: () => void) =>
      callbacks.get(event)?.delete(handler),
  } satisfies HostCommandTransport
  const unused = vi.fn()
  const channel = createHostCommandChannel(socket, "owned-qa-room", unused)
  const unsubscribe = channel.subscribe(vi.fn())
  const connect = (value: boolean) => {
    socket.connected = value
    callbacks.get(value ? "connect" : "disconnect")?.forEach((fn) => {
      fn()
    })
  }
  const command = {
    action: "END_ANSWER_TIMER" as const,
    payload: { epoch: 7, questionIndex: 1 },
  }

  return {
    channel,
    socket,
    sent,
    buffered,
    unused,
    unsubscribe,
    connect,
    command,
  }
}

describe("shared host command acknowledgements", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("never buffers a disconnected action or replays it on reconnect", () => {
    const f = fixture(false)
    expect(f.channel.sendCommand(f.command)).toBe(false)
    f.connect(true)
    expect(f.sent).toHaveLength(0)
    expect(f.buffered).toHaveLength(0)
    expect(f.channel.sendCommand(f.command)).toBe(true)
    expect(f.sent).toHaveLength(1)
    f.unsubscribe()
  })

  it("keeps the mutation lock beyond the former fixed 800 ms until its ACK", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    vi.advanceTimersByTime(1000)
    expect(f.channel.getSnapshot().isPending).toBe(true)
    expect(
      f.channel.sendCommand({
        action: "PREVIOUS_SCREEN",
        payload: { epoch: 7, confirmed: true },
      }),
    ).toBe(false)
    f.sent[0].ack({ success: true })
    expect(f.channel.getSnapshot().isPending).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    f.unsubscribe()
  })

  it("retains a reconnect boundary when both connection events occur in one render turn", () => {
    const f = fixture()
    const before = f.channel.getSnapshot()
    f.connect(false)
    f.connect(true)
    expect(f.channel.getSnapshot().isConnected).toBe(true)
    expect(f.channel.getSnapshot().connectionGeneration).toBe(
      before.connectionGeneration + 1,
    )
    expect(f.sent).toHaveLength(0)
    f.unsubscribe()
  })

  it("waits for slow responses, then accepts a late acknowledgement without a replay", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    vi.advanceTimersByTime(4500)
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: true,
      error: null,
    })
    vi.advanceTimersByTime(HOST_COMMAND_TIMEOUT_MS)
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: true,
      error: "timeout",
    })
    expect(f.channel.sendCommand(f.command)).toBe(false)
    expect(f.sent).toHaveLength(1)
    f.sent[0].ack({ success: true })
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: false,
      error: null,
    })
    f.unsubscribe()
  })

  it("only a matching manager state can settle an unacknowledged transition", () => {
    const f = fixture()
    const next = {
      action: "NEXT_SCREEN" as const,
      payload: { epoch: 7, phase: "scene" as const },
    }
    f.channel.sendCommand(next)
    const receipt = { hostMutationReceipt: f.sent[0].command.requestId }
    f.channel.confirmState("other", receipt)
    f.channel.confirmState("owned-qa-room", { hostMutationReceipt: "older" })
    expect(f.channel.getSnapshot().isPending).toBe(true)
    vi.advanceTimersByTime(HOST_COMMAND_TIMEOUT_MS)
    f.channel.confirmState("owned-qa-room", receipt)
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: false,
      error: null,
    })
    f.channel.sendCommand(next)
    f.sent[0].ack({ success: false })
    f.channel.confirmState("owned-qa-room", receipt)
    expect(f.channel.getSnapshot().isPending).toBe(true)
    f.sent[1].ack({ success: true })
    expect(f.channel.sendCommand(next)).toBe(false)
    expect(f.sent).toHaveLength(2)
    f.unsubscribe()
  })

  it("disconnect retires a pending request and its late callback cannot unlock a reconnected request", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    f.connect(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(f.channel.getSnapshot()).toMatchObject({
      isConnected: false,
      isPending: false,
    })
    f.connect(true)
    expect(f.sent).toHaveLength(1)
    f.channel.sendCommand(f.command)
    f.sent[0].ack({ success: true })
    expect(f.channel.getSnapshot().isPending).toBe(true)
    f.unsubscribe()
  })

  it("keeps history browsing independent and does not let its ACK release the live mutation", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    f.channel.sendCommand({
      action: "VIEW_HISTORY",
      payload: { questionIndex: 0, epoch: 7 },
    })
    f.sent[1].ack({ success: true })
    expect(f.channel.getSnapshot().isPending).toBe(true)
    f.sent[0].ack({ success: true })
    expect(f.channel.getSnapshot().isPending).toBe(false)
    f.unsubscribe()
  })

  it("keeps a rejected live action visible when a later history request succeeds", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    f.channel.sendCommand({
      action: "VIEW_HISTORY",
      payload: { questionIndex: 0, epoch: 7 },
    })
    f.sent[0].ack({ success: false, error: "Live action rejected" })
    expect(f.channel.getSnapshot().error).toBe("rejected")
    f.sent[1].ack({ success: true })
    expect(f.channel.getSnapshot().error).toBe("rejected")
    f.channel.sendCommand({ action: "VIEW_HISTORY", payload: {} })
    expect(f.channel.getSnapshot().error).toBe("rejected")
    f.channel.sendCommand(f.command)
    expect(f.channel.getSnapshot().error).toBeNull()
    f.unsubscribe()
  })

  it("a superseded history callback cannot erase a newer failure", () => {
    const f = fixture()
    f.channel.sendCommand({
      action: "VIEW_HISTORY",
      payload: { questionIndex: 0 },
    })
    f.channel.sendCommand({
      action: "VIEW_HISTORY",
      payload: { questionIndex: 1 },
    })
    f.sent[1].ack({ success: false })
    f.sent[0].ack({ success: true })
    expect(f.channel.getSnapshot().error).toBe("rejected")
    expect(vi.getTimerCount()).toBe(0)
    f.unsubscribe()
  })

  it("installs its timeout before emit and cleans a synchronous acknowledgement", () => {
    const f = fixture()
    f.socket.emit.mockImplementation((_event, _command, ack) =>
      ack({ success: true }),
    )
    f.channel.sendCommand(f.command)
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: false,
      error: null,
    })
    expect(vi.getTimerCount()).toBe(0)
    f.unsubscribe()
  })

  it("releases only its own failed mutation and preserves the wire contract", () => {
    const f = fixture()
    f.channel.sendCommand(f.command)
    expect(f.sent[0].command).toMatchObject({
      v: 1,
      gameId: "owned-qa-room",
      action: "END_ANSWER_TIMER",
      payload: { epoch: 7, questionIndex: 1 },
    })
    f.sent[0].ack({ success: false, error: "stale epoch" })
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: false,
      error: "rejected",
    })
    expect(f.channel.sendCommand(f.command)).toBe(true)
    f.unsubscribe()
  })

  it("retains one transport listener while another control owner remains subscribed", () => {
    const f = fixture()
    const second = f.channel.subscribe(vi.fn())
    f.channel.sendCommand(f.command)
    f.unsubscribe()
    expect(f.channel.hasSubscribers()).toBe(true)
    expect(f.channel.getSnapshot().isPending).toBe(true)
    second()
    expect(f.channel.hasSubscribers()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(f.unused).toHaveBeenCalledTimes(1)
    f.sent[0].ack({ success: false })
    expect(f.channel.getSnapshot().error).toBeNull()
  })

  it("cleans a synchronous transport exception and never sends after unmount", () => {
    const f = fixture()
    f.socket.emit.mockImplementation(() => {
      throw new Error("closed")
    })
    expect(f.channel.sendCommand(f.command)).toBe(false)
    expect(f.channel.getSnapshot()).toMatchObject({
      isPending: false,
      error: "rejected",
    })
    expect(vi.getTimerCount()).toBe(0)
    f.unsubscribe()
    expect(f.channel.sendCommand(f.command)).toBe(false)
    expect(f.socket.emit).toHaveBeenCalledTimes(1)
  })
})
