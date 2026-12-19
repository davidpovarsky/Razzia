import { useCallback, useMemo, useSyncExternalStore } from "react"
import {
  EXTENSION_EVENTS,
  type ExtensionStateEnvelope,
} from "@razzia/extensions/core"
import { useExtensionState } from "@razzia/web/features/game/contexts/extension-state-context"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { readHostControlRevision } from "@razzia/web/features/game/stores/manager"
import {
  createHostCommandChannel,
  type HostCommandChannel,
  type HostCommandInput,
  type HostCommandTransport,
} from "./host-command-channel"

const channels = new WeakMap<
  HostCommandTransport,
  Map<string, HostCommandChannel>
>()

function roomChannel(socket: HostCommandTransport, gameId: string) {
  let rooms = channels.get(socket)

  if (!rooms) {
    rooms = new Map()
    channels.set(socket, rooms)
  }

  const existing = rooms.get(gameId)

  if (existing) {
    return existing
  }

  const owner = rooms
  const channel = createHostCommandChannel(socket, gameId, () => {
    // Fullscreen/StrictMode can replace a toolbar in the same commit. Keep its shared owner stable.
    queueMicrotask(() => {
      if (!channel.hasSubscribers() && owner.get(gameId) === channel) {
        owner.delete(gameId)
      }
    })
  })
  owner.set(gameId, channel)

  return channel
}

export function useHostGameCommand(gameId?: string) {
  const { socket } = useSocket()
  const channel = useMemo(
    () => roomChannel(socket, gameId ?? ""),
    [socket, gameId],
  )
  useEvent(EXTENSION_EVENTS.STATE, (state: ExtensionStateEnvelope) => {
    channel.confirmState(state.gameId, state.extras)
  })
  const snapshot = useSyncExternalStore(
    channel.subscribe,
    channel.getSnapshot,
    channel.getSnapshot,
  )

  const state = useExtensionState()
  const hostControlRevision =
    state && state.gameId === gameId
      ? readHostControlRevision(state.extras.hostControlRevision)
      : undefined
  const sendCommand = useCallback(
    (command: HostCommandInput) =>
      channel.sendCommand(
        hostControlRevision === undefined
          ? command
          : { ...command, hostControlRevision },
      ),
    [channel, hostControlRevision],
  )

  return { ...snapshot, sendCommand }
}
