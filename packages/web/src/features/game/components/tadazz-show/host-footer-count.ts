export function hostFooterCount(
  privateControls: boolean,
  roomId: string | null | undefined,
  presence:
    | {
        gameId: string
        connectedNow: number
        registeredTotal: number
      }
    | null
    | undefined,
) {
  if (!privateControls || !roomId || !presence || presence.gameId !== roomId) {
    return undefined
  }

  return {
    connected: presence.connectedNow,
    registered: presence.registeredTotal,
  }
}
