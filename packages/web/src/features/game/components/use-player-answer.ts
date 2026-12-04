import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from "react"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import {
  createPlayerAnswerChannel,
  resolvePlayerAnswerScope,
  type PlayerAnswerOptions,
} from "./player-answer-channel"
import { PlayerAnswerOwnerContext } from "./player-answer-provider"
import { createPlayerAnswerTransport } from "./player-answer-transport"

export function usePlayerAnswer({
  gameId,
  epoch,
  questionId,
  localQuestionKey,
  active,
  enabled,
}: PlayerAnswerOptions) {
  const { socket } = useSocket()
  const owner = useContext(PlayerAnswerOwnerContext)
  const isolatedChannel = useMemo(
    () => createPlayerAnswerChannel(createPlayerAnswerTransport(socket)),
    [socket],
  )
  const isolatedScope = useMemo(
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
  const channel = owner?.channel ?? isolatedChannel
  const scope = owner ? owner.scope : isolatedScope
  const snapshot = useSyncExternalStore(
    channel.subscribe,
    channel.getSnapshot,
    channel.getSnapshot,
  )

  // Native gameplay has a stable room owner across WAIT. Standalone previews
  // retain an isolated scope and dispose it when their only view unmounts.
  useLayoutEffect(() => {
    if (!owner) {
      channel.updateScope(scope, enabled)
    }
  }, [channel, scope, enabled, owner])
  useLayoutEffect(() => {
    if (!owner) {
      return () => channel.clear()
    }
  }, [channel, owner])

  const sendAnswer = useCallback(
    (answerKeys: number[], onAccepted: () => void) =>
      channel.send(scope, answerKeys, onAccepted),
    [channel, scope],
  )

  return {
    ...snapshot,
    ready: Boolean(scope) && (!owner || owner.enabled),
    sendAnswer,
  }
}
