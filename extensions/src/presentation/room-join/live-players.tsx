import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { useOptionalShowTheme } from "../show-themes/context"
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

const BOARD_TITLES: Record<string, readonly [string, string]> = {
  "staff-party": ["lobbyBoardStaffroom", "Staffroom register"],
  "perfect-pair": ["lobbyBoardGuests", "Guest register"],
  "through-the-years": ["lobbyBoardGuests", "Guest register"],
  "birthday-spotlight": ["lobbyBoardSpotlight", "Guests in the spotlight"],
  "family-mixup": ["lobbyBoardFamily", "Family register"],
  "story-builder": ["lobbyBoardStory", "Storytellers connected"],
  "school-files": ["lobbyBoardClass", "Class register"],
  "number-quest": ["lobbyBoardPlayers", "Players connected"],
  "time-travellers": ["lobbyBoardTravellers", "Travellers connected"],
  "mystery-noir": ["lobbyBoardInvestigators", "Investigators connected"],
  "office-plot-twist": ["lobbyBoardTeam", "Team connected"],
}

/** Each show names its audience in its own words. */
export function lobbyBoardTitle(themeId?: string): readonly [string, string] {
  return BOARD_TITLES[themeId ?? ""] ?? ["lobbyBoardAudience", "Audience board"]
}

/** Longer names get smaller type and a third line, so the surname stays. */
function longName(label: string): "long" | "longest" | undefined {
  if (label.length <= 14) {
    return undefined
  }

  return label.length > 24 ? "longest" : "long"
}

/** Large plates while the audience is small; 30 to a page once it grows. */
export function lobbyBoardDensity(total: number): "few" | "some" | "full" {
  if (total <= 10) {
    return "few"
  }

  return total <= 15 ? "some" : "full"
}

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
  stage = false,
}: {
  players: readonly LobbyPlayerRow[]
  animate: boolean
  theme: "family" | "classic"
  connectedCount?: number
  /** The large audience board of the themed join screen. */
  stage?: boolean
  tx: (key: string, fallback: string, vars?: Record<string, unknown>) => string
}) {
  const inferredTheme = useOptionalShowTheme()
  const colors = inferredTheme?.definition.tokens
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
  const pageSize = compact && !stage ? COMPACT_LOBBY_PAGE_SIZE : LOBBY_PAGE_SIZE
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
      LOBBY_PAGE_MS,
    )

    return () => window.clearTimeout(next)
  }, [pageIndex, page, pages, latestArrival])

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

  if (stage) {
    const connected = connectedCount ?? visibleConnected
    const waiting = current.length - visibleConnected
    const boardTitle = tx(...lobbyBoardTitle(inferredTheme?.definition.id))

    return (
      <section
        ref={board}
        className="tdz-lobby-board"
        data-testid="tadazz-lobby-players"
        data-density={lobbyBoardDensity(current.length)}
        data-page={page + 1}
        data-page-count={pages}
        data-lobby-animation={animate ? "enabled" : "disabled"}
        aria-label={boardTitle}
      >
        <div className="tdz-lobby-board__head">
          <strong>{boardTitle}</strong>
          <span className="tdz-lobby-board__count">
            <b data-testid="tadazz-lobby-total-connected">{connected}</b>
            {tx("lobbyConnectedLabel", "connected")}
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="tdz-lobby-board__empty">
            {tx("lobbyWaiting", "Waiting for players")}
          </p>
        ) : (
          <ul key={page} className="tdz-lobby-board__grid">
            {rows.map((player) => (
              <li
                key={player.id}
                dir="auto"
                className="tdz-lobby-board__player"
                data-connected={player.connected}
                data-long={longName(player.label)}
                data-just-connected={
                  animate && player.connected && highlights.has(player.id)
                }
              >
                <i aria-hidden="true" />
                <span title={player.label}>{player.label}</span>
              </li>
            ))}
          </ul>
        )}
        {offPageArrivals.length > 0 && (
          <div className="tdz-lobby-board__recent" aria-live="polite">
            {offPageArrivals.map((player) => (
              <bdi key={player.id}>{player.label}</bdi>
            ))}
          </div>
        )}
        <div className="tdz-lobby-board__foot">
          <span data-testid="tadazz-lobby-page-range">
            {pages > 1 &&
              tx("lobbyPlayerRange", "{{start}}–{{end}} / {{total}}", {
                start: start + 1,
                end,
                total: current.length,
              })}
          </span>
          <span className="tdz-lobby-board__dots" aria-hidden="true">
            {pages > 1 &&
              Array.from({ length: pages }, (_, index) => (
                <i key={index} data-current={index === page} />
              ))}
          </span>
          <span>
            {waiting > 0 &&
              tx("lobbyNotYetConnected", "{{count}} not connected yet", {
                count: waiting,
              })}
          </span>
        </div>
      </section>
    )
  }

  return (
    <section
      ref={board}
      data-compact={compact || undefined}
      data-world-roster={world ? "" : undefined}
      data-world-density={
        world
          ? rows.length > 18
            ? "full"
            : rows.length > 12
              ? "medium"
              : "large"
          : undefined
      }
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
        ) : (
          <strong>{tx("lobbyRegister", "PLAYERS")}</strong>
        )}
        {world ? null : (
          <span>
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
          </span>
        )}
        {!world &&
          connectedCount !== undefined &&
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
