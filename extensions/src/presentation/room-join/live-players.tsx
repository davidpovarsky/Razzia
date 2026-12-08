import { useEffect, useMemo, useRef, useState } from "react"
import "./live-players.css"

export interface LobbyPlayerRow {
  id: string
  label: string
  connected: boolean
}

/** Detect *transitions* only. Initial/switch/reconnect snapshots stay still. */
export function newLobbyConnections(
  previous: readonly LobbyPlayerRow[],
  current: readonly LobbyPlayerRow[],
): string[] {
  const byId = new Map(previous.map((player) => [player.id, player.connected]))

  return current
    .filter((player) => player.connected && byId.get(player.id) !== true)
    .map((player) => player.id)
}

export function LiveLobbyPlayers({
  players,
  animate,
  theme,
  tx,
}: {
  players: readonly LobbyPlayerRow[]
  animate: boolean
  theme: "family" | "classic"
  tx: (key: string, fallback: string, vars?: Record<string, unknown>) => string
}) {
  const previous = useRef<readonly LobbyPlayerRow[] | null>(null)
  const timeouts = useRef(new Map<string, number>())
  const [highlights, setHighlights] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const current = useMemo(
    () => players.filter((player) => player.id && player.label.trim()),
    [players],
  )

  useEffect(() => {
    const pending = timeouts.current

    return () => {
      for (const timeout of pending.values()) {
        window.clearTimeout(timeout)
      }
      pending.clear()
    }
  }, [])

  useEffect(() => {
    const changed =
      animate && previous.current
        ? newLobbyConnections(previous.current, current)
        : []
    previous.current = current

    if (changed.length === 0) {
      return
    }

    setHighlights((active) => new Set([...active, ...changed]))
    const pending = timeouts.current
    for (const id of changed) {
      window.clearTimeout(pending.get(id))
      pending.set(
        id,
        window.setTimeout(() => {
          pending.delete(id)
          setHighlights((active) => {
            const remaining = new Set(active)
            remaining.delete(id)

            return remaining
          })
        }, 1100),
      )
    }
  }, [current, animate])

  if (current.length === 0) {
    return null
  }

  return (
    <section
      className={`tdz-live-lobby td-z-${theme}`}
      data-testid="tadazz-lobby-players"
      data-lobby-animation={animate ? "enabled" : "disabled"}
      aria-label={tx("lobbyRegister", "Players")}
    >
      <div className="tdz-live-lobby__summary">
        <strong>{tx("lobbyRegister", "PLAYERS")}</strong>
        <span>
          {tx(
            "lobbyRegisteredConnected",
            "{{connected}} / {{total}} CONNECTED",
            {
              connected: current.filter((player) => player.connected).length,
              total: current.length,
            },
          )}
        </span>
      </div>
      <ul className="tdz-live-lobby__grid">
        {current.map((player) => (
          <li
            key={player.id}
            className="tdz-live-lobby__player"
            data-connected={player.connected}
            data-just-connected={
              animate && player.connected && highlights.has(player.id)
            }
          >
            <i aria-hidden="true" className="tdz-live-lobby__dot" />
            <span dir="auto">{player.label}</span>
            {player.connected && (
              <span aria-label={tx("lobbyPlayerConnected", "Connected")}>
                ✓
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
