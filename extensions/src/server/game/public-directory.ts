import {
  isQuizExtrasV2,
  projectLobbyJoin,
  shouldShowLobbyPin,
  type LobbyPhoneRegion,
  type LobbyPresentation,
  type AnyQuizExtras,
  type PublicFullShowData,
} from "../../core/index"
import type { RosterEntry } from "./roster/types"

export type DirectoryProjection = "full" | "lobby"

function directoryScene(extras: AnyQuizExtras | null) {
  if (!extras || !isQuizExtrasV2(extras)) {
    return undefined
  }

  const scene = Object.values(extras.scenes).find(
    (item) =>
      item.kind === "animation" && item.preset === "representative-directory",
  )

  return scene?.kind === "animation" ? scene : undefined
}

/** Recognize the existing legacy lobby only from saved, complete table assignments. */
function usesSeatingPlan(
  extras: AnyQuizExtras | null,
  directory: ReturnType<typeof directoryScene>,
): boolean {
  if (directory?.seatingPlan === true) {
    return true
  }

  if (
    !extras ||
    !isQuizExtrasV2(extras) ||
    !directory ||
    directory.seatingPlan !== undefined ||
    directory.representatives !== undefined ||
    extras.defaults.lobby !== undefined ||
    extras.questionIds.length !== 10
  ) {
    return false
  }

  const { participants } = extras.roster

  return (
    participants.every(
      ({ tableNumber }) =>
        tableNumber !== undefined &&
        Number.isInteger(tableNumber) &&
        tableNumber >= 1 &&
        tableNumber <= 31,
    ) && new Set(participants.map(({ tableNumber }) => tableNumber)).size === 31
  )
}

/** Saved table shows keep their seating configuration instead of list defaults. */
export function usesSavedLobbyDirectory(extras: AnyQuizExtras | null): boolean {
  const directory = directoryScene(extras)

  return Boolean(directory?.dialNumber) || usesSeatingPlan(extras, directory)
}

/** Publish only the identity, display name and connection state of public rows. */
function attendanceRows(
  extras: AnyQuizExtras | null,
  entries?: readonly RosterEntry[],
  mode: "registered" | "connected" = "registered",
): PublicFullShowData["roster"] {
  if (!extras || !isQuizExtrasV2(extras)) {
    return undefined
  }

  // A host can attach, replace or remove the register after the room opens.
  // Public registered lists contain only pre-registration identities.
  // Connected-only mode includes admitted guests without their private contacts.
  let participants: Array<{
    rosterPlayerId: string
    displayName: string
    status: "not_joined" | "connected" | "disconnected"
  }> = []

  if (entries === undefined) {
    participants = extras.roster.participants.map((person) => ({
      ...person,
      status: "not_joined" as const,
    }))
  } else if (mode === "connected") {
    participants = entries.filter((person) => person.status === "connected")
  } else {
    participants = entries.filter((person) => person.preRegistered)
  }

  return participants.slice(0, 2000).map((entry) => ({
    id: entry.rosterPlayerId,
    label: publicPlayerLabel(entry.displayName),
    connected: entry.status === "connected",
  }))
}

/** Display names can themselves contain a caller's phone number. */
function publicPlayerLabel(name: string): string {
  const unnamedCaller = /^Caller_(\d{4})$/u.exec(name)

  if (unnamedCaller) {
    return `•••• ${unnamedCaller[1]}`
  }

  return name.replace(
    /\+?\d(?:[\s().-]*\d){6,}/gu,
    (number) => `•••• ${number.replace(/\D/gu, "").slice(-4)}`,
  )
}

function recentPlayerLabels(
  entries: readonly RosterEntry[],
  presentation: LobbyPresentation,
): string[] | undefined {
  if (
    presentation.showConnectionStrip === false ||
    presentation.showRecentPlayers !== true ||
    !presentation.playerDisplay ||
    presentation.playerDisplay === "hidden"
  ) {
    return undefined
  }

  return entries
    .filter(
      (entry) =>
        entry.status === "connected" &&
        (presentation.playerDisplay !== "registered" || entry.preRegistered),
    )
    .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
    .slice(0, 3)
    .map((entry) => publicPlayerLabel(entry.displayName))
}

