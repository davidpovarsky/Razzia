import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { useTranslation } from "react-i18next"
import { AlertDialog } from "radix-ui"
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
  text,
  title,
  playerBoard,
  instructions = [],
  hasRoster = false,
}: {
  join: RoomJoin
  players: ReadonlyArray<{ id: string; username: string; connected: boolean }>
  isManager: boolean
  onKick?: (id: string) => void
  text?: string
  title?: string
  playerBoard?: ReactNode
  instructions?: string[]
  hasRoster?: boolean
}) {
  const { t } = useTranslation()

  return (
    <FamilyFrame
      slot="lobby"
      className={`fm-lobby fm-unified-lobby ${hasRoster || instructions.length || players.length ? "fm-lobby-has-details" : ""}`}
    >
      <h1 className="fm-lobby-heading" dir="auto">
        {title || "Get the family together."}
      </h1>
      <section
        className="fm-join-panel"
        data-has-qr={join.showQr}
        data-testid="tadazz-screen-lobby"
        data-room-lock-state={join.lockState}
      >
        <RoomJoinStack
          join={join}
          phoneLabel={t("extensions:roster.phoneLabel", "CALL TO JOIN")}
        />
        {join.showQr && join.qrUrl && (
          <div className="fm-qr">
            <RoomQrCode value={join.qrUrl} size={240} level="M" />
          </div>
        )}
      </section>
      <RoomJoinMetadata join={join} includePhone={false} />
      <p className="fm-lobby-note">
        {instructions.length === 0 &&
          (text || "Choose a name. Find your team. Get ready to play.")}
      </p>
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
      {playerBoard ?? (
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
