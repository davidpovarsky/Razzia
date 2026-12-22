import { projectLobbyJoin, resolveSavedLobbyPresentation } from "../../core"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import { resolveRoomJoin } from "../room-join/contract"

export function previewRoom(frame: ApplicationPreviewFrame) {
  const lobby = resolveSavedLobbyPresentation(frame.show.defaults?.lobby)
  const count = frame.lobbyPreview?.count ?? 0
  const roster =
    frame.lobbyPreview &&
    frame.role !== "player" &&
    lobby.playerDisplay &&
    lobby.playerDisplay !== "hidden"
      ? Array.from({ length: count }, (_, index) => ({
          id: `preview-${index + 1}`,
          label:
            frame.locale === "he"
              ? `משתתף ${index + 1}`
              : `Player ${index + 1}`,
          connected: true,
        }))
      : []
  const directory = {
    ...projectLobbyJoin(lobby),
    gameTitle: frame.show.title,
    lobbyTitle: lobby.lobbyTitle,
    instructions: lobby.instructions,
    playerDisplay: lobby.playerDisplay,
    animateConnections: lobby.animateConnections,
    roster,
  }
  const join = resolveRoomJoin({
    origin: "",
    role: frame.role,
    directory,
    connectedCount: count,
  })

  return {
    directory,
    join: frame.lobbyPreview
      ? { ...join, pending: false, locked: false, lockState: "open" as const }
      : join,
    count,
    recentPlayers: lobby.showRecentPlayers
      ? roster
          .slice(-3)
          .reverse()
          .map((row) => row.label)
      : undefined,
  }
}
