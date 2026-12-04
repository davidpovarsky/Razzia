import { EVENTS } from "@razzia/common/constants"
import type {
  AnswerSubmissionAck,
  ClientToServerEvents,
} from "@razzia/common/types/game/socket"

type AnswerMessage = Parameters<
  ClientToServerEvents[typeof EVENTS.PLAYER.SELECTED_ANSWER]
>[0]

export interface PlayerAnswerTransport {
  connected: boolean
  emit: (
    _event: typeof EVENTS.PLAYER.SELECTED_ANSWER,
    _message: AnswerMessage,
    _ack: (_result: AnswerSubmissionAck) => void,
  ) => unknown
  on: (_event: "connect" | "disconnect", _callback: () => void) => unknown
  off: (_event: "connect" | "disconnect", _callback: () => void) => unknown
}

export interface PlayerAnswerScope {
  gameId: string
  epoch?: number
  questionId?: string
  /** Keeps genuinely legacy views scoped locally without inventing a server identity. */
  localQuestionKey: string
}

export interface PlayerAnswerOptions {
  gameId?: string | null
  epoch?: number
  questionId?: string | null
  localQuestionKey: string
  active: boolean
  enabled: boolean
}

export function resolvePlayerAnswerScope({
  gameId,
  epoch,
  questionId,
  localQuestionKey,
  active,
}: PlayerAnswerOptions): PlayerAnswerScope | null {
  if (
    !active ||
    !gameId ||
    (epoch === undefined) !== (questionId === null || questionId === undefined)
  ) {
    return null
  }

  return {
    gameId,
    epoch,
    questionId: questionId ?? undefined,
    localQuestionKey,
  }
}

interface AnswerSnapshot {
  connected: boolean
  pending: boolean
}

export const ANSWER_ACK_TIMEOUT_MS = 3000

export function playerAnswerScopeKey(scope: PlayerAnswerScope | null) {
  return scope
    ? JSON.stringify([
        scope.gameId,
        scope.epoch,
        scope.questionId,
        scope.localQuestionKey,
      ])
    : ""
}

/** A vote is never queued for reconnect or allowed to settle another question's UI. */
export function createPlayerAnswerChannel(transport: PlayerAnswerTransport) {
  const subscribers = new Set<() => void>()
  let scope: PlayerAnswerScope | null = null
  let scopeKey = ""
  let enabled = false
  let generation = 0
  let pending:
    | {
        generation: number
        scopeKey: string
        timer: ReturnType<typeof setTimeout>
      }
    | undefined = undefined
  let snapshot: AnswerSnapshot = {
    connected: transport.connected,
    pending: false,
  }

  const publish = () => {
    const next = { connected: transport.connected, pending: Boolean(pending) }

    if (
      snapshot.connected === next.connected &&
      snapshot.pending === next.pending
    ) {
      return
    }

    snapshot = next
    subscribers.forEach((subscriber) => {
      subscriber()
    })
  }

  const cancelPending = () => {
    if (pending) {
      clearTimeout(pending.timer)
      pending = undefined
    }

    publish()
  }

  const connectionChanged = () => {
    generation += 1
    cancelPending()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (subscriber: () => void) => {
      if (subscribers.size === 0) {
        transport.on("connect", connectionChanged)
        transport.on("disconnect", connectionChanged)
        publish()
      }

      subscribers.add(subscriber)

      return () => {
        subscribers.delete(subscriber)

        if (subscribers.size === 0) {
          transport.off("connect", connectionChanged)
          transport.off("disconnect", connectionChanged)
          generation += 1
          cancelPending()
        }
      }
    },
    updateScope: (next: PlayerAnswerScope | null, canSend: boolean) => {
      const nextKey = playerAnswerScopeKey(next)

      if (scopeKey !== nextKey) {
        cancelPending()
      }

      scope = next
      scopeKey = nextKey
      enabled = canSend
    },
    clear: () => {
      scope = null
      scopeKey = ""
      enabled = false
      cancelPending()
    },
    send: (
      expectedScope: PlayerAnswerScope | null,
      answerKeys: number[],
      onAccepted: () => void,
    ) => {
      // Check the transport itself in the click's turn, before React publishes disconnect.
      if (
        !transport.connected ||
        subscribers.size === 0 ||
        !enabled ||
        !scope?.gameId ||
        (scope.epoch === undefined) !== (scope.questionId === undefined) ||
        scopeKey !== playerAnswerScopeKey(expectedScope) ||
        pending
      ) {
        return false
      }

      const request = {
        generation,
        scopeKey,
        timer: setTimeout(() => {
          if (pending === request) {
            cancelPending()
          }
        }, ANSWER_ACK_TIMEOUT_MS),
      }
      pending = request
      publish()
      transport.emit(
        EVENTS.PLAYER.SELECTED_ANSWER,
        {
          gameId: scope.gameId,
          data: {
            answerKeys: [...answerKeys],
            ...(scope.epoch !== undefined ? { epoch: scope.epoch } : {}),
            ...(scope.questionId !== undefined
              ? { questionId: scope.questionId }
              : {}),
          },
        },
        (result) => {
          if (
            pending !== request ||
            request.generation !== generation ||
            request.scopeKey !== scopeKey ||
            !transport.connected
          ) {
            return
          }

          cancelPending()

          if (result.accepted) {
            onAccepted()
          }
        },
      )

      return true
    },
  }
}
