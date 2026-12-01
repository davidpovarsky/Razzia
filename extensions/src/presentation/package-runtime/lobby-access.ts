/** Keep optional lobby links inside the negotiated sandbox wire contract. */
export function projectPackageLobbyAccess({
  inviteCode,
  joinMode,
  showPin,
  origin,
}: {
  inviteCode?: string
  joinMode?: string
  showPin?: boolean
  origin: string
}) {
  const webJoining = joinMode !== undefined && joinMode !== "phone-only"

  return {
    joinCode: (showPin ?? webJoining) ? (inviteCode ?? "") : "",
    ...(webJoining ? { joinUrl: `${origin}/game` } : {}),
  }
}
