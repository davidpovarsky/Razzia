import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { useOptionalShowTheme } from "../show-themes/context"
import { BIG12_DESIGN_ID } from "../../core/big12-scene"
import { isThroughTheYearsTheme } from "../../core/show-themes/through-the-years"
import { isAroundTheWorldTheme } from "../../core/show-themes/around-the-world"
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

export const LOBBY_PAGE_SIZE = 30
const COMPACT_LOBBY_PAGE_SIZE = 18
const LOBBY_PAGE_MS = 8_000

export function uniqueLobbyPlayers(players: readonly LobbyPlayerRow[]) {
  const unique = new Map<string, LobbyPlayerRow>()
  for (const player of players) {
    if (!player.id || !player.label.trim()) {
      continue
    }
    const existing = unique.get(player.id)
    if (!existing || (!existing.connected && player.connected)) {
      unique.set(player.id, player)
    }
  }

  return [...unique.values()]
}

export function lobbyPlayerPage(
  players: readonly LobbyPlayerRow[],
  index: number,
  pageSize = LOBBY_PAGE_SIZE,
) {
  const pages = Math.max(1, Math.ceil(players.length / pageSize))
  const page = Math.min(pages - 1, Math.max(0, index))
  const start = page * pageSize
  const end = Math.min(start + pageSize, players.length)

  return { page, pages, start, end, rows: players.slice(start, end) }
}

export function LiveLobbyPlayers({
  players,
  animate,
  theme,
  tx,
  connectedCount,
}: {
  players: readonly LobbyPlayerRow[]
  animate: boolean
  theme: "family" | "classic"
  connectedCount?: number
  tx: (key: string, fallback: string, vars?: Record<string, unknown>) => string
}) {
  const inferredTheme = useOptionalShowTheme()
  const colors = inferredTheme?.definition.tokens
  const perfectPair = inferredTheme?.definition.id === "perfect-pair"
  const anniversary = isThroughTheYearsTheme(inferredTheme?.definition)
  const world = isAroundTheWorldTheme(inferredTheme?.definition)
  const previous = useRef<readonly LobbyPlayerRow[] | null>(null)
  const timeouts = useRef(new Map<string, number>())
  const [highlights, setHighlights] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const current = useMemo(() => uniqueLobbyPlayers(players), [players])
  const board = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  const [pageIndex, setPageIndex] = useState(0)
  const [latestArrival, setLatestArrival] = useState(0)
  const pageSize = anniversary
    ? (compact ? 12 : 20)
    : (compact ? COMPACT_LOBBY_PAGE_SIZE : perfectPair ? 32 : LOBBY_PAGE_SIZE)
  const { page, pages, start, end, rows } = lobbyPlayerPage(
    current,
    pageIndex,
    pageSize,
  )

  useEffect(() => {
    const node = board.current
    if (!node) {
      return
    }

    const measure = () => setCompact(node.clientWidth < 520)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(node)

    return () => resize.disconnect()
  }, [])
  const visibleConnected = current.filter((player) => player.connected).length
  const offPageArrivals = current
    .filter(
      (player, index) =>
        (index < start || index >= end) &&
        player.connected &&
        highlights.has(player.id),
    )
    .slice(-2)

  useEffect(() => {
    if (pageIndex !== page) {
      setPageIndex(page)
    }
    if (pages < 2) {
      return
    }

    const next = window.setTimeout(
      () => setPageIndex((page + 1) % pages),
      perfectPair ? 5000 : LOBBY_PAGE_MS,
    )

    return () => window.clearTimeout(next)
  }, [pageIndex, page, pages, latestArrival, perfectPair])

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
    const changed = previous.current
      ? newLobbyConnections(previous.current, current)
      : []
    previous.current = current

    if (changed.length === 0) {
      return
    }

    const newest = current.findIndex((player) => player.id === changed.at(-1))
    if (newest >= 0) {
      setPageIndex(Math.floor(newest / pageSize))
      setLatestArrival((value) => value + 1)
    }
    if (!animate) {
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
  }, [current, animate, pageSize])

  return (
    <section
      ref={board}
      data-compact={compact || undefined}
      data-perfect-pair-guest-board={perfectPair ? "" : undefined}
      data-years-roster={anniversary ? "" : undefined}
      data-world-roster={world ? "" : undefined}
      data-world-density={
        world ? (rows.length > 18 ? "full" : rows.length > 12 ? "medium" : "large") : undefined
      }
      data-big12-lobby={inferredTheme?.definition.id === BIG12_DESIGN_ID ? "" : undefined}
      className={`tdz-live-lobby td-z-${theme}`}
      style={
        colors && theme !== "family"
          ? ({
              "--lobby-board-background": `color-mix(in srgb, ${colors.background} 42%, #111)`,
              "--lobby-board-border": colors.accent,
              "--lobby-board-accent": colors.accent,
            } as CSSProperties)
          : undefined
      }
      data-testid="tadazz-lobby-players"
      data-page={page + 1}
      data-page-count={pages}
      data-lobby-animation={animate ? "enabled" : "disabled"}
      aria-label={tx("lobbyRegister", "Players")}
    >
      <div className="tdz-live-lobby__summary">
        {world ? (
          <strong data-testid="tadazz-lobby-total-connected">
            {tx("worldExplorers", "{{connected}} explorers connected", {
              connected: connectedCount ?? visibleConnected,
            })}
          </strong>
        ) : <strong>{tx("lobbyRegister", "PLAYERS")}</strong>}
        {world ? null : perfectPair ? (
          <span data-testid="tadazz-lobby-total-connected">
            {tx("lobbyTotalConnected", "{{connected}} connected overall", {
              connected: connectedCount ?? visibleConnected,
            })}
          </span>
        ) : <span>
          {tx(
            "lobbyRegisteredConnected",
            "{{connected}} / {{total}} CONNECTED",
            {
              connected: visibleConnected,
              total: current.length,
              start: start + 1,
              end,
            },
          )}
        </span>}
        {!perfectPair && !world && connectedCount !== undefined &&
          connectedCount !== visibleConnected && (
            <span data-testid="tadazz-lobby-total-connected">
              {tx("lobbyTotalConnected", "{{connected}} connected overall", {
                connected: connectedCount,
              })}
            </span>
          )}
        {pages > 1 && (
          <span data-testid="tadazz-lobby-page-range">
            {tx("lobbyPlayerRange", "{{start}}–{{end}} / {{total}}", {
              start: start + 1,
              end,
              total: current.length,
            })}
          </span>
        )}
      </div>
      {offPageArrivals.length > 0 && (
        <div className="tdz-live-lobby__recent" aria-live="polite">
          {offPageArrivals.map((player) => (
            <bdi key={player.id} title={player.label}>
              {player.label}
            </bdi>
          ))}
        </div>
      )}
      {rows.length === 0 && (
        <p className="tdz-live-lobby__empty">
          {tx("lobbyWaiting", "Waiting for players")}
        </p>
      )}
      <ul key={page} className="tdz-live-lobby__grid">
        {rows.map((player) => (
          <li
            key={player.id}
            className="tdz-live-lobby__player"
            data-connected={player.connected}
            data-world-long={(world && player.label.length > 9) || undefined}
            data-just-connected={
              animate && player.connected && highlights.has(player.id)
            }
          >
            <i aria-hidden="true" className="tdz-live-lobby__dot" />
            <span dir="auto" title={player.label}>
              {player.label}
            </span>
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
