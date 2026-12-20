import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import { gameSettingsSchema } from "@razzia/common/validators/game"
import {
  EXTENSION_EVENTS,
  type ExtensionStateEnvelope,
  type HostPresenceSnapshot,
} from "@razzia/extensions/core"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import { isNewerEnvelope } from "@razzia/web/features/game/contexts/extension-state-context"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useSocketConnection } from "@razzia/web/features/game/hooks/useSocketConnection"
import {
  readHostControlRevision,
  useManagerStore,
} from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { createStatus } from "@razzia/web/features/game/utils/createStatus"
import {
  GAME_STATE_COMPONENTS_MANAGER,
  isKeyOf,
} from "@razzia/web/features/game/utils/constants"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { isManagedClientMode } from "@razzia/web/lib/managed-client-session"

const ManagerGamePage = () => {
  const navigate = useNavigate()
  const { gameId: gameIdParam } = useParams({ from: "/party/manager/$gameId" })
  const { socket, isConnected } = useSocket()
  const {
    gameId,
    status,
    hostControlRevision,
    updateManager,
    resetManager,
    updateHostPresence,
  } = useManagerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const returnToLibrary = () => {
    resetManager()
    setQuestionStates(null)

    if (isManagedClientMode()) {
      // Stay inside the native router so onLeave sends the normal room exit.
      void navigate({ href: "/client" })
    } else {
      void navigate({ to: "/manager/config" })
    }
  }

  useSocketConnection(gameIdParam)

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (
      useManagerStore.getState().gameId === gameIdParam &&
      name in GAME_STATE_COMPONENTS_MANAGER
    ) {
      updateManager({ status: createStatus(name, data) })
    }
  })

  useEvent(EXTENSION_EVENTS.STATE, (payload: ExtensionStateEnvelope) => {
    if (payload.gameId !== gameIdParam) {
      return
    }

    const stored = useManagerStore.getState().extensionState
    const current = stored?.gameId === gameIdParam ? stored : null

    if (isNewerEnvelope(payload, current)) {
      const settings = gameSettingsSchema.safeParse(
        payload.extras.hostSettings,
      ).data
      updateManager({
        extensionState: payload,
        ...(settings ? { settings } : {}),
      })
    }
  })

  useEffect(() => {
    if (isConnected && gameIdParam) {
      socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: gameIdParam })
    }
  }, [isConnected, gameIdParam, socket])

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      inviteCode,
      settings,
      locked,
      status: reconnectStatus,
      players,
      currentQuestion,
      hostControlRevision: revision,
    }) => {
      if (reconnectGameId !== gameIdParam) {
        return
      }

      updateManager({
        gameId: reconnectGameId,
        inviteCode,
        settings,
        locked,
        status: createStatus(reconnectStatus.name, reconnectStatus.data),
        players,
        hostControlRevision: readHostControlRevision(revision),
      })
      setQuestionStates(currentQuestion)
    },
  )

  useEvent(EVENTS.MANAGER.LOCK_UPDATED, (locked) => {
    if (useManagerStore.getState().gameId === gameIdParam) {
      updateManager({ locked })
    }
  })

  useEvent(EVENTS.MANAGER.CONTROL_REVISION, (update) => {
    const revision = readHostControlRevision(update.hostControlRevision)
    const current = useManagerStore.getState()
    if (
      update.gameId === gameIdParam &&
      current.gameId === gameIdParam &&
      revision !== undefined &&
      revision > (current.hostControlRevision ?? -1)
    ) {
      updateManager({ hostControlRevision: revision })
    }
  })

  useEvent(EVENTS.MANAGER.HOST_PRESENCE, (snapshot: HostPresenceSnapshot) => {
    if (snapshot.gameId === gameIdParam) {
      updateHostPresence(snapshot)
    }
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    returnToLibrary()
    toast.error(t(message))
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    if (
      isManagedClientMode() &&
      ["errors:auth.unauthorized", "errors:game.notFound"].includes(message)
    ) {
      returnToLibrary()
    }
  })

  const handleSkip = () => {
    if (!status) {
      return
    }

    if (status.name === STATUS.FINISHED || status.name === STATUS.SUMMARY) {
      returnToLibrary()

      return
    }

    if (!gameId) {
      return
    }

    if (status.name === STATUS.SHOW_ROOM) {
      socket.emit(EVENTS.MANAGER.START_GAME, { gameId, hostControlRevision })

      return
    }

    socket.emit(EVENTS.MANAGER.ADVANCE, { gameId, hostControlRevision })
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS_MANAGER, status.name)
      ? GAME_STATE_COMPONENTS_MANAGER[status.name]
      : null

  if (!status || gameId !== gameIdParam) {
    return null
  }

  return (
    <GameWrapper
      roomId={gameIdParam}
      statusName={status.name}
      onNext={handleSkip}
      onBack={returnToLibrary}
      manager
    >
      {CurrentComponent && <CurrentComponent data={status.data as never} />}
    </GameWrapper>
  )
}

export const Route = createFileRoute("/party/manager/$gameId")({
  component: ManagerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.MANAGER.LEAVE, { gameId })
  },
})
