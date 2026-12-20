import { shouldShowLobbyPin } from "../../core/studio-timeline-schema"

/** Keep optional lobby links inside the negotiated sandbox wire contract. */
export function projectPackageLobbyAccess({
  inviteCode,
  joinMode,
  showPin,
  pinRequired,
  locked = false,
  showQr = true,
  origin,
}: {
  inviteCode?: string
  joinMode?: string
  showPin?: boolean
  pinRequired?: boolean
  locked?: boolean
  showQr?: boolean
  origin: string
}) {
  const webJoining = joinMode !== undefined && joinMode !== "phone-only"

  return {
    joinCode:
      !locked && shouldShowLobbyPin({ showPin, pinRequired })
        ? (inviteCode ?? "")
        : "",
    ...(webJoining && !locked && showQr ? { joinUrl: `${origin}/game` } : {}),
  }
}
