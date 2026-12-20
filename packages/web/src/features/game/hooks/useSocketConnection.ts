import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useEffect } from "react"

const DISCONNECT_DELAY_MS = 1000

let disconnectTimer: ReturnType<typeof setTimeout> | null = null
let latestConnection = 0

export const useSocketConnection = (gameId: string) => {
  const { connect, disconnect } = useSocket()

  useEffect(() => {
    if (disconnectTimer) {
      clearTimeout(disconnectTimer)
      disconnectTimer = null
    }

    const connection = ++latestConnection
    connect(gameId)

    return () => {
      if (connection !== latestConnection) {
        return
      }

      disconnectTimer = setTimeout(() => {
        disconnectTimer = null
        disconnect()
      }, DISCONNECT_DELAY_MS)
    }
  }, [connect, disconnect, gameId])
}
