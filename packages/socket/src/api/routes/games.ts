import { bodyLimit } from "hono/body-limit"
import { ThemeInstallationError } from "@razzia/extensions/server"
import { lobbyPresentationSchema } from "@razzia/extensions/core"
import { gameExtensionRoutes } from "@razzia/socket/api/extensions/game-routes"
import { zValidator } from "@hono/zod-validator"
import {
  checkGameValidator,
  createGameValidator,
  gameSettingsValidator,
  joinGameValidator,
} from "@razzia/common/validators/game"
import { resolveGameJoin } from "@razzia/socket/api/extensions/join-policy"
import { apiFactory } from "@razzia/socket/api/factory"
import {
  readClaims,
  requireManager,
  requireRoomHost,
  requireSession,
} from "@razzia/socket/api/middleware"
import { i18nHook } from "@razzia/socket/api/validation"
import { mintJoinTicket } from "@razzia/socket/services/auth"
import { grantMediaForGuest } from "@razzia/socket/services/media-access"
import { getQuizz } from "@razzia/socket/services/config"
import {
  GameCreationRequestConflict,
  launchNativeGame,
} from "@razzia/socket/services/game-launch"
import Registry from "@razzia/socket/services/registry"
import { isManagedClientRequest } from "@razzia/socket/services/managed-client-session"
import { canHostGame } from "@razzia/socket/services/managed-client-authorization"
import { StatusCodes } from "http-status-codes"
import {
  activityContextForClaims,
  activityForRequest,
} from "../../services/activity-instrumentation"

// Apply the upstream JSON budget only to the four native endpoints.
// Nested extension routes own their admission order and payload limits.
const nativeGameBody = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => c.json({ error: "errors:invalidRequest" }, 413),
})

const routes = apiFactory
  .createApp()
  .post(
    "/",
    requireManager,
    nativeGameBody,
    zValidator("json", createGameValidator, i18nHook),
    (c) => {
      const { quizzId, requestId, mode } = c.req.valid("json")
      const quizz = getQuizz().find((q) => q.id === quizzId)

      if (!quizz) {
        return c.json({ error: "errors:quizz.notFound" }, StatusCodes.NOT_FOUND)
      }

      try {
        const game = launchNativeGame({
          managerId: c.get("claims").sub,
          quiz: quizz,
          requestId,
          mode,
        })
        game.bindActivityContext(activityContextForClaims(c.get("claims"), c))
        activityForRequest("game.launched", c, {
          quizId: quizzId,
          roomId: game.gameId,
          mode: mode === "practice" ? "preview" : "live",
          outcome: "success",
          dedupKey: `launched:${game.gameId}`,
          metadata: { status: "lobby" },
        })

        return c.json(
          { gameId: game.gameId, inviteCode: game.inviteCode },
          StatusCodes.CREATED,
        )
      } catch (error) {
        if (error instanceof ThemeInstallationError) {
          return c.json(
            { error: "errors:extensions.themeUnavailable" },
            StatusCodes.CONFLICT,
          )
        }

        if (error instanceof GameCreationRequestConflict) {
          return c.json({ error: error.message }, StatusCodes.CONFLICT)
        }

        throw error
      }
    },
  )
  .patch(
    "/:gameId/settings",
    requireRoomHost,
    nativeGameBody,
    zValidator(
      "json",
      gameSettingsValidator.extend({
        lobbyPresentation: lobbyPresentationSchema.optional(),
      }),
      i18nHook,
    ),
    (c) => {
      const game = Registry.getInstance().getGameById(c.req.param("gameId"))

      if (!game || game.manager.clientId !== c.get("claims").sub) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      const { lobbyPresentation, ...settings } = c.req.valid("json")

      if (!game.updateSettings(settings, lobbyPresentation)) {
        return c.json(
          { error: "errors:game.alreadyStarted" },
          StatusCodes.CONFLICT,
        )
      }

      return c.json({ settings: game.settings })
    },
  )
  .post(
    "/check",
    nativeGameBody,
    zValidator("json", checkGameValidator, i18nHook),
    async (c) => {
      const { inviteCode } = c.req.valid("json")
      const claims = isManagedClientRequest(c) ? await readClaims(c) : undefined

      if (isManagedClientRequest(c) && !claims?.managedClientId) {
        return c.json(
          { error: "client-session-expired" },
          StatusCodes.UNAUTHORIZED,
        )
      }

      const game = Registry.getInstance().getGameByInviteCode(inviteCode)

      if (!game || (claims && !canHostGame(claims, game))) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      if (game.locked) {
        return c.json({ error: "errors:game.locked" }, StatusCodes.FORBIDDEN)
      }

      // Checking a short invitation code discloses join policy only. Media is
      // granted after admission or through the separate public projector URL.
      return c.json({ generatedUsernames: game.settings.generatedUsernames })
    },
  )
  .post(
    "/join",
    requireSession,
    nativeGameBody,
    zValidator("json", joinGameValidator, i18nHook),
    async (c) => {
      const { inviteCode, username, phone, source } = c.req.valid("json")
      const game = Registry.getInstance().getGameByInviteCode(inviteCode)

      if (!game) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      const { sub } = c.get("claims")
      const identity = { username, phoneE164: phone, source }
      const phoneAllowed = () => game.allowsBrowserPhoneIdentity(sub, identity)
      const phoneDenied = () =>
        c.json(
          {
            error: "errors:auth.unauthorized",
            reason: "phone_protocol_required",
          },
          StatusCodes.FORBIDDEN,
        )

      if (!phoneAllowed()) {
        return phoneDenied()
      }

      if (game.manager.clientId === sub) {
        return c.json(
          { error: "errors:game.managerCannotJoin" },
          StatusCodes.FORBIDDEN,
        )
      }

      const resolution = resolveGameJoin(game, {
        clientId: sub,
        username,
        phone,
        source,
      })

      if (resolution.kind === "existing") {
        await grantMediaForGuest(c, game.gameId)

        if (!phoneAllowed()) {
          return phoneDenied()
        }

        return c.json({
          gameId: game.gameId,
          ticket: null,
          username: resolution.username,
        })
      }

      if (resolution.kind === "denied") {
        return c.json(
          {
            error: resolution.error,
            ...(resolution.reason ? { reason: resolution.reason } : {}),
          },
          resolution.status,
        )
      }

      const name = resolution.identity.username
      if (name && !resolution.identity.rosterPlayerId && game.isUsernameTaken(name)) {
        return c.json({ error: "errors:auth.usernameTaken" }, StatusCodes.CONFLICT)
      }
      await grantMediaForGuest(c, game.gameId)

      if (!phoneAllowed()) {
        return phoneDenied()
      }

      const ticket = await mintJoinTicket(sub, game.gameId, resolution.identity)

      if (!phoneAllowed()) {
        return phoneDenied()
      }

      return c.json({
        gameId: game.gameId,
        ticket,
        username: resolution.identity.username ?? null,
        rosterPlayerId: resolution.identity.rosterPlayerId ?? null,
      })
    },
  )
  .route("/", gameExtensionRoutes)

export const games = routes
