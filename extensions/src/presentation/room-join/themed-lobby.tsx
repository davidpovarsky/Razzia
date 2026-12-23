import { Lock } from "lucide-react"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { TADAZZ_PRODUCT_LOGO_URL } from "../../core/product-branding"
import { useOptionalShowTheme } from "../show-themes/context"
import { StageFitText } from "../stage-fit-text"
import { useNativeStageCapability } from "../tadazz-v4/native-stage-layout"
import type { RoomJoin } from "./contract"
import {
  hasPaintedShowName,
  lobbyArtwork,
  lobbySkin,
} from "./themed-lobby-skin"
import { RoomJoinMetadata, RoomJoinStack } from "./view"
import "./themed-lobby.css"

type Translate = (
  key: string,
  fallback: string,
  vars?: Record<string, unknown>,
) => string

/** The phone number is one line per region; its size follows the longest one. */
function longestLine(join: RoomJoin): number {
  const lines = join.dialNumber?.split(" / ") ?? []

  return Math.max(12, ...lines.map((line) => line.length))
}

/**
 * One join screen for every game: the theme supplies the picture, colours and
 * typeface, never its own layout. Themes with a delivered lobby of their own
 * (Around the World, packages, seating plans) do not come here.
 */
export function ThemedLobby({
  join,
  title,
  instructions,
  qr,
  board,
  waiting,
  tx,
}: {
  join: RoomJoin
  title?: string
  instructions: readonly string[]
  qr?: ReactNode
  board?: ReactNode
  waiting: string
  tx: Translate
}) {
  const theme = useOptionalShowTheme()
  const { t } = useTranslation()
  const closed = join.locked && !join.pending
  const skin = lobbySkin(theme)
  const art = lobbyArtwork(theme)
  useNativeStageCapability("themed-lobby")
  // Goldy's Perfect Pair join design has its own wording.
  const heading =
    theme?.definition.id === "perfect-pair"
      ? tx("lobbyJoinCelebration", "Join the celebration")
      : tx("lobbyJoinHeading", "Join the game")
  const pinStep = join.showPhone || join.showWeb ? "2 · " : ""

  return (
    <div
      className="tdz-lobby"
      data-testid="tadazz-screen-lobby"
      data-lobby-theme={theme?.definition.id}
      data-has-board={Boolean(board)}
      data-has-qr={Boolean(qr)}
      data-lobby-art={art ? "" : undefined}
      data-painted-name={hasPaintedShowName(art) ? "" : undefined}
      style={
        {
          "--lb-art": art ? `url("${art}")` : "none",
          "--lb-base": art ? skin.base : "transparent",
          "--lb-panel": skin.panel,
          "--lb-board": skin.board,
          "--lb-card": skin.card,
          "--lb-ink": skin.ink,
          "--lb-accent": skin.accent,
          "--lb-board-ink": skin.boardInk,
          "--lb-board-accent": skin.boardAccent,
          "--lb-card-ink": skin.cardInk,
          "--lb-font": skin.font,
          "--lb-phone-chars": longestLine(join),
        } as CSSProperties
      }
    >
      <div className="tdz-lobby__art" aria-hidden="true" />
      <div className="tdz-lobby__light" aria-hidden="true" />
      <header className="tdz-lobby__header">
        <StageFitText
          as="h2"
          className="tdz-lobby__title"
          testId="tadazz-lobby-title"
          text={title ?? heading}
          minFontSize={30}
        />
        <img
          className="tdz-lobby__logo"
          src={TADAZZ_PRODUCT_LOGO_URL}
          alt="TADAZZ!"
        />
      </header>
      <section className="tdz-lobby__join" data-testid="tadazz-join-panel">
        {title && <h3 className="tdz-lobby__heading">{heading}</h3>}
        <RoomJoinStack
          join={join}
          phoneLabel={`1 · ${tx("lobbyStepCall", "Call this number")}`}
          pinLabel={`${pinStep}${tx("lobbyStepPin", "Enter the PIN")}`}
          phoneFallback={tx("seating.noPhone", "NUMBER NOT CONFIGURED")}
        />
        {qr && (
          <div className="tdz-lobby__qr">
            {join.locked ? <Lock aria-hidden="true" /> : qr}
          </div>
        )}
        <RoomJoinMetadata join={join} includePhone={false} />
        {/* A locked room masks the PIN; without words that looks broken. The
            metadata above already announces it to screen readers. */}
        {closed && (
          <p className="tdz-lobby__locked" aria-hidden="true">
            <Lock />
            {t("errors:game.locked")}
          </p>
        )}
        {!closed && instructions.length > 0 && (
          <StageFitText
            className="tdz-lobby__steps"
            testId="tadazz-lobby-instructions"
            text={instructions.join("\n")}
            minFontSize={17}
          />
        )}
        {!join.locked && !join.pending && instructions.length === 0 && (
          <p className="tdz-lobby__stay">
            {join.showPhone && (
              <strong>{tx("lobbyStayOnLine", "Stay on the line.")}</strong>
            )}
            <span>{tx("lobbyHostStarts", "The host will start shortly.")}</span>
          </p>
        )}
      </section>
      {board ?? <p className="tdz-lobby__waiting">{waiting}</p>}
    </div>
  )
}
