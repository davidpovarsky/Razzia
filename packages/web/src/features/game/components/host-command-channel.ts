import type { ExtensionCommandAck } from "@razzia/common/types/game/socket"
import {
  EXTENSION_EVENTS,
  type ExtensionCommand,
} from "@razzia/extensions/core"

export const HOST_COMMAND_TIMEOUT_MS = 3000

// Distribute over the protocol union so each action keeps its own payload contract.
type WithoutEnvelope<Command> = Command extends ExtensionCommand
  ? Omit<Command, "v" | "gameId" | "requestId">
  : never

export type HostCommandInput = WithoutEnvelope<ExtensionCommand>

export type HostCommandFailure = "disconnected" | "rejected" | "timeout" | null

export interface HostCommandTransport {
  readonly connected: boolean
  emit(
    event: typeof EXTENSION_EVENTS.COMMAND,
    command: ExtensionCommand,
    ack: (result: ExtensionCommandAck) => void,
  ): unknown
  on(event: "connect" | "disconnect", listener: () => void): unknown
  off(event: "connect" | "disconnect", listener: () => void): unknown
}

interface PendingCommand {
  requestId: string
  timer: ReturnType<typeof setTimeout>
}

/** One room/socket channel, shared by visible controls and the mounted keyboard owner. */
export function createHostCommandChannel(
  transport: HostCommandTransport,
  gameId: string,
  onUnused?: () => void,
) {
  let snapshot = {
    isConnected: transport.connected,
    connectionGeneration: 0,
    isPending: false,
    error: null as HostCommandFailure,
  }
  const listeners = new Set<() => void>()
  const pending: {
    mutation: PendingCommand | null
    history: PendingCommand | null
  } = { mutation: null, history: null }
  const failures: {
    mutation: HostCommandFailure
    history: HostCommandFailure
  } = { mutation: null, history: null }
  const publish = (next: typeof snapshot) => {
    if (
      next.isConnected === snapshot.isConnected &&
      next.connectionGeneration === snapshot.connectionGeneration &&
      next.isPending === snapshot.isPending &&
      next.error === snapshot.error
    ) {
      return
    }

    snapshot = next
    listeners.forEach((listener) => {
      listener()
    })
  }
  const clearPending = () => {
    for (const kind of ["mutation", "history"] as const) {
      const request = pending[kind]

      if (request) {
        clearTimeout(request.timer)
      }

      pending[kind] = null
      failures[kind] = null
    }
  }
  const disconnected = () => {
    clearPending()
    publish({
      isConnected: false,
      // Retain a connection boundary even when React batches disconnect/reconnect.
      connectionGeneration: snapshot.connectionGeneration + 1,
      isPending: false,
      error: "disconnected",
    })
  }
  const connected = () =>
    publish({ ...snapshot, isConnected: transport.connected, error: null })
  const subscribe = (listener: () => void) => {
    listeners.add(listener)

    if (listeners.size === 1) {
      transport.on("connect", connected)
      transport.on("disconnect", disconnected)
      connected()
    }

    return () => {
      listeners.delete(listener)

      if (listeners.size === 0) {
        transport.off("connect", connected)
        transport.off("disconnect", disconnected)
        clearPending()
        snapshot = {
          ...snapshot,
          isConnected: transport.connected,
          isPending: false,
          error: null,
        }
        onUnused?.()
      }
    }
  }
  const sendCommand = (command: HostCommandInput): boolean => {
    if (!gameId || listeners.size === 0) {
      return false
    }

    // Never enter Socket.IO's offline send buffer. A reconnect requires a new deliberate action.
    if (!transport.connected) {
      disconnected()

      return false
    }

    const kind = command.action === "VIEW_HISTORY" ? "history" : "mutation"

    if (kind === "mutation" && pending.mutation) {
      return false
    }

    // History browsing remains independent of the live action lock; only its latest response matters.
    if (pending[kind]) {
      clearTimeout(pending[kind].timer)
    }

    const requestId = `host-${command.action}-${Date.now()}-${crypto.randomUUID()}`
    failures[kind] = null

    if (kind === "mutation") {
      failures.history = null
    }

    const finish = (error: HostCommandFailure) => {
      if (pending[kind]?.requestId !== requestId) {
        return
      }

      clearTimeout(pending[kind].timer)
      pending[kind] = null
      failures[kind] = error
      publish({
        ...snapshot,
        isConnected: transport.connected,
        isPending: Boolean(pending.mutation),
        // A separate history response must never dismiss a failed live action.
        error: failures.mutation ?? failures.history,
      })
    }
    // Install before emit: an immediate ACK must not leave a stray timeout behind.
    pending[kind] = {
      requestId,
      timer: setTimeout(() => finish("timeout"), HOST_COMMAND_TIMEOUT_MS),
    }
    publish({
      ...snapshot,
      isConnected: true,
      isPending: Boolean(pending.mutation),
      error: failures.mutation ?? failures.history,
    })

    try {
      transport.emit(
        EXTENSION_EVENTS.COMMAND,
        {
          ...command,
          v: 1,
          gameId,
          requestId,
        },
        (result) => finish(result.success ? null : "rejected"),
      )

      return true
    } catch {
      finish("rejected")

      return false
    }
  }

  return {
    subscribe,
    sendCommand,
    getSnapshot: () => snapshot,
    hasSubscribers: () => listeners.size > 0,
  }
}

export type HostCommandChannel = ReturnType<typeof createHostCommandChannel>
