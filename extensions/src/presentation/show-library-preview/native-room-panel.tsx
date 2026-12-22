import { isAroundTheWorldTheme } from "../../core/show-themes/around-the-world"
import "../perfect-pair-instructions/perfect-pair-lobby.css"
import { isThroughTheYearsTheme } from "../../core/show-themes/through-the-years"
import { BIG12_DESIGN_ID } from "../../core/big12-scene"
import { useOptionalShowTheme } from "../show-themes/context"
import { FamilyMixupLobby } from "../family-mixup/FamilyMixupLobby"
import NativeButton from "../../../../packages/web/src/components/Button"
import { useNativeStageCapability } from "../tadazz-v4/native-stage-layout"
import { SeatingPlan } from "../tadazz-v4/reference-story/SeatingPlan"
import { STORY_ASSETS } from "../tadazz-v4/reference-story/assets"
import { useRef, useState, type ReactNode } from "react"
import {
  LiveLobbyPlayers,
  type LobbyPlayerRow,
} from "../room-join/live-players"
import { useTranslation } from "react-i18next"
import { AlertDialog } from "radix-ui"
import { Lock, X } from "lucide-react"
import type { RoomJoin } from "../room-join/contract"
import {
  RoomJoinStack,
  roomWebsiteLabel,
  RoomJoinMetadata,
  RoomQrPortal,
  RoomQrLabels,
  RoomQrCode as QRCodeSVG,
} from "../room-join/view"
import { useOnClickOutside } from "../../../../packages/web/src/hooks/useOnClickOutside"

/** Exact original room panel, with host authority supplied by the live wrapper. */
export function NativeRazziaRoomPanel({
  join,
  text,
  children,
  publicRoster,
}: {
  join: RoomJoin
  text: string
  children?: ReactNode
  publicRoster?: {
    playerDisplay?: "hidden" | "connected" | "registered"
    roster?: LobbyPlayerRow[]
    animateConnections?: boolean
    lobbyTitle?: string
    instructions?: string[]
  }
}) {
  const { locked } = join
  const [qrOpen, setQrOpen] = useState(false)
  const qrContentRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()
  useOnClickOutside({ ref: qrContentRef, handler: () => setQrOpen(false) })
  const handleCloseQrCode = () => setQrOpen(false)

  return (
    <section className="tds-native-room relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-2">
      {publicRoster?.lobbyTitle && (
        <h1 dir="auto" className="mb-2 text-3xl font-bold">
          {publicRoster.lobbyTitle}
        </h1>
      )}
      <div className="tdz-native-join-panel" data-has-qr={join.showQr}>
        <RoomJoinStack join={join} native />
        {join.showQr &&
          (locked || !join.qrUrl ? (
            <div className="tdz-native-qr" aria-hidden="true">
              <Lock />
            </div>
          ) : (
            <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
              <AlertDialog.Trigger
                aria-label={t("game:showQrCode")}
                className="tdz-native-qr cursor-pointer"
                data-testid="tadazz-lobby-qr"
              >
                <QRCodeSVG value={join.qrUrl} />
              </AlertDialog.Trigger>
              <RoomQrPortal>
                <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
                <AlertDialog.Content
                  ref={qrContentRef}
                  className="fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6"
                >
                  <RoomQrLabels join={join} />
                  <NativeButton
                    classNameContent="contents"
                    data-control-source="razzia"
                    type="button"
                    onClick={handleCloseQrCode}
                    aria-label={t("common:close")}
                    className="hover:bg-muted absolute -end-3 -top-3 rounded-full bg-white p-1.5 shadow-md"
                  >
                    <X className="text-foreground size-6" />
                  </NativeButton>
                  <QRCodeSVG
                    className="size-56 md:size-70 lg:size-95"
                    value={join.qrUrl}
                  />
                </AlertDialog.Content>
              </RoomQrPortal>
            </AlertDialog.Root>
          ))}
      </div>
      <RoomJoinMetadata join={join} includePhone={false} />
      {publicRoster?.instructions?.length ? (
        <ol
          data-testid="tadazz-lobby-instructions"
          className="list-decimal ps-6"
        >
          {publicRoster.instructions.map((line, index) => (
            <li dir="auto" key={index}>
              {line}
            </li>
          ))}
        </ol>
      ) : null}
      {publicRoster?.playerDisplay &&
        publicRoster.playerDisplay !== "hidden" && (
          <LiveLobbyPlayers
            players={
              publicRoster.playerDisplay === "connected"
                ? (publicRoster.roster ?? []).filter((row) => row.connected)
                : (publicRoster.roster ?? [])
            }
            theme="classic"
            connectedCount={join.connectedCount}
            animate={publicRoster.animateConnections !== false}
            tx={(key, fallback, variables) =>
              t(`extensions:tadazzShow.${key}`, {
                defaultValue: fallback,
                ...variables,
              })
            }
          />
        )}
      {!publicRoster?.playerDisplay ||
      publicRoster.playerDisplay === "hidden" ? (
        <h2 className="mb-6 text-4xl font-bold text-white drop-shadow-lg">
          {t(text)}
        </h2>
      ) : null}

      {children}
    </section>
  )
}

