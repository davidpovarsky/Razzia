import { createDefaultGameSettings } from "@razzia/common/constants"
import type { GameSettings, Player } from "@razzia/common/types/game"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import type {
  ExtensionStateEnvelope,
  HostPresenceSnapshot,
} from "@razzia/extensions/core"
import { createStatus, type Status } from "@razzia/web/features/game/utils/createStatus"
import { create } from "zustand"

interface ManagerState<T> {
  gameId: string | null
  inviteCode: string | null
  settings: GameSettings
  locked: boolean
  status: Status<T> | null
  players: Player[]
  extensionState: ExtensionStateEnvelope | null
  hostPresence: HostPresenceSnapshot | null
  hostControlRevision: number | undefined
}

type ManagerStore<T> = ManagerState<T> & {
  updateManager: (_state: Partial<ManagerState<T>>) => void
  resetManager: () => void
  updateHostPresence: (_snapshot: HostPresenceSnapshot) => void
}

const initialState: ManagerState<StatusDataMap> = {
  gameId: null,
  inviteCode: null,
  settings: createDefaultGameSettings(),
  locked: false,
  status: null,
  players: [],
  extensionState: null,
  hostPresence: null,
  hostControlRevision: undefined,
}

export const useManagerStore = create<ManagerStore<StatusDataMap>>((set) => ({
  ...initialState,

  updateManager: (state) => set(state),

  resetManager: () => set(initialState),

  updateHostPresence: (snapshot) =>
    set((state) => {
      if (
        state.gameId !== snapshot.gameId ||
        (state.hostPresence?.gameId === snapshot.gameId &&
          state.hostPresence.seq >= snapshot.seq)
      ) {
        return state
      }

      return { hostPresence: snapshot }
    }),
}))

export function readHostControlRevision(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined
}

export function prepareManagerRoom({
  gameId,
  inviteCode,
  resumed,
}: {
  gameId: string
  inviteCode: string
  resumed?: boolean
}) {
  if (resumed) {
    // The existing room sends its phase and clock on manager reconnect.
    useManagerStore.getState().resetManager()
    return
  }

  useManagerStore.setState({
    ...initialState,
    gameId,
    inviteCode,
    status: createStatus(STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode,
    }),
  })
}
