import { shouldShowLobbyPin } from "../../core/studio-timeline-schema"

/** Keep optional lobby links inside the negotiated sandbox wire contract. */
export function projectPackageLobbyAccess({
  inviteCode,
  joinMode,
  showPin,
  pinRequired,
  origin,
}: {
  inviteCode?: string
  joinMode?: string
  showPin?: boolean
  pinRequired?: boolean
  origin: string
}) {
  const webJoining = joinMode !== undefined && joinMode !== "phone-only"

  return {
    joinCode: shouldShowLobbyPin({ showPin, pinRequired })
      ? (inviteCode ?? "")
      : "",
    ...(webJoining ? { joinUrl: `${origin}/game` } : {}),
  }
}
