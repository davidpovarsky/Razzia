import type { ExtensionStateEnvelope } from "@razzia/extensions/core"
import {
  Button,
  DialogPortal,
  IconButton,
} from "@razzia/extensions/platform-ui"
import {
  RoomJoinStack,
  RoomQrCode,
  useRoomJoin,
  validRoomPin,
} from "@razzia/extensions/presentation/room-join"
import { Hash, X } from "lucide-react"
import { Dialog } from "radix-ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import GameSettingsModal from "./GameSettingsModal"
import HostGuestJoinToggle from "./HostGuestJoinToggle"
import HostPlayersModal from "./HostPlayersModal"
import RoomLockButton from "./RoomLockButton"
import { HostPresenceButton } from "./tadazz-show/legacy-stage-elements"
import "./host-live-room-controls.css"

interface Props {
  extensionState: ExtensionStateEnvelope | null
  isConnected: boolean
  totalPlayers: number | null
  joinOnStage?: boolean
  showLock?: boolean
}

// One host-only control group across the product opening and both native show surfaces.
// The dialog state never enters the game engine or remounts the active stage.
export function HostLiveRoomControls({
  extensionState,
  isConnected,
  totalPlayers,
  joinOnStage,
  showLock = true,
}: Props) {
  const { t } = useTranslation()
  const { gameId, inviteCode, locked, players, hostPresence } =
    useManagerStore()
  const [panel, setPanel] = useState<"players" | "join" | null>(null)
  const envelope = extensionState?.gameId === gameId ? extensionState : null
  const presence = hostPresence?.gameId === gameId ? hostPresence : null
  const pin = validRoomPin(inviteCode)
  const join = useRoomJoin({
    inviteCode: pin,
    managerLocked: locked,
    envelope,
    directory: envelope ? undefined : { joinMode: "web-only" },
    connectedCount: presence?.connectedNow,
    rosterCount: presence?.registeredTotal,
  })

  return (
    <>
      {(!gameId || !pin) && <HostGuestJoinToggle />}
      <HostPresenceButton
        hideCount={joinOnStage}
        hostPresence={presence}
        players={players}
        totalPlayers={totalPlayers}
        isConnected={isConnected}
        open={panel === "players"}
        onClick={() => setPanel("players")}
      />
      {gameId && pin && (
        <Dialog.Root
          open={panel === "join"}
          onOpenChange={(open) => setPanel(open ? "join" : null)}
        >
          <Dialog.Trigger asChild>
            <Button
              size="sm"
              data-testid="host-room-pin-btn"
              aria-label={`${t("game:gamePinLabel")} ${pin}`}
              className="host-room-pin-trigger"
            >
              <Hash className="size-4" aria-hidden="true" />
              {!joinOnStage && (
                <bdi dir="ltr" data-testid="host-room-footer-pin">
                  {pin}
                </bdi>
              )}
            </Button>
          </Dialog.Trigger>
          <DialogPortal legacy>
            <Dialog.Overlay className="tds-overlay host-live-overlay" />
            <Dialog.Content
              className="tds-dialog-surface host-join-dialog"
              data-testid="host-room-join-overlay"
              aria-describedby={undefined}
            >
              <header className="host-join-header">
                <Dialog.Title>{t("game:pinLabel")}</Dialog.Title>
                <Dialog.Close asChild>
                  <IconButton
                    label={t("common:close")}
                    variant="ghost"
                    data-testid="host-room-join-close"
                  >
                    <X className="size-5" />
                  </IconButton>
                </Dialog.Close>
              </header>
              {join.locked && (
                <p role="status" className="host-join-locked">
                  {t("errors:game.locked")}
                </p>
              )}
              <RoomJoinStack join={{ ...join, showPin: true }} />
              {join.qrUrl && (
                <div className="host-join-qr">
                  <RoomQrCode value={join.qrUrl} size={144} />
                </div>
              )}
              <HostGuestJoinToggle inJoinDialog />
            </Dialog.Content>
          </DialogPortal>
        </Dialog.Root>
      )}
      {showLock && gameId && pin && (
        <RoomLockButton className="rounded-md p-1 text-white hover:bg-white/20" />
      )}
      <GameSettingsModal onOpenRoster={() => setPanel("players")} />
      <HostPlayersModal
        open={panel === "players"}
        onOpenChange={(open) => setPanel(open ? "players" : null)}
      />
    </>
  )
}
