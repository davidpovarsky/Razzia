import type { QuizzWithId } from "@razzia/common/types/game"
import Game from "./game"
import { getIo } from "./io"
import Registry from "./registry"
import { assertRoomAdmission } from "./release-admission"
import {
  reserveInviteCodeForRelease,
  reserveRoomInviteCode,
  RoomInviteRoutingUnavailable,
  type RoomInviteReservation,
} from "./room-invite-reservation"

import {
  claimNativeRoomLaunch,
  findNativeRoomLaunch,
  GameCreationRequestConflict,
} from "./room-launch-affinity"

export { GameCreationRequestConflict } from "./room-launch-affinity"

// Preserve the local retry behavior when multi-generation mode is disabled.
const creationRequests = new WeakMap<Game, Set<string>>()

interface NativeGameLaunchInput {
  managerId: string
  quiz: QuizzWithId
  requestId?: string
  mode?: "live" | "practice"
  resumeActive?: boolean
  revalidate?: () => void
  delegation?: {
    contentOwnerId: string
    managedClientId: string
    sourceQuizId: string
  }
}

/** Retain the original direct creation interface for non-host callers. */
export function launchNativeGame(input: NativeGameLaunchInput): Game {
  return resolveNativeGameLaunch(input).game
}

function rememberRequest(input: NativeGameLaunchInput, game: Game): Game {
  if (input.requestId) {
    const requests = creationRequests.get(game) ?? new Set<string>()
    requests.add(input.requestId)
    creationRequests.set(game, requests)
  }
  return game
}

function resumableGame(
  input: NativeGameLaunchInput,
  games: Game[],
): Game | undefined {
  const mode = input.mode ?? "live"
  const scope = (game: Game) =>
    game.manager.clientId === input.managerId &&
    game.contentOwnerId ===
      (input.delegation?.contentOwnerId ?? input.managerId) &&
    game.managedClientId === input.delegation?.managedClientId &&
    game.sourceQuizId === input.quiz.id &&
    game.billingMode === mode

  const requestId = input.requestId
  if (requestId) {
    const existing = games.find(
      (game) =>
        game.manager.clientId === input.managerId &&
        creationRequests.get(game)?.has(requestId),
    )

    if (existing) {
      if (!scope(existing)) {
        throw new GameCreationRequestConflict()
      }
      return existing
    }
  }

  if (input.resumeActive) {
    const active = games.filter(
      (game) => scope(game) && game.canResumeFromLibrary,
    )
    if (active.length > 1) {
      // Keep the exact live link authoritative when an older caller launched several rooms.
      throw new GameCreationRequestConflict()
    }
    return active[0]
  }
}

function launchIdentity(input: NativeGameLaunchInput) {
  return {
    managerId: input.managerId,
    ownerId: input.delegation?.contentOwnerId ?? input.managerId,
    managedClientId: input.delegation?.managedClientId,
    quizId: input.quiz.id,
    mode: input.mode ?? "live",
    requestId: input.requestId,
    resumeActive: input.resumeActive,
  }
}

function completeNativeGameLaunch(
  input: NativeGameLaunchInput,
  precheckedReservation?: RoomInviteReservation,
) {
  const registry = Registry.getInstance()
  const games = registry.getAllGames()
  let reservation = precheckedReservation
  let candidate: Game | undefined
  let registered = false

  try {
    input.revalidate?.()
    const result = claimNativeRoomLaunch(
      launchIdentity(input),
      (claimedGameId) => {
        const existing = claimedGameId
          ? registry.getGameById(claimedGameId)
          : resumableGame(input, games)
        if (existing) {
          return { game: existing, resumed: true as const }
        }
        if (claimedGameId) {
          // A crashed owner can leave a lease, but a retry may never start a replacement.
          throw new RoomInviteRoutingUnavailable()
        }

        assertRoomAdmission()
        reservation ??= reserveRoomInviteCode(
          games.map((item) => item.inviteCode),
        )
        candidate = new Game(
          getIo(),
          input.managerId,
          input.quiz,
          input.delegation,
          input.mode ?? "live",
          reservation?.code,
        )
        return { game: candidate, resumed: false as const }
      },
    )

    if (result.resumed) {
      reservation?.release()
    } else {
      registry.addGame(result.game, reservation)
      registered = true
      result.game.bindRoomLaunchOwnership()
      registry.markGameAsEmpty(result.game)
      result.game.recordActivityCreated()
    }

    return {
      game: rememberRequest(input, result.game),
      resumed: result.resumed,
    }
  } catch (error) {
    if (!registered) {
      reservation?.release()
      try {
        candidate?.dispose()
      } catch {
        console.error(
          "Could not dispose a room whose launch was not registered",
        )
      }
    }
    throw error
  }
}

/** Preserve the synchronous native launch interface for local callers. */
export function resolveNativeGameLaunch(input: NativeGameLaunchInput) {
  return completeNativeGameLaunch(input)
}

/** Host APIs check the old compatibility generation before publishing a new code. */
export async function resolveNativeGameLaunchForRelease(
  input: NativeGameLaunchInput,
) {
  if (!process.env.TADAZZ_RELEASE_ROOM_CHECK_URL) {
    return completeNativeGameLaunch(input)
  }

  const games = Registry.getInstance().getAllGames()
  const existing = resumableGame(input, games)
  if (
    existing ||
    ((input.requestId || input.resumeActive) &&
      findNativeRoomLaunch(launchIdentity(input)))
  ) {
    return completeNativeGameLaunch(input)
  }

  assertRoomAdmission()
  const reservation = await reserveInviteCodeForRelease(
    games.map((game) => game.inviteCode),
  )
  // A request may have completed on this process while the legacy check was in flight.
  return completeNativeGameLaunch(input, reservation)
}
