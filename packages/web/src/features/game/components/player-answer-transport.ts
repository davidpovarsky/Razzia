import type { Socket } from "socket.io-client"
import { EVENTS } from "@razzia/common/constants"
import type {
  AnswerSubmissionAck,
  ClientToServerEvents,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import {
  ANSWER_ACK_TIMEOUT_MS,
  type PlayerAnswerTransport,
} from "./player-answer-channel"

interface AcknowledgedAnswerEvents {
  [EVENTS.PLAYER.SELECTED_ANSWER]: (
    _message: Parameters<PlayerAnswerTransport["emit"]>[1],
    _ack: (_result: AnswerSubmissionAck) => void,
  ) => void
}

/** Native Socket.IO can discover an expired ping only inside emit, after connected was read. */
export function createPlayerAnswerTransport(
  socket: Socket<ServerToClientEvents, ClientToServerEvents>,
): PlayerAnswerTransport {
  // Socket.IO 4.8.4's timeout type mapper misses an optional ACK parameter.
  // This adapter always supplies that ACK; narrow only its local send contract.
  const answerSocket = socket as Socket<
    ServerToClientEvents,
    AcknowledgedAnswerEvents
  >

  return {
    get connected() {
      return socket.connected
    },
    on: (event, callback) => socket.on(event, callback),
    off: (event, callback) => socket.off(event, callback),
    emit: (event, message, acknowledge) => {
      let settled = false
      const settle = (result: AnswerSubmissionAck) => {
        if (!settled) {
          settled = true
          acknowledge(result)
        }
      }
      answerSocket.volatile
        .timeout(ANSWER_ACK_TIMEOUT_MS)
        .emit(
          event,
          message,
          (error: Error | null, result?: AnswerSubmissionAck) => {
            settle(
              error || !result
                ? { accepted: false, reason: "answer_ack_unavailable" }
                : result,
            )
          },
        )

      // The public Socket.IO sendBuffer is matched by the newly allocated
      // outgoing object, never another vote's equal-looking data or other events.
      // Native timeout still retires this packet's ACK registration if removed.
      const bufferedIndex = socket.sendBuffer.findIndex((packet) => {
        const data: unknown = packet.data

        return Array.isArray(data) && data[0] === event && data[1] === message
      })

      if (bufferedIndex >= 0) {
        socket.sendBuffer.splice(bufferedIndex, 1)
        settle({ accepted: false, reason: "answer_not_connected" })
      }
    },
  }
}
