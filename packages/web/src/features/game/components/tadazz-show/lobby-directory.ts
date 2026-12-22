import {
  lobbyJoinModeSchema,
  lobbyJoinPrimarySchema,
  shouldShowLobbyPin,
  type PublicFullShowData,
} from "@razzia/extensions/core"

export interface PublicLobbyDirectory {
  dialNumber?: string
  dialNumbers?: PublicFullShowData["dialNumbers"]
  representatives?: Array<{ table: number; name: string }>
  connectedTables?: number[]
  seatingPlan?: boolean
  roster?: Array<{ id: string; label: string; connected: boolean }>
  joinMode?: PublicFullShowData["joinMode"]
  joinPrimary?: PublicFullShowData["joinPrimary"]
  showPin?: boolean
  pinRequired?: boolean
  showQr?: boolean
  playerDisplay?: "hidden" | "connected" | "registered"
  animateConnections?: boolean
  gameTitle?: string
  lobbyTitle?: string
  instructions?: string[]
  showConnectionStrip?: boolean
  recentPlayers?: string[]
}

/** Read only the server's public presentation fields, never a private roster. */
export function readPublicLobbyDirectory(
  value: unknown,
): PublicLobbyDirectory | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined
  }

  const source = value as Record<string, unknown>
  const joinMode = lobbyJoinModeSchema.safeParse(source.joinMode)
  const joinPrimary = lobbyJoinPrimarySchema.safeParse(source.joinPrimary)
  const tableNumber = (entry: unknown): entry is number =>
    typeof entry === "number" &&
    Number.isSafeInteger(entry) &&
    entry >= 1 &&
    entry <= 2000
  const representatives = Array.isArray(source.representatives)
    ? source.representatives.flatMap((entry: unknown) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          return []
        }

        const person = entry as Record<string, unknown>

        return tableNumber(person.table) &&
          typeof person.name === "string" &&
          person.name.trim()
          ? [{ table: person.table, name: person.name }]
          : []
      })
    : undefined

  const regional = source.dialNumbers
  const dialNumbers: Partial<Record<"il" | "uk", string>> = {}

  if (regional && typeof regional === "object" && !Array.isArray(regional)) {
    for (const country of ["il", "uk"] as const) {
      const dialNumber = (regional as Record<string, unknown>)[country]

      if (
        typeof dialNumber === "string" &&
        /^[+0-9 ()-]{5,32}$/u.test(dialNumber)
      ) {
        dialNumbers[country] = dialNumber
      }
    }
  }

  return {
    ...(joinMode.data !== "web-only" && (dialNumbers.il || dialNumbers.uk)
      ? { dialNumbers }
      : {}),
    ...(source.seatingPlan === true ? { seatingPlan: true } : {}),
    ...(joinMode.success ? { joinMode: joinMode.data } : {}),
    ...(joinPrimary.success ? { joinPrimary: joinPrimary.data } : {}),
    ...(typeof source.showPin === "boolean" || source.pinRequired === true
      ? { showPin: shouldShowLobbyPin(source) }
      : {}),
    ...(source.pinRequired === true ? { pinRequired: true } : {}),
    ...(typeof source.showQr === "boolean" ? { showQr: source.showQr } : {}),
    ...(source.playerDisplay === "hidden" ||
    source.playerDisplay === "connected" ||
    source.playerDisplay === "registered"
      ? { playerDisplay: source.playerDisplay }
      : {}),
    ...(typeof source.animateConnections === "boolean"
      ? { animateConnections: source.animateConnections }
      : {}),
    ...(typeof source.gameTitle === "string" && source.gameTitle.length <= 240
      ? { gameTitle: source.gameTitle }
      : {}),
    ...(typeof source.lobbyTitle === "string" && source.lobbyTitle.length <= 120
      ? { lobbyTitle: source.lobbyTitle }
      : {}),
    ...(typeof source.showConnectionStrip === "boolean"
      ? { showConnectionStrip: source.showConnectionStrip }
      : {}),
    ...(Array.isArray(source.recentPlayers)
      ? {
          recentPlayers: source.recentPlayers
            .filter(
              (label): label is string =>
                typeof label === "string" &&
                label.length > 0 &&
                label.length <= 160,
            )
            .slice(0, 3),
        }
      : {}),
    ...(Array.isArray(source.instructions)
      ? {
          instructions: source.instructions
            .filter(
              (line): line is string =>
                typeof line === "string" &&
                line.length > 0 &&
                line.length <= 500,
            )
            .slice(0, 8),
        }
      : {}),
    ...(Array.isArray(source.roster)
      ? {
          roster: source.roster.slice(0, 2000).flatMap((entry: unknown) => {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
              return []
            }

            const person = entry as Record<string, unknown>

            return typeof person.id === "string" &&
              person.id.length > 0 &&
              person.id.length <= 100 &&
              typeof person.label === "string" &&
              person.label.length > 0 &&
              person.label.length <= 160 &&
              typeof person.connected === "boolean"
              ? [
                  {
                    id: person.id,
                    label: person.label,
                    connected: person.connected,
                  },
                ]
              : []
          }),
        }
      : {}),
    ...(typeof source.dialNumber === "string" && source.dialNumber.length <= 100
      ? { dialNumber: source.dialNumber }
      : {}),
    ...(representatives ? { representatives } : {}),
    ...(Array.isArray(source.connectedTables)
      ? { connectedTables: source.connectedTables.filter(tableNumber) }
      : {}),
  }
}
