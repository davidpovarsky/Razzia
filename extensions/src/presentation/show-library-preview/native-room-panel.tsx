import { useOptionalShowTheme } from "../show-themes/context"
import { FamilyMixupLobby } from "../family-mixup/FamilyMixupLobby"
import NativeButton from "../../../../packages/web/src/components/Button"
import { SeatingPlan } from "../tadazz-v4/reference-story/SeatingPlan"
import { STORY_ASSETS } from "../tadazz-v4/reference-story/assets"
import { useId, useRef, useState, type ReactNode } from "react"
import { LiveLobbyPlayers, type LobbyPlayerRow } from "../room-join/live-players"
import { useTranslation } from "react-i18next"
import { AlertDialog } from "radix-ui"
import { Lock, Maximize2, X } from "lucide-react"
import type { RoomJoin } from "../room-join/contract"
import {
  RoomDialNumberText,
  RoomJoinMetadata,
  RoomQrPortal,
  RoomQrLabels,
  RoomQrCode as QRCodeSVG,
} from "../room-join/view"
import { useOnClickOutside } from "../../../../packages/web/src/hooks/useOnClickOutside"
import { TADAZZ_PRODUCT_LOGO_URL } from "../../core/product-branding"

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
  }
}) {
  const { locked, webUrl } = join
  const [qrOpen, setQrOpen] = useState(false)
  const qrContentRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()
  useOnClickOutside({ ref: qrContentRef, handler: () => setQrOpen(false) })
  const handleCloseQrCode = () => setQrOpen(false)

  const pin = join.showPin && (
    <div>
      <p className="text-2xl font-bold">{t("game:gamePinLabel")}</p>
      <p
        className="text-6xl font-extrabold tabular-nums"
        data-testid="room-pin"
      >
        {join.displayPin}
      </p>
    </div>
  )
  const phone = join.showPhone && (
    <div className="flex flex-col justify-center rounded-xl bg-white px-6 py-4">
      <p className="text-2xl font-bold">{t("extensions:roster.phoneLabel")}</p>
      <p
        className={
          join.primary === "phone"
            ? "text-5xl font-extrabold"
            : "text-2xl font-bold"
        }
        dir="ltr"
        data-testid="room-dial-number"
      >
        <RoomDialNumberText number={join.dialNumber} fallback={t("extensions:tadazzShow.seating.noPhone", "NUMBER NOT CONFIGURED")} />
      </p>
      {pin}
    </div>
  )

  return (
    <section className="tds-native-room relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-2">
      <div className="mb-10 flex flex-col-reverse items-center gap-3 md:flex-row md:items-stretch">
        {join.primary === "phone" && phone}
        {join.showWeb && (
          <>
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="flex flex-col items-center justify-center rounded-xl bg-white px-6 py-4 md:flex-row">
                <div>
                  <p className="text-2xl font-bold">
                    {t("game:joinInstruction")}
                  </p>
                  <p className="max-w-64 text-lg font-extrabold break-all">
                    {webUrl}
                  </p>
                </div>

                {join.showPin && !join.showPhone && (
                  <div className="my-4 h-0.5 w-full bg-gray-300 md:mx-4 md:h-full md:w-0.5" />
                )}
                {!join.showPhone && pin}
              </div>
            </div>

            {join.showQr &&
              (locked || !join.qrUrl ? (
                <div className="flex size-40 shrink-0 items-center justify-center rounded-xl bg-white p-2">
                  <Lock className="size-16" />
                </div>
              ) : (
                <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
                  <AlertDialog.Trigger
                    aria-label={t("game:showQrCode")}
                    className="group relative flex h-40 shrink-0 cursor-pointer rounded-xl bg-white p-2"
                  >
                    <QRCodeSVG
                      className="h-auto w-auto"
                      value={join.qrUrl ?? webUrl}
                    />
                    <div className="absolute inset-0 flex items-center justify-center rounded-xl opacity-0 transition-opacity group-hover:opacity-100">
                      <div className="rounded-md bg-black/80 p-2">
                        <Maximize2 className="size-6 text-white" />
                      </div>
                    </div>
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
                        value={join.qrUrl ?? webUrl}
                      />
                    </AlertDialog.Content>
                  </RoomQrPortal>
                </AlertDialog.Root>
              ))}
          </>
        )}
        {join.primary === "web" && phone}
      </div>

      <RoomJoinMetadata join={join} includePhone={false} />
      {publicRoster?.playerDisplay && publicRoster.playerDisplay !== "hidden" && (
        <LiveLobbyPlayers
          players={
            publicRoster.playerDisplay === "connected"
              ? (publicRoster.roster ?? []).filter((row) => row.connected)
              : (publicRoster.roster ?? [])
          }
          theme="classic"
          animate={publicRoster.animateConnections !== false}
          tx={(_key, fallback, variables) => {
            const connected =
              typeof variables?.connected === "number"
                ? String(variables.connected)
                : ""
            const total =
              typeof variables?.total === "number"
                ? String(variables.total)
                : ""

            return fallback
              .replace("{{connected}}", connected)
              .replace("{{total}}", total)
          }}
        />
      )}
      <h2 className="mb-6 text-4xl font-bold text-white drop-shadow-lg">
        {t(text)}
      </h2>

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
  const phoneHeadingId = useId()
  const { pin: inviteCode, locked: isLocked, webUrl, host } = join
  const kick = (id: string) => onKick?.(id)
  // Creating Worlds is a hosted table show: show join code AND the full live
  // 40-representative roster in ONE public screen, without four follow-up pages.
  const representatives =
    fullShowData?.playerDisplay === undefined
      ? fullShowData?.representatives
      : undefined
  const theme = useOptionalShowTheme()
  // The public room never falls back to private manager names: host and
  // projector receive the same server-approved rows.
  const mode = fullShowData?.playerDisplay
  const register = fullShowData?.roster ?? []
  let publicPlayers: LobbyPlayerRow[] = []

  if (mode === "registered") {
    publicPlayers = register
  } else if (mode === "connected") {
    publicPlayers = register.filter((row) => row.connected)
  }

  const playerBoard =
    mode && mode !== "hidden"
      ? (
          <LiveLobbyPlayers
            players={publicPlayers}
            animate={fullShowData.animateConnections !== false}
            theme={theme?.definition.id === "family-mixup" ? "family" : "classic"}
            tx={tx}
          />
        )
      : null

  if (
    theme?.definition.id === "family-mixup" &&
    join.showWeb &&
    !representatives?.length
  ) {
    return (
      <FamilyMixupLobby
        join={join}
        players={list}
        isManager={isManager}
        onKick={onKick}
        text={text}
        playerBoard={playerBoard}
      />
    )
  }

  if (!join.showWeb && !representatives?.length) {
    const roster = fullShowData?.roster ?? []
    const instructions = fullShowData?.instructions ?? []
    const hasDetails = roster.length > 0 || instructions.length > 0
    const familyRoster =
      theme?.definition.id === "family-mixup" && publicPlayers.length > 0

    return (
      <div
        className="tz-x-fill tz-phone-lobby"
        data-testid="tadazz-screen-lobby"
        data-join-mode="phone-only"
        data-has-details={hasDetails}
        data-dual-phone={join.dialNumber?.includes(" / ") || undefined}
        data-family-roster={familyRoster || undefined}
      >
        <section className="tz-phone-lobby-card" aria-labelledby={phoneHeadingId}>
          {familyRoster && (
            <img className="tz-phone-lobby-logo" src={TADAZZ_PRODUCT_LOGO_URL} alt="" />
          )}
          <h1 className="tz-phone-lobby-title" id={phoneHeadingId}>
            {join.dialNumber
              ? tx("seating.call", "CALL TO JOIN")
              : tx("lobbyEyebrow", "JOIN THE SHOW")}
          </h1>
          <div
            className="tz-phone-lobby-number"
            data-testid="tadazz-lobby-phone"
            data-available={Boolean(join.dialNumber)}
          >
            {join.dialNumber ? (
              <RoomDialNumberText number={join.dialNumber} />
            ) : join.pending ? (
              t("common:connecting")
            ) : (
              tx("seating.noPhone", "NUMBER NOT CONFIGURED")
            )}
          </div>
          {join.showPin && (
            <div className="tz-phone-lobby-code">
              <span>{t("game:gamePinLabel")}</span>
              <strong data-testid="tadazz-lobby-pin" dir="ltr">{join.displayPin}</strong>
            </div>
          )}
        </section>
        <div
          data-testid="tadazz-phone-lobby-details"
          style={{
            position: "absolute",
            top: join.showPin ? 390 : 345,
            left: 100,
            right: 100,
            bottom: 90,
            display: "grid",
            gridTemplateColumns:
              instructions.length && roster.length ? "minmax(0, 1fr) minmax(0, 2fr)" : "1fr",
            gap: 40,
          }}
        >
          {instructions.length > 0 && (
            <section
              className="tz-x-panel"
              style={{ padding: 32, overflow: "auto" }}
            >
              <h2 className="tz-lobby-label" style={{ marginBottom: 24 }}>
                {tx("lobbyInstructions", "HOW TO PLAY")}
              </h2>
              <ol
                data-testid="tadazz-lobby-instructions"
                style={{
                  margin: 0,
                  paddingInlineStart: 36,
                  fontSize: 28,
                  lineHeight: 1.6,
                }}
              >
                {instructions.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ol>
            </section>
          )}
          {playerBoard && (
            <div className="tz-phone-lobby-players">
              {playerBoard}
            </div>
          )}
          {!playerBoard && roster.length > 0 && mode === undefined && (
            <section
              data-testid="tadazz-lobby-register"
              style={{
                minHeight: 0,
                overflow: "auto",
                padding: 28,
                background: "#fff8ec",
                color: "#17233b",
                border: "2px solid #cbbda5",
                borderRadius: 12,
              }}
            >
              <h2 style={{ margin: "0 0 10px", fontSize: 28 }}>
                {tx("lobbyRegister", "CLASS REGISTER")}
              </h2>
              <p style={{ margin: "0 0 18px", fontSize: 22 }}>
                {tx(
                  "lobbyRegisteredConnected",
                  "{{connected}} / {{total}} CONNECTED",
                  {
                    connected: roster.filter((player) => player.connected)
                      .length,
                    total: roster.length,
                  },
                )}
              </p>
              <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {roster.map((player, index) => (
                  <li
                    key={player.id}
                    data-connected={player.connected}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      minHeight: 48,
                      padding: "8px 12px",
                      borderBottom: "1px solid #cbbda5",
                      borderInlineStart: `6px solid ${player.connected ? "#15803d" : "transparent"}`,
                      background: player.connected ? "#dcfce7" : "transparent",
                      fontWeight: player.connected ? 800 : 500,
                      fontSize: 25,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{ width: 36, fontVariantNumeric: "tabular-nums" }}
                    >
                      {index + 1}.
                    </span>
                    <span style={{ flex: 1 }}>{player.label}</span>
                    {player.connected && (
                      <span
                        aria-label={tx("lobbyPlayerConnected", "Connected")}
                      >
                        ✓
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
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
        webAddress={join.showWeb ? host || webUrl : undefined}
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
            {join.showWeb && (
              <>
                <div className="tz-lobby-show-small">
                  {t("game:joinInstruction")}
                </div>
                <div
                  className="tz-lobby-show-url"
                  data-testid="tadazz-lobby-url"
                >
                  {host || webUrl}
                </div>
              </>
            )}
            {join.showPhone && (
              <div className="tz-lobby-show-dial">
                <div className="tz-lobby-show-small">
                  {tx("seating.call", "CALL TO JOIN")}
                </div>
                <div
                  className="tz-lobby-show-phone"
                  data-testid="tadazz-lobby-phone"
                  dir="ltr"
                >
                  <RoomDialNumberText number={join.dialNumber} fallback={tx("seating.noPhone", "NUMBER NOT CONFIGURED")} />
                </div>
              </div>
            )}
            {join.showPin && (
              <>
                <div className="tz-lobby-show-small">
                  {t("game:gamePinLabel")}
                </div>
                <div
                  className="tz-lobby-show-pin"
                  data-testid="tadazz-lobby-pin"
                >
                  {join.displayPin}
                </div>
              </>
            )}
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

  return (
    <div className="tz-x-fill" data-testid="tadazz-screen-lobby">
      <div className="tz-x-eyebrow">{tx("lobbyEyebrow", "JOIN THE SHOW")}</div>
      <div className="tz-x-title">
        TADA<span>ZZ!</span>
      </div>
      <div className="tz-x-underline" />
      <div
        className="tz-lobby-join tz-x-panel"
        data-join-channels={join.showPhone ? "both" : "web"}
        data-has-qr={join.showQr}
        data-join-primary={join.primary}
      >
        {join.showPhone && (
          <div className="tz-lobby-telephone">
            <div className="tz-lobby-label">
              {tx("seating.call", "CALL TO JOIN")}
            </div>
            <div
              className="tz-lobby-telephone-number"
              data-testid="tadazz-lobby-phone"
              dir="ltr"
            >
              <RoomDialNumberText number={join.dialNumber} fallback={tx("seating.noPhone", "NUMBER NOT CONFIGURED")} />
            </div>
            {join.showPin && (
              <div>
                <div className="tz-lobby-label">{t("game:gamePinLabel")}</div>
                <div className="tz-lobby-pin" data-testid="tadazz-lobby-pin" dir="ltr">
                  {join.displayPin}
                </div>
              </div>
            )}
          </div>
        )}
        {join.showWeb && (
          <div>
            <div className="tz-lobby-label">{t("game:joinInstruction")}</div>
            <div className="tz-lobby-url" data-testid="tadazz-lobby-url">
              {host || webUrl}
            </div>
          </div>
        )}
        {join.showPin && !join.showPhone && (
          <div>
            <div className="tz-lobby-label">{t("game:gamePinLabel")}</div>
            <div className="tz-lobby-pin" data-testid="tadazz-lobby-pin">
              {join.displayPin}
            </div>
          </div>
        )}
        {join.showQr &&
          (isLocked || !inviteCode ? (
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
                <QRCodeSVG value={join.qrUrl ?? webUrl} />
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
                    value={join.qrUrl ?? webUrl}
                  />
                </AlertDialog.Content>
              </RoomQrPortal>
            </AlertDialog.Root>
          ))}
      </div>
      <RoomJoinMetadata join={join} includePhone={false} />
      {playerBoard}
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
      {!isManager && (
        <div className="tz-lobby-count">
          {t(text || "game:waitingForPlayers")}
        </div>
      )}
    </div>
  )
}