/**
 * Every game starts in "registered" mode, so a room without any register
 * counted its callers but never named one. Such a room lists who is connected;
 * once a register or a seating plan exists, its guests stay private.
 */
function effectivePresentation(
  extras: AnyQuizExtras | null,
  entries: readonly RosterEntry[],
  presentation: LobbyPresentation,
): LobbyPresentation {
  const hasRegister =
    entries.some((entry) => entry.preRegistered) ||
    (extras !== null &&
      isQuizExtrasV2(extras) &&
      extras.roster.participants.length > 0) ||
    directoryScene(extras) !== undefined

  return presentation.playerDisplay === "registered" && !hasRegister
    ? { ...presentation, playerDisplay: "connected" }
    : presentation
}

/** Public projection only. Explicit roster table identity wins over old name matching. */
export function buildFullShowDirectory(
  extras: AnyQuizExtras | null,
  entries: readonly RosterEntry[],
  options?: {
    presentation: LobbyPresentation
    getAssignedDialNumber: (region: LobbyPhoneRegion) => string | undefined
    getSharedDialNumber?: (region: LobbyPhoneRegion) => string | undefined
    projection?: DirectoryProjection
    gameTitle?: string
  },
): PublicFullShowData {
  const directory = directoryScene(extras)
  const seatingPlan = usesSeatingPlan(extras, directory)
  const lobby =
    extras && isQuizExtrasV2(extras) ? extras.defaults.lobby : undefined
  const shown =
    options && effectivePresentation(extras, entries, options.presentation)
  const publishRoster =
    extras &&
    isQuizExtrasV2(extras) &&
    (options?.presentation.playerDisplay === "registered" ||
      options?.presentation.playerDisplay === "connected" ||
      (options?.presentation.playerDisplay === undefined &&
        extras.defaults.lobby?.showRoster))
  const roster = publishRoster
    ? attendanceRows(
        extras,
        entries,
        shown?.playerDisplay === "connected" ? "connected" : "registered",
      )
    : undefined

  const recentPlayers = shown && recentPlayerLabels(entries, shown)

  // Ordinary lobby envelopes do not consume table directories. Keep routed
  // join fields and attendance current without constructing discarded arrays.
  const gameTitle = options?.gameTitle?.trim().slice(0, 240)

  if (options?.projection === "lobby") {
    return {
      isLive: true,
      ...(gameTitle ? { gameTitle } : {}),
      ...projectLobbyJoin(
        options.presentation,
        directory?.dialNumber,
        options.getAssignedDialNumber,
        options.getSharedDialNumber,
      ),
      ...(roster ? { roster } : {}),
      ...(recentPlayers ? { recentPlayers } : {}),
      ...(options.presentation.playerDisplay
        ? { playerDisplay: options.presentation.playerDisplay }
        : {}),
      ...(options.presentation.animateConnections !== undefined
        ? { animateConnections: options.presentation.animateConnections }
        : {}),
    }
  }

  const authored = seatingPlan ? (directory?.representatives ?? []) : []
  const connectedTables = new Set<number>()
  const normalize = (name: string) =>
    name.trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-GB")
  entries.forEach((entry, index) => {
    if (entry.status !== "connected") {
      return
    }

    if (entry.tableNumber !== undefined || authored.length === 0) {
      connectedTables.add(entry.tableNumber ?? index + 1)

      return
    }

    for (const seat of authored) {
      if (normalize(seat.name) === normalize(entry.displayName)) {
        connectedTables.add(seat.table)
      }
    }
  })

  return {
    isLive: true,
    ...(gameTitle ? { gameTitle } : {}),
    ...projectLobbyJoin(
      options?.presentation ?? lobby,
      directory?.dialNumber,
      options?.getAssignedDialNumber,
      options?.getSharedDialNumber,
    ),
    ...(roster ? { roster } : {}),
    ...(recentPlayers ? { recentPlayers } : {}),
    ...(options?.presentation.playerDisplay
      ? { playerDisplay: options.presentation.playerDisplay }
      : {}),
    ...(options?.presentation.animateConnections !== undefined
      ? { animateConnections: options.presentation.animateConnections }
      : {}),
    ...(seatingPlan ? { seatingPlan: true } : {}),
    connectedTables: [...connectedTables],
    representatives:
      authored.length > 0
        ? authored
        : entries.map((entry, index) => ({
            table: entry.tableNumber ?? index + 1,
            name: entry.displayName,
          })),
  }
}

