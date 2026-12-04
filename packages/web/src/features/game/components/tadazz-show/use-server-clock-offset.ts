import { useEffect, useState } from "react"
import { useSocket } from "../../contexts/socket-context"

/** Use the same midpoint sample for every server-owned presentation clock. */
export function useServerClockOffset(enabled = true) {
  const { socket, isConnected } = useSocket()
  const [serverClockOffset, setServerClockOffset] = useState(0)
  useEffect(() => {
    if (!isConnected || !enabled) {
      return
    }

    let alive = true
    let bestRtt = Infinity
    const sample = () => {
      const sent = Date.now()
      socket.emit("extensions:clock", (serverNow) => {
        const received = Date.now()
        const rtt = received - sent

        if (alive && Number.isFinite(serverNow) && rtt < bestRtt) {
          bestRtt = rtt
          setServerClockOffset(serverNow - (sent + received) / 2)
        }
      })
    }
    sample()
    const second = setTimeout(sample, 250)
    const third = setTimeout(sample, 750)

    return () => {
      alive = false
      clearTimeout(second)
      clearTimeout(third)
    }
  }, [isConnected, socket, enabled])
  return serverClockOffset
}
