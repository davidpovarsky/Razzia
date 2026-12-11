import { useSyncExternalStore } from "react"

const listeners = new Map<string, Set<() => void>>()
const reactListeners = new Set<() => void>()

export const sent: any[] = []

export const socket = {
  connected: true,
  emit(event: string, command: any, ack?: (value: any) => void) {
    if (event === "extensions:clock") {
      command(Date.now())

      return
    }

    sent.push({ event, command, ack, buffered: !socket.connected })
  },
  on(event: string, handler: () => void) {
    if (!listeners.has(event)) {
      listeners.set(event, new Set())
    }

    listeners.get(event)!.add(handler)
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
