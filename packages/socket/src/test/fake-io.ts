import { EVENTS } from "@razzia/common/constants"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import type { Status } from "@razzia/common/types/game/status"

export interface Emitted {
  room: string
  event: string
  data: unknown
}

export interface EmittedStatus {
  name: Status
  data: Record<string, unknown>
}

export const createFakeIo = () => {
  const emitted: Emitted[] = []
  const disconnected: string[] = []
  const sockets = new Map<string, Socket>()

  const emitter = (room: string | string[]) => ({
    emit: (event: string, data?: unknown) => {
      for (const target of new Set(Array.isArray(room) ? room : [room])) {
        emitted.push({ room: target, event, data })
      }

      return true
    },
  })

  const inRoom = (room: string) =>
    [...sockets.values()].filter((socket) => socket.rooms.has(room))

  const disconnect = (socket: Socket) => {
    if (sockets.get(socket.id) === socket) {
      sockets.delete(socket.id)
    }

    socket.rooms.clear()
    socket.connected = false
  }

  const io = {
    sockets: { sockets },
    to: emitter,
    in: (room: string) => ({
      socketsLeave: (rooms: string | string[]) => {
        for (const socket of inRoom(room)) {
          for (const target of Array.isArray(rooms) ? rooms : [rooms]) {
            socket.rooms.delete(target)
          }
        }
      },
      disconnectSockets: () => {
        disconnected.push(room)

        for (const socket of inRoom(room)) {
          disconnect(socket)
        }
      },
    }),
  } as unknown as Server

  const createSocket = (id: string, clientId = id) => {
    const rooms = new Set([id])
    const socket = {
      id,
      data: { clientId },
      connected: true,
      rooms,
      join: (room: string | string[]) => {
        if (socket.connected) {
          for (const target of Array.isArray(room) ? room : [room]) {
            rooms.add(target)
          }
        }
      },
      disconnect: () => {
        disconnect(socket)

        return socket
      },
      to: emitter,
      ...emitter(id),
    } as unknown as Socket
    sockets.set(id, socket)

    return socket
  }

  const events = (room: string, event: string) =>
    emitted.filter((e) => e.room === room && e.event === event)

  const lastEvent = (room: string, event: string) => events(room, event).at(-1)

  const lastStatus = (room: string) =>
    lastEvent(room, EVENTS.GAME.STATUS)?.data as EmittedStatus | undefined

  return {
    io,
    emitted,
    disconnected,
    createSocket,
    events,
    lastEvent,
    lastStatus,
  }
}
