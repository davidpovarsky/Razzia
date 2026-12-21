import { EVENTS } from "@razzia/common/constants"
import {
  EXTENSION_EVENTS,
  type ExtensionStateEnvelope,
  type HostPresenceSnapshot,
} from "@razzia/extensions/core"
import {
  getAuthoritativeEnvelope,
  isNewerEnvelope,
} from "@razzia/web/features/game/contexts/extension-state-context"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { fetchGameRoster } from "@razzia/web/features/manager/roster-queries"
import { useEffect, useState } from "react"

export function useGameExtensionConnection(
  manager: boolean | undefined,
  gameId: string | undefined,
) {
  const isManager = Boolean(manager)
  const { hostPresence, updateManager } = useManagerStore()
  const storeExtensionState = useManagerStore((s) => s.extensionState)
  const [localExtensionState, setLocalExtensionState] = useState<{
    manager: boolean
    envelope: ExtensionStateEnvelope
  } | null>(null)
  const [roomMediaReady, setRoomMediaReady] = useState(false)

  useEffect(() => {
    if (!isManager || !gameId || hostPresence?.gameId === gameId) {
      return
    }

    let alive = true
    void fetchGameRoster(gameId)
      .then(({ presence }) => {
        if (alive && presence.gameId === gameId) {
          updateManager({ hostPresence: presence })
        }
      })
      .catch(() => undefined)

    return () => {
      alive = false
    }
  }, [isManager, gameId, hostPresence, updateManager])

  // Browser <img>/<audio> elements cannot attach the manager's Bearer token.
  // Refresh the short-lived room media cookie whenever a host opens a room.
  // Remount the stage once authorized so images retried after an initial 401.
  useEffect(() => {
    if (!isManager || !gameId) {
      return
    }

    let alive = true
    // oxlint-disable-next-line react/set-state-in-effect -- Revoke the previous room media readiness before the async authorization request.
    setRoomMediaReady(false)
    void fetch(`/api/games/${encodeURIComponent(gameId)}/display-media`, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((response) => {
        if (alive && response.ok) {
          setRoomMediaReady(true)
        }
      })
      .catch(() => undefined)

    return () => {
      alive = false
    }
  }, [isManager, gameId])

  // Epoch and sequence are comparable only within the current room and role.
  // A player's public snapshot never competes with a cached manager snapshot.
  const localEnvelope =
    localExtensionState?.manager === isManager &&
    localExtensionState.envelope.gameId === gameId
      ? localExtensionState.envelope
      : null
  const storeEnvelope =
    isManager && storeExtensionState?.gameId === gameId
      ? storeExtensionState
      : null
  const extensionState = getAuthoritativeEnvelope(localEnvelope, storeEnvelope)

  useEvent(EXTENSION_EVENTS.STATE, (payload: ExtensionStateEnvelope) => {
    if (!gameId || payload.gameId !== gameId) {
      return
    }

    setLocalExtensionState((prev) => {
      const previous =
        prev?.manager === isManager && prev.envelope.gameId === gameId
          ? prev.envelope
          : null
      const stored = isManager
        ? useManagerStore.getState().extensionState
        : null
      const current = getAuthoritativeEnvelope(
        previous,
        stored?.gameId === gameId ? stored : null,
      )

      if (isNewerEnvelope(payload, current)) {
        return { manager: isManager, envelope: payload }
      }

      return prev
    })
  })

  useEvent(EVENTS.MANAGER.HOST_PRESENCE, (snapshot: HostPresenceSnapshot) => {
    if (isManager && gameId && snapshot.gameId === gameId) {
      updateManager({ hostPresence: snapshot })
    }
  })

  return { extensionState, roomMediaReady }
}
