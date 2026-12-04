import {
  createContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type PropsWithChildren,
} from "react"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import {
  createPlayerAnswerChannel,
  resolvePlayerAnswerScope,
  type PlayerAnswerOptions,
  type PlayerAnswerScope,
} from "./player-answer-channel"
import { createPlayerAnswerTransport } from "./player-answer-transport"

export const PlayerAnswerOwnerContext = createContext<{
  channel: ReturnType<typeof createPlayerAnswerChannel>
  scope: PlayerAnswerScope | null
  enabled: boolean
} | null>(null)

/** The room survives SELECT_ANSWER -> WAIT; an answer form intentionally does not. */
export function PlayerAnswerProvider({
  gameId,
  epoch,
  questionId,
  localQuestionKey,
  active,
  enabled,
  children,
}: PropsWithChildren<PlayerAnswerOptions>) {
  const { socket } = useSocket()
  const channel = useMemo(
    () => createPlayerAnswerChannel(createPlayerAnswerTransport(socket)),
    [socket],
  )
  const scope = useMemo(
    () =>
      resolvePlayerAnswerScope({
        gameId,
        epoch,
        questionId,
        localQuestionKey,
        active,
        enabled,
      }),
    [gameId, epoch, questionId, localQuestionKey, active, enabled],
  )
  // Retain one subscription when WAIT removes the form, until the room itself leaves.
  useSyncExternalStore(
    channel.subscribe,
    channel.getSnapshot,
    channel.getSnapshot,
  )
  useLayoutEffect(() => {
    channel.updateScope(scope, enabled)
  }, [channel, scope, enabled])
  useLayoutEffect(() => () => channel.clear(), [channel])
  const owner = useMemo(
    () => ({ channel, scope, enabled }),
    [channel, scope, enabled],
  )

  return (
    <PlayerAnswerOwnerContext.Provider value={owner}>
      {children}
    </PlayerAnswerOwnerContext.Provider>
  )
}
