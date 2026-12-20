import { ThemeInstallationError } from "@razzia/extensions/server"
import type { SessionClaims } from "@razzia/common/types/auth"
import type {
  ManagedClientGamesResponse,
  ManagedClientLaunchResponse,
} from "@razzia/common/types/managed-clients"
import {
  managedClientGameId,
  managedClientLaunchValidator,
} from "@razzia/common/validators/managed-clients"
import { withAccount } from "./account-scope"
import { getQuizz } from "./config"
import {
  GameCreationRequestConflict,
  resolveNativeGameLaunchForRelease,
} from "./game-launch"
import { describeManagedClientGame } from "./managed-client-owner"
import { ManagedClientFailure, ManagedClientStore } from "./managed-clients"

export function requireManagedClientPrincipal(claims: SessionClaims) {
  const principal =
    claims.managedClientId && claims.sid
      ? new ManagedClientStore().session(claims.sub, claims.sid)
      : undefined

  if (!principal) {
    throw new ManagedClientFailure("client-session-expired", 401)
  }

  return principal
}

export async function listManagedClientGames(
  claims: SessionClaims,
): Promise<ManagedClientGamesResponse> {
  const principal = requireManagedClientPrincipal(claims)
  const client = new ManagedClientStore().get(principal.ownerId, principal.id)

  return await withAccount(principal.ownerId, () => {
    const owned = getQuizz()

    return {
      games: client.gameIds.map((id) => {
        const quiz = owned.find((item) => item.id === id)

        if (quiz) {
          const { savedRosterCount: _count, ...summary } =
            describeManagedClientGame(principal.ownerId, quiz)

          return summary
        }

        return {
          id,
          title: "",
          questionCount: 0,
          themeId: null,
          customTheme: false,
          available: false,
          unavailableReason: "game-unavailable" as const,
        }
      }),
    }
  })
}

export async function launchManagedClientGame(
  claims: SessionClaims,
  quizId: string,
  input: unknown,
): Promise<{ response: ManagedClientLaunchResponse; resumed: boolean }> {
  const request = managedClientLaunchValidator.safeParse(input)

  if (!request.success || !managedClientGameId.safeParse(quizId).success) {
    throw new ManagedClientFailure("client-invalid-request", 400)
  }

  const principal = requireManagedClientPrincipal(claims)
  const store = new ManagedClientStore()

  if (!store.assigned(principal.id, principal.ownerId, quizId)) {
    throw new ManagedClientFailure("client-game-unavailable", 404)
  }

  return await withAccount(principal.ownerId, async () => {
    const quiz = getQuizz().find((item) => item.id === quizId)

    if (!quiz) {
      throw new ManagedClientFailure("client-game-unavailable", 404)
    }

    if (!describeManagedClientGame(principal.ownerId, quiz).available) {
      throw new ManagedClientFailure("client-game-theme-unavailable", 409)
    }

    try {
      const { game, resumed } = await resolveNativeGameLaunchForRelease({
        managerId: principal.id,
        quiz,
        requestId: request.data.requestId,
        resumeActive: request.data.resumeActive,
        revalidate: () => {
          const current = requireManagedClientPrincipal(claims)
          if (
            current.id !== principal.id ||
            current.ownerId !== principal.ownerId ||
            !store.assigned(current.id, current.ownerId, quizId)
          ) {
            throw new ManagedClientFailure("client-game-unavailable", 404)
          }
        },
        delegation: {
          contentOwnerId: principal.ownerId,
          managedClientId: principal.id,
          sourceQuizId: quizId,
        },
      })

      return {
        response: {
          gameId: game.gameId,
          inviteCode: game.inviteCode,
          hostUrl: `/party/manager/${game.gameId}`,
          ...(resumed && request.data.resumeActive ? { resumed } : {}),
        },
        resumed,
      }
    } catch (error) {
      if (error instanceof ThemeInstallationError) {
        throw new ManagedClientFailure("client-game-theme-unavailable", 409)
      }

      if (error instanceof GameCreationRequestConflict) {
        throw new ManagedClientFailure("client-launch-request-conflict", 409)
      }

      throw error
    }
  })
}
