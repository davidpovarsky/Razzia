import { useSyncExternalStore } from "react"

function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

const listeners = new Map<string, Set<() => void>>()
const reactListeners = new Set<() => void>()

type Ack = (value: { success: boolean; error?: string }) => void

export const sent: Array<{
  event: string
  command: unknown
  ack?: Ack
  buffered: boolean
}> = []

function isClockCallback(value: unknown): value is (now: number) => void {
  return typeof value === "function"
}

export const socket = {
  connected: true,
  emit(event: string, command: unknown, ack?: Ack) {
    if (event === "extensions:clock") {
      if (!isClockCallback(command)) {
        throw new TypeError("Clock fixture callback must be callable")
      }

      command(Date.now())

      return
    }

    sent.push({ event, command, ack, buffered: !socket.connected })
  },
  on(event: string, handler: () => void) {
    if (!listeners.has(event)) {
      listeners.set(event, new Set())
    }

    requireFixtureValue(
      listeners.get(event),
      "Missing fixture listener set",
    ).add(handler)
  },
  off(event: string, handler: () => void) {
    listeners.get(event)?.delete(handler)
  },
}

export function setConnected(connected: boolean, notify = true) {
  socket.connected = connected

  if (!notify) {
    return
  }

  listeners.get(connected ? "connect" : "disconnect")?.forEach((fn) => {
    fn()
  })
  reactListeners.forEach((fn) => {
    fn()
  })
}

export function useSocket() {
  const isConnected = useSyncExternalStore(
    (listener) => {
      reactListeners.add(listener)

      return () => reactListeners.delete(listener)
    },
    () => socket.connected,
  )

  return {
    socket,
    isConnected,
    clientId: "synthetic-manager",
    connect: () => setConnected(true),
    disconnect: () => setConnected(false),
    reconnect: () => {
      setConnected(false)
      setConnected(true)
    },
  }
}

export const useEvent = () => undefined
