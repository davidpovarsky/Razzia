import type { HostPresenceSnapshot } from "@razzia/extensions/core"

const pending = new Map<
  string,
  (value: { presence: HostPresenceSnapshot }) => void
>()
let deferred = false

export function presence(gameId: string, seq = 1): HostPresenceSnapshot {
  return {
    v: 1,
    gameId,
    seq,
    phoneInviteOnly: false,
    registeredTotal: 0,
    connectedNow: 0,
    disconnectedNow: 0,
    players: [],
  }
}

export function deferRoster() {
  deferred = true
}

export function resetRoster() {
  deferred = false
  pending.clear()
}

export function resolveRoster(gameId: string, seq = 1) {
  const resolve = pending.get(gameId)

  if (!resolve) {
    throw new Error(`No owned roster request for ${gameId}`)
  }

  pending.delete(gameId)
  resolve({ presence: presence(gameId, seq) })
}

export function fetchGameRoster(gameId: string) {
  if (!deferred) {
    return Promise.resolve({ presence: presence(gameId) })
  }

  return new Promise<{ presence: HostPresenceSnapshot }>((resolve) => {
    pending.set(gameId, resolve)
  })
}