/** Keep the current ten-question lobby rule and recognize its complete legacy seating data. */
export function buildLobbyDirectory(
  extras: AnyQuizExtras | null,
  getLive?: (projection: DirectoryProjection) => PublicFullShowData | undefined,
  policy?: LobbyPresentation,
): PublicFullShowData {
  const directory = directoryScene(extras)
  const lobby =
    extras && isQuizExtrasV2(extras) ? extras.defaults.lobby : undefined
  const seatingPlan = usesSeatingPlan(extras, directory)
  const needsTableDirectory = Boolean(
    extras &&
    isQuizExtrasV2(extras) &&
    directory &&
    (seatingPlan ||
      (lobby === undefined &&
        extras.questionIds.length === 10 &&
        extras.roster.participants.length > 0)),
  )
  const live = getLive?.(needsTableDirectory ? "full" : "lobby")
  // The live delegate has already resolved the room policy against routed lines.
  const projection = live?.joinMode
    ? {
        joinMode: live.joinMode,
        ...(live.joinPrimary ? { joinPrimary: live.joinPrimary } : {}),
        ...(live.dialNumber ? { dialNumber: live.dialNumber } : {}),
        ...(live.dialNumbers ? { dialNumbers: live.dialNumbers } : {}),
        showPin: shouldShowLobbyPin(live),
        ...(live.pinRequired === true ? { pinRequired: true } : {}),
        ...(live.showQr !== undefined ? { showQr: live.showQr } : {}),
      }
    : projectLobbyJoin(
        policy ?? lobby,
        live?.dialNumber ?? directory?.dialNumber,
      )

  const settings = policy ?? lobby
  const lobbyTitle = policy?.lobbyTitle ?? lobby?.lobbyTitle
  const instructions = policy?.instructions ?? lobby?.instructions
  const base: PublicFullShowData = {
    isLive: live?.isLive ?? false,
    ...projection,
    ...(live?.gameTitle ? { gameTitle: live.gameTitle } : {}),
    ...(lobbyTitle ? { lobbyTitle } : {}),
    ...(instructions ? { instructions } : {}),
    ...(settings?.showConnectionStrip !== undefined
      ? { showConnectionStrip: settings.showConnectionStrip }
      : {}),
    ...(live?.recentPlayers ? { recentPlayers: live.recentPlayers } : {}),
    ...(policy?.playerDisplay === "registered" ||
    policy?.playerDisplay === "connected" ||
    (policy?.playerDisplay === undefined && lobby?.showRoster)
      ? { roster: live?.roster ?? attendanceRows(extras) ?? [] }
      : {}),
    ...(policy?.playerDisplay ? { playerDisplay: policy.playerDisplay } : {}),
    ...(policy?.animateConnections !== undefined
      ? { animateConnections: policy.animateConnections }
      : {}),
  }

  if (
    !extras ||
    !isQuizExtrasV2(extras) ||
    !directory ||
    (!seatingPlan &&
      (lobby !== undefined ||
        extras.questionIds.length !== 10 ||
        extras.roster.participants.length === 0))
  ) {
    return base
  }

  const authored = seatingPlan ? (directory.representatives ?? []) : []
  const fallback =
    authored.length > 0
      ? authored
      : extras.roster.participants.map((rep, index) => ({
          table: rep.tableNumber ?? index + 1,
          name: rep.displayName,
        }))
  const representatives = live?.representatives?.length
    ? live.representatives
    : fallback

  if (!representatives.length) {
    return base
  }

  return {
    ...base,
    ...(seatingPlan ? { seatingPlan: true } : {}),
    representatives,
    connectedTables: live?.connectedTables ?? [],
  }
}
