import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { useTranslation } from "react-i18next"
import { AlertDialog } from "radix-ui"
import { Phone } from "lucide-react"
import { StageFitText } from "../stage-fit-text"
import { PlatformButton } from "../platform-controls"
import type { RoomJoin } from "../room-join/contract"
import {
  RoomJoinStack,
  RoomQrCode,
  RoomJoinMetadata,
  RoomQrPortal,
} from "../room-join/view"
import { FamilyFrame, FamilyEmblem } from "./FamilyMixupScene"
import type { ReactNode } from "react"

/** Presentation of the authoritative join contract; never invent pins or participant state. */
export function FamilyMixupLobby({
  join,
  players,
  isManager,
  onKick,
  playerBoard,
  instructions = [],
  hasRoster = false,
}: {
  join: RoomJoin
  players: ReadonlyArray<{ id: string; username: string; connected: boolean }>
  isManager: boolean
  onKick?: (id: string) => void
  text?: string
  playerBoard?: ReactNode
  instructions?: string[]
  hasRoster?: boolean
}) {
  const { t } = useTranslation()
  const hasLegacyPlayers = playerBoard === undefined && players.length > 0
  const hasDetails = hasRoster || instructions.length > 0 || hasLegacyPlayers

  return (
    <FamilyFrame
      slot="lobby"
      className={`fm-lobby fm-unified-lobby ${hasDetails ? "fm-lobby-has-details" : ""}`}
    >
      <h1 className="fm-lobby-heading">
        <StageFitText
          as="span"
          className="fm-lobby-heading-fit"
          text={t("extensions:familyLobby.heading", "Get the family together!")}
          minFontSize={60}
        />
      </h1>
      <section
        className="fm-join-panel"
        data-has-qr={join.showQr && Boolean(join.qrUrl)}
        data-has-phone={join.showPhone}
        data-phone-available={Boolean(join.dialNumber)}
        data-testid="tadazz-screen-lobby"
        data-room-lock-state={join.lockState}
      >
        <RoomJoinStack
          join={join}
          phoneLabel={
            <>
              <span className="fm-call-icon" aria-hidden="true">
                <Phone />
              </span>
              <span>{t("extensions:familyLobby.call", "CALL TO JOIN")}</span>
            </>
          }
          pinLabel={t("extensions:familyLobby.pin", "GAME PIN")}
        />
        {join.showQr && join.qrUrl && (
          <div className="fm-qr">
            <RoomQrCode value={join.qrUrl} size={240} level="M" />
          </div>
        )}
        {(join.pending || join.locked) && (
          <div className="fm-join-status">
            <RoomJoinMetadata join={join} includePhone={false} />
          </div>
        )}
      </section>
      {instructions.length > 0 && (
        <ol
          className="fm-lobby-instructions"
          data-testid="tadazz-lobby-instructions"
        >
          {instructions.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ol>
      )}
      {playerBoard}
      {hasLegacyPlayers && (
        <div className="fm-roster" data-testid="tadazz-lobby-players">
          <span className="fm-roster-label">
            {players.filter((player) => player.connected).length} connected
          </span>
          {players.map((player) => (
            <span
              className="fm-player"
              key={player.id}
              data-connected={player.connected}
            >
              <i aria-hidden="true" />
              <span dir="auto">{player.username}</span>
              {isManager && onKick && (
                <AlertDialog.Root>
                  <AlertDialog.Trigger asChild>
                    <TadazzButton
                      variant="unstyled"
                      classNameContent="contents"
                      type="button"
                      aria-label={`Remove ${player.username}`}
                    >
                      ×
                    </TadazzButton>
                  </AlertDialog.Trigger>
                  <RoomQrPortal>
                    <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
                    <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 text-slate-900">
                      <AlertDialog.Title className="text-xl font-bold">
                        Remove player?
                      </AlertDialog.Title>
                      <AlertDialog.Description className="my-4">
                        {player.username} will leave this game.
                      </AlertDialog.Description>
                      <div className="flex justify-end gap-3">
                        <AlertDialog.Cancel asChild>
                          <PlatformButton type="button">Cancel</PlatformButton>
                        </AlertDialog.Cancel>
                        <AlertDialog.Action asChild>
                          <PlatformButton
                            type="button"
                            onClick={() => onKick(player.id)}
                          >
                            Remove
                          </PlatformButton>
                        </AlertDialog.Action>
                      </div>
                    </AlertDialog.Content>
                  </RoomQrPortal>
                </AlertDialog.Root>
              )}
            </span>
          ))}
        </div>
      )}
      <FamilyEmblem hero />
    </FamilyFrame>
  )
}
