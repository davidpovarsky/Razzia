import {
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react"
import { QRCodeSVG } from "qrcode.react"
import { useTranslation } from "react-i18next"
import { AlertDialog } from "radix-ui"
import { AlertPortal } from "../../platform-ui/portal"
import type { RoomJoin } from "./contract"
import "./join-stack.css"
import { useOptionalShowTheme } from "../show-themes/context"

export function RoomQrPortal({ children }: { children: ReactNode }) {
  return <AlertPortal legacy>{children}</AlertPortal>
}

export function RoomQrLabels({ join }: { join: RoomJoin }) {
  const { t } = useTranslation()
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    let mounted = true
    queueMicrotask(() => {
      if (mounted) {
        title.current
          ?.closest('[role="alertdialog"]')
          ?.querySelector<HTMLButtonElement>("button")
          ?.focus()
      }
    })

    return () => {
      mounted = false
    }
  }, [])

  return (
    <>
      <AlertDialog.Title ref={title} className="sr-only">
        {t("game:showQrCode")}
      </AlertDialog.Title>
      <AlertDialog.Description className="sr-only">
        {t("game:joinInstruction")} {join.webUrl}
        {join.showPin && ` · ${t("game:gamePinLabel")} ${join.displayPin}`}
      </AlertDialog.Description>
    </>
  )
}

/** Same installed encoder; four-module quiet zone remains inside the SVG box. */
export function RoomQrCode(props: ComponentProps<typeof QRCodeSVG>) {
  const { t } = useTranslation()

  return (
    <QRCodeSVG
      role="img"
      aria-label={t("game:showQrCode")}
      {...props}
      marginSize={4}
      data-qr-url={typeof props.value === "string" ? props.value : undefined}
    />
  )
}

/** Keep each public number intact, without wrapping digits across lines. */
export function RoomDialNumberText({
  number,
  fallback,
}: {
  number?: string
  fallback?: ReactNode
}) {
  if (!number) {
    return <>{fallback}</>
  }

  const lines = number.split(" / ")

  return lines.length > 1 ? (
    <span
      data-room-dual-phone
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.06em",
        maxWidth: "100%",
        direction: "ltr",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {lines.map((line) => (
        <bdi key={line} dir="ltr" style={{ whiteSpace: "nowrap" }}>
          {line}
        </bdi>
      ))}
    </span>
  ) : (
    <bdi dir="ltr">{number}</bdi>
  )
}

/** Only display a website when joining through the web is enabled. */
export function roomWebsiteLabel(join: RoomJoin): string {
  return join.showWeb ? join.host : ""
}

/** One centered order on every lobby: phones, PIN, website. QR lives beside this stack. */
export function RoomJoinStack({
  join,
  native = false,
  phoneLabel,
  pinLabel,
  phoneFallback,
}: {
  join: RoomJoin
  native?: boolean
  phoneLabel?: string
  pinLabel?: string
  phoneFallback?: string
}) {
  const { t } = useTranslation()
  const website = roomWebsiteLabel(join)

  return (
    <div className="tdz-join-stack" data-room-join-stack>
      {join.showPhone && (
        <div
          className="tdz-join-phone-group"
          data-phone-unavailable={!join.dialNumber || undefined}
        >
          <div className="tdz-join-label">
            {join.dialNumber
              ? (phoneLabel ??
                t("extensions:roster.phoneLabel", "CALL TO JOIN"))
              : phoneLabel}
          </div>
          <div
            className="tdz-join-phone"
            data-testid={native ? "room-dial-number" : "tadazz-lobby-phone"}
            dir="ltr"
          >
            <RoomDialNumberText
              number={join.dialNumber}
              fallback={
                phoneFallback ??
                t(
                  "extensions:tadazzShow.seating.noPhone",
                  "NUMBER NOT CONFIGURED",
                )
              }
            />
          </div>
        </div>
      )}
      {join.showPin && (
        <div className="tdz-join-pin-group">
          <div className="tdz-join-label">
            {pinLabel ?? t("game:gamePinLabel")}
          </div>
          <div
            className="tdz-join-pin"
            data-testid={native ? "room-pin" : "tadazz-lobby-pin"}
            dir="ltr"
          >
            {join.displayPin}
          </div>
        </div>
      )}
      {website && (
        <div
          className="tdz-join-website"
          data-testid="tadazz-lobby-url"
          dir="ltr"
        >
          {website}
        </div>
      )}
    </div>
  )
}

export function RoomJoinMetadata({
  join,
  includePhone = true,
}: {
  join: RoomJoin
  includePhone?: boolean
}) {
  const { t } = useTranslation()
  const theme = useOptionalShowTheme()
  const status = join.pending ? t("common:connecting") : t("errors:game.locked")

  return (
    <div
      data-testid="room-join-metadata"
      data-room-lock-state={join.lockState}
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "0.75rem",
        color: theme?.definition.tokens.foreground ?? "inherit",
      }}
    >
      {(join.pending || join.locked) && <span role="status">{status}</span>}
      {includePhone && join.dialNumber && (
        <p>
          {t("extensions:roster.phoneLabel")}:{" "}
          <strong dir="ltr" data-testid="room-dial-number">
            <RoomDialNumberText number={join.dialNumber} />
          </strong>
        </p>
      )}
    </div>
  )
}