/** Exact Classic lobby and Creating Worlds seating presentation. No live transport. */
export function NativeClassicLobbyPanel({
  join,
  isManager,
  fullShowData,
  text,
  players: list = [],
  onKick,
  tx,
}: {
  join: RoomJoin
  isManager: boolean
  text?: string
  fullShowData?: {
    dialNumber?: string
    lobbyTitle?: string
    instructions?: string[]
    roster?: Array<{ id: string; label: string; connected: boolean }>
    playerDisplay?: "hidden" | "connected" | "registered"
    animateConnections?: boolean
    representatives?: Array<{ table: number; name: string }>
    connectedTables?: number[]
    seatingPlan?: boolean
  }
  players?: ReadonlyArray<{ id: string; username: string; connected: boolean }>
  onKick?: (id: string) => void
  tx: (key: string, fallback: string, vars?: Record<string, unknown>) => string
}) {
  const { t } = useTranslation()
  const [qrOpen, setQrOpen] = useState(false)
  const { locked: isLocked } = join
  const kick = (id: string) => onKick?.(id)
  // Creating Worlds is a hosted table show: show join code AND the full live
  // 40-representative roster in ONE public screen, without four follow-up pages.
  const representatives =
    fullShowData?.playerDisplay === undefined
      ? fullShowData?.representatives
      : undefined
  const theme = useOptionalShowTheme()
  const throughYears = isThroughTheYearsTheme(theme?.definition)
  const world = isAroundTheWorldTheme(theme?.definition)
  useNativeStageCapability("through-years-lobby", throughYears)
  // The public room never falls back to private manager names: host and
  // projector receive the same server-approved rows.
  const register = fullShowData?.roster ?? []
  const perfectPair = theme?.definition.id === "perfect-pair"
  const mode =
    fullShowData?.playerDisplay ??
    ((perfectPair || register.length > 0) && !representatives?.length ? "registered" : undefined)
  const instructions = fullShowData?.instructions ?? []
  let publicPlayers: LobbyPlayerRow[] = []

  if (mode === "registered") {
    publicPlayers = register
  } else if (mode === "connected") {
    publicPlayers = register.filter((row) => row.connected)
  }

  const playerBoard =
    mode && mode !== "hidden" ? (
      <LiveLobbyPlayers
        players={publicPlayers}
        connectedCount={join.connectedCount}
        animate={fullShowData?.animateConnections !== false}
        theme={theme?.definition.id === "family-mixup" ? "family" : "classic"}
        tx={tx}
      />
    ) : null

  if (theme?.definition.id === "family-mixup" && !representatives?.length) {
    return (
      <FamilyMixupLobby
        join={join}
        players={list}
        isManager={isManager}
        onKick={onKick}
        text={text}
        title={fullShowData?.lobbyTitle}
        playerBoard={playerBoard}
        instructions={instructions}
        hasRoster={Boolean(playerBoard)}
      />
    )
  }

  if (representatives?.length && fullShowData?.seatingPlan === true) {
    const tables = [
      ...new Set(
        representatives
          .map((rep) => rep.table)
          .filter((table) => table >= 1 && table <= 31),
      ),
    ].sort((a, b) => a - b)
    const connected = (fullShowData.connectedTables ?? []).filter((table) =>
      tables.includes(table),
    )

    return (
      <SeatingPlan
        representatives={representatives}
        connectedTables={connected}
        dialNumber={
          join.dialNumber || tx("seating.noPhone", "NUMBER NOT CONFIGURED")
        }
        showPhone={join.showPhone}
        primary={join.primary}
        webAddress={roomWebsiteLabel(join)}
        pin={join.showPin ? join.displayPin : undefined}
        qr={
          join.showQr &&
          (join.qrUrl ? <QRCodeSVG value={join.qrUrl} /> : <Lock />)
        }
        labels={{
          call: tx("seating.call", "CALL TO JOIN"),
          pin: tx("seating.pin", "GAME PIN"),
          stage: tx("seating.stage", "STAGE"),
          production: tx("seating.production", "PRODUCTIONS TEAM"),
          entrance: tx("seating.entrance", "ENTRANCE"),
          table: tx("seating.table", "Table"),
          noPhone: tx("seating.noPhone", "NUMBER NOT CONFIGURED"),
          connected: tx(
            "seating.connected",
            "{{connected}} / {{total}} TABLES CONNECTED",
            { connected: new Set(connected).size, total: tables.length },
          ),
        }}
      />
    )
  }

  if (representatives?.length) {
    const connected = new Set(fullShowData?.connectedTables ?? [])
    const columnCount = Math.min(4, representatives.length)
    const rowsPerColumn = Math.ceil(representatives.length / columnCount)
    const columns = Array.from({ length: columnCount }, (_, column) =>
      representatives.slice(
        column * rowsPerColumn,
        (column + 1) * rowsPerColumn,
      ),
    )

    return (
      <div
        className="tz-x-fill tz-lobby-show"
        data-testid="tadazz-screen-lobby"
        data-directory-layout="representatives"
      >
        <div className="tz-lobby-show-brand">
          <img src={STORY_ASSETS.logo} alt="TADAZZ!" />
          <span>{tx("lobbyEyebrow", "JOIN THE SHOW")}</span>
        </div>
        <div className="tz-lobby-show-main">
          <section
            className="tz-lobby-show-join tz-x-panel"
            data-join-primary={join.primary}
          >
            <RoomJoinStack
              join={join}
              phoneLabel={tx("seating.call", "CALL TO JOIN")}
              phoneFallback={tx("seating.noPhone", "NUMBER NOT CONFIGURED")}
            />
            {join.showQr && (
              <div className="tz-lobby-show-qr" data-testid="tadazz-lobby-qr">
                {join.qrUrl ? <QRCodeSVG value={join.qrUrl} /> : <Lock />}
              </div>
            )}
            <RoomJoinMetadata join={join} includePhone={false} />
            <div
              className="tz-lobby-show-connected"
              data-testid="tadazz-lobby-count"
            >
              {tx(
                "lobbyRegisteredConnected",
                "{{connected}} / {{total}} CONNECTED",
                {
                  connected: representatives.filter((rep) =>
                    connected.has(rep.table),
                  ).length,
                  total: representatives.length,
                },
              )}
            </div>
          </section>
          <section
            className="tz-lobby-show-roster"
            data-testid="tadazz-full-directory"
            style={{ display: "flex", flexDirection: "column", minHeight: 0 }}
          >
            <h2
              className="tz-lobby-show-roster-title"
              style={{ flexShrink: 0 }}
            >
              {tx("representatives", "REPRESENTATIVES")}
            </h2>
            <div
              className="tz-lobby-show-grid"
              tabIndex={0}
              style={{
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                minHeight: 0,
                overflowY: "auto",
                pointerEvents: "auto",
              }}
            >
              {columns.map((column, columnIndex) => (
                <div className="tz-lobby-show-col" key={columnIndex}>
                  {column.map((rep, rowIndex) => (
                    <div
                      className={[
                        "tz-lobby-show-rep",
                        connected.has(rep.table) && "connected",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      key={`${rep.table}:${columnIndex}:${rowIndex}`}
                      data-table={rep.table}
                      data-connected={connected.has(rep.table)}
                      style={{ height: "auto", minHeight: 57 }}
                    >
                      <strong aria-hidden="true">{rep.table}</strong>
                      <span>{rep.name}</span>
                      <i aria-hidden="true" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    )
  }

  const hasDetails =
    Boolean(playerBoard) ||
    instructions.length > 0 ||
    (isManager && mode === undefined && list.length > 0)

  return (
    <div
      className="tz-x-fill tz-unified-lobby"
      data-testid="tadazz-screen-lobby"
      data-has-details={hasDetails}
      data-has-public-board={Boolean(playerBoard)}
      data-big12-screen-lobby={theme?.definition.id === BIG12_DESIGN_ID ? "" : undefined}
      data-perfect-pair-lobby={perfectPair ? "" : undefined}
      data-perfect-pair-custom-lobby={perfectPair && (theme?.slots.lobby.mediaUrl || theme?.slots.lobby.fill || theme?.slots.lobby.treatment) ? "" : undefined}
      data-years-lobby={throughYears ? "" : undefined}
      data-world-lobby={world ? "" : undefined}
      data-has-phone={join.showPhone && Boolean(join.dialNumber)}
    >
      <div className="tz-x-eyebrow" dir="auto">
        {fullShowData?.lobbyTitle ||
          (world
            ? tx("worldLobbyTitle", "Join the expedition")
            : tx("lobbyEyebrow", "JOIN THE SHOW"))}
      </div>
      {perfectPair ? <div className="pp-lobby-light" aria-hidden="true" /> : world ? null : (
        <>
          <div className="tz-x-title">
            TADA<span>ZZ!</span>
          </div>
          <div className="tz-x-underline" />
        </>
      )}
      <div
        className="tz-lobby-join tz-x-panel"
        data-has-qr={join.showQr}
        data-testid="tadazz-join-panel"
      >
        <RoomJoinStack
          join={join}
          phoneLabel={tx("seating.call", "CALL TO JOIN")}
          phoneFallback={tx("seating.noPhone", "NUMBER NOT CONFIGURED")}
        />
        {join.showQr &&
          (isLocked || !join.qrUrl ? (
            <div
              className="tz-lobby-qr tz-lobby-lock"
              aria-hidden="true"
              style={{
                background: "transparent",
                border: 0,
                boxShadow: "none",
              }}
            >
              {isLocked ? <Lock className="size-28" /> : null}
            </div>
          ) : (
            <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
              <AlertDialog.Trigger
                aria-label={t("game:showQrCode")}
                className="tz-lobby-qr cursor-pointer"
                data-testid="tadazz-lobby-qr"
              >
                <QRCodeSVG value={join.qrUrl} />
              </AlertDialog.Trigger>
              <RoomQrPortal>
                <AlertDialog.Overlay
                  className="fixed inset-0 z-50 bg-black/70"
                  onClick={() => setQrOpen(false)}
                />
                <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6">
                  <RoomQrLabels join={join} />
                  <NativeButton
                    size="sm"
                    type="button"
                    onClick={() => setQrOpen(false)}
                    aria-label={t("common:close")}
                    className="hover:bg-muted absolute -end-3 -top-3 rounded-full bg-white p-1.5 shadow-md"
                  >
                    <X className="text-foreground size-6" />
                  </NativeButton>
                  <QRCodeSVG
                    className="size-56 md:size-70 lg:size-95"
                    value={join.qrUrl}
                  />
                </AlertDialog.Content>
              </RoomQrPortal>
            </AlertDialog.Root>
          ))}
      </div>
      <RoomJoinMetadata join={join} includePhone={false} />
      {(instructions.length > 0 || playerBoard) && (
        <div
          className="tz-unified-lobby-details"
          data-testid="tadazz-phone-lobby-details"
        >
          {instructions.length > 0 && (
            <section className="tz-unified-lobby-instructions tz-x-panel">
              <h2>{tx("lobbyInstructions", "HOW TO PLAY")}</h2>
              <ol data-testid="tadazz-lobby-instructions">
                {instructions.map((line, index) => (
                  <li key={index} dir="auto">
                    {line}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {playerBoard}
        </div>
      )}
      {isManager && mode === undefined && (
        <>
          <div className="tz-lobby-count" data-testid="tadazz-lobby-count">
            <span>{t(text || "game:waitingForPlayers")}</span>{" "}
            <span>· {list.length}</span>
          </div>
          <div className="tz-lobby-players">
            {list.map((player) => (
              <NativeButton
                size="sm"
                type="button"
                key={player.id}
                className={[
                  "hover:bg-accent font-display bg-white text-black",
                  !player.connected && "is-lost",
                ]
                  .filter(Boolean)
                  .join(" ")}
                title={tx("kickPlayer", "Remove player")}
                onClick={() => kick(player.id)}
              >
                {player.username}
              </NativeButton>
            ))}
          </div>
        </>
      )}
      {!isManager && !hasDetails && (
        <div className="tz-lobby-count">
          {t(text || "game:waitingForPlayers")}
        </div>
      )}
    </div>
  )
}
