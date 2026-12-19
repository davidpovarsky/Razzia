import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import { clearToken, ensureSession } from "@razzia/web/lib/session"
import type { ManagedClientSessionResponse } from "@razzia/common/types/managed-clients"
import {
  isManagedClientMode,
  isManagedClientRoomPath,
  managedClientHeaders,
  notifyManagedClientExpired,
} from "@razzia/web/lib/managed-client-session"
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { io, Socket } from "socket.io-client"

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface SocketContextValue {
  socket: TypedSocket
  isConnected: boolean
  clientId: string
  connect: (gameId: string) => void
  disconnect: () => void
  reconnect: () => void
}

const MAX_AUTH_RETRIES = 2
let socketGameId: string | undefined

export const socketClient: TypedSocket = io("/", {
  path: "/ws",
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  closeOnBeforeunload: true,
  auth: (cb) => {
    if (isManagedClientMode()) {
      cb({ managedClient: true })

      return
    }

    ensureSession()
      .then((session) =>
        cb(
          isManagedClientMode()
            ? { managedClient: true }
            : { token: session.token },
        ),
      )
      .catch(() =>
        cb(isManagedClientMode() ? { managedClient: true } : { token: "" }),
      )
  },
})

if (typeof window !== "undefined") {
  ;(window as unknown as { __socket: typeof socketClient }).__socket =
    socketClient
}

const SocketContext = createContext<SocketContextValue>({
  socket: socketClient,
  isConnected: false,
  clientId: "",
  connect: () => {
    /* Empty */
  },
  disconnect: () => {
    /* Empty */
  },
  reconnect: () => {
    /* Empty */
  },
})

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const [isConnected, setIsConnected] = useState(false)
  const [clientId, setClientId] = useState("")
  const { t } = useTranslation()

  useEffect(() => {
    const controller = new AbortController()

    if (isManagedClientMode()) {
      void fetch("/api/client-access/session", {
        headers: managedClientHeaders(),
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            if (
              response.status === 401 &&
              isManagedClientRoomPath(window.location.pathname)
            ) {
              notifyManagedClientExpired()
            }

            return
          }

          const session =
            (await response.json()) as ManagedClientSessionResponse

          if (!controller.signal.aborted) {
            setClientId(session.client.id)
          }
        })
        .catch(() => undefined)
    } else {
      void ensureSession()
        .then((session) => {
          if (!controller.signal.aborted && !isManagedClientMode()) {
            setClientId(session.clientId)
          }
        })
        .catch(() => undefined)
    }

    return () => controller.abort()
  }, [])

  useEffect(() => {
    let authRetries = 0

    const handleConnect = () => {
      authRetries = 0
      setIsConnected(true)
    }

    const handleDisconnect = (reason: string) => {
      setIsConnected(false)

      if (isManagedClientMode() && reason === "io server disconnect") {
        notifyManagedClientExpired()
      }
    }

    const handleError = (err: Error & { data?: { code?: string } }) => {
      console.error("Connection error:", err.message)

      const code = err.data?.code

      if (isManagedClientMode()) {
        if (
          code?.startsWith("TOKEN_") ||
          code?.startsWith("CLIENT_") ||
          code === "client-session-expired"
        ) {
          socketClient.disconnect()
          notifyManagedClientExpired()
        }

        return
      }

      if (!code?.startsWith("TOKEN_")) {
        return
      }

      if (authRetries >= MAX_AUTH_RETRIES) {
        toast.error(t("errors:auth.sessionFailed"))

        return
      }

      authRetries += 1
      clearToken()

      ensureSession()
        .then((session) => {
          if (!isManagedClientMode()) {
            setClientId(session.clientId)
          }

          socketClient.connect()
        })
        .catch(() => {
          if (!isManagedClientMode()) {
            toast.error(t("errors:auth.sessionFailed"))
          }
        })
    }

    socketClient.on("connect", handleConnect)
    socketClient.on("disconnect", handleDisconnect)
    socketClient.on("connect_error", handleError)

    return () => {
      socketClient.off("connect", handleConnect)
      socketClient.off("disconnect", handleDisconnect)
      socketClient.off("connect_error", handleError)
      socketClient.disconnect()
    }
  }, [t])

  const connect = useCallback((gameId: string) => {
    if (socketGameId !== gameId) {
      // Engine.IO chooses the backend before Socket.IO auth or room events run.
      socketClient.disconnect()
      socketGameId = gameId
      socketClient.io.opts.query = { gameId }
    }

    if (!socketClient.connected) {
      socketClient.connect()
    }
  }, [])

  const disconnect = useCallback(() => {
    socketClient.disconnect()
  }, [])

  const reconnect = useCallback(() => {
    socketClient.disconnect()
    socketClient.connect()
  }, [])

  return (
    <SocketContext.Provider
      value={{
        socket: socketClient,
        isConnected,
        clientId,
        connect,
        disconnect,
        reconnect,
      }}
    >
      {children}
    </SocketContext.Provider>
  )
}

export const useSocket = () => useContext(SocketContext)

export const useEvent = <E extends keyof ServerToClientEvents>(
  event: E,
  callback: ServerToClientEvents[E],
) => {
  const { socket } = useSocket()

  useEffect(() => {
    // oxlint-disable-next-line no-explicit-any, no-unsafe-argument
    socket.on(event, callback as any)

    return () => {
      // oxlint-disable-next-line no-explicit-any, no-unsafe-argument
      socket.off(event, callback as any)
    }
  }, [socket, event, callback])
}
