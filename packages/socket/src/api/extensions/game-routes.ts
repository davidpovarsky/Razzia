/** Downstream HTTP adapters. These routes are not part of Razzia upstream. */
import { zValidator } from "@hono/zod-validator"
import { bodyLimit } from "hono/body-limit"
import { requirePilotBackendSecret } from "@razzia/socket/services/pilot-auth"
import {
  MAX_ROSTER_IMPORT_BYTES,
  createRosterImportTooLargeResult,
  normalizePhoneE164,
  parseRosterImportFile,
  rosterParticipantSchema,
} from "@razzia/extensions/core"
import { apiFactory } from "@razzia/socket/api/factory"
import { readClaims, requireRoomHost } from "@razzia/socket/api/middleware"
import { isManagedClientRequest } from "@razzia/socket/services/managed-client-session"
import { canHostGame } from "@razzia/socket/services/managed-client-authorization"
import { isPhoneLifecycleV2Adopted } from "@razzia/extensions/server"
import { i18nHook } from "@razzia/socket/api/validation"
import { grantMediaForGuest } from "@razzia/socket/services/media-access"
import Game from "@razzia/socket/services/game"
import { selectQuizPilotTarget } from "@razzia/socket/services/game/pilot-target"
import { selectDialedPilotTarget } from "@razzia/socket/services/game/pilot-dial-target"
import Registry from "@razzia/socket/services/registry"
import { StatusCodes } from "http-status-codes"
import { z } from "zod"
import {
  closedPhoneRoomContext,
  phoneLineMetadata,
  recordPhoneActivity,
  rememberPhoneLine,
} from "@razzia/socket/services/activity-phone"
import type { ActivityContext } from "@razzia/socket/services/activity-instrumentation"
import { recordActivity } from "@razzia/socket/services/activity-runtime"
import { rosterImportBodyLimit } from "./roster-import-body"

function joinDenialReason(
  error: string | undefined,
  inviteOnly: boolean | undefined,
  fallback?: string,
) {
  if (
    error === "extensions:billing.errors.participantLimit" ||
    error === "extensions:billing.errors.practiceParticipantLimit"
  ) {
    return "participant_limit"
  }

  return fallback ?? (inviteOnly ? "phone_invite_only" : "locked")
}

const upsertRosterBodySchema = z.object({
  rosterPlayerId: z.string().min(1).max(64).optional(),
  displayName: z.string().min(1).max(40),
  phone: z.string().max(40).nullable().optional(),
})

const importRosterBodySchema = z.object({
  filename: z.string().min(1).max(255),
  contentBase64: z.string().min(1),
  commit: z.boolean().optional(),
  phoneInviteOnly: z.boolean().optional(),
})

const commitParsedRosterBodySchema = z.object({
  participants: z.array(rosterParticipantSchema).max(2000),
  phoneInviteOnly: z.boolean().optional(),
})

const pilotPhoneBodySchema = z.object({
  action: z.enum(["join_or_poll", "answer", "hangup"]),
  callId: z.string().min(1).max(128),
  phone: z.string().max(64).nullable().optional(),
  inviteCode: z.string().max(16).optional(),
  gameId: z.string().max(64).optional(),
  rosterPlayerId: z.string().max(64).optional(),
  answerIndex: z.number().int().min(0).max(9).optional(),
  answerIndexes: z.array(z.number().int().min(0).max(4)).min(1).max(5).optional(),
  epoch: z.number().int().nonnegative().optional(),
  dialedNumber: z
    .string()
    .regex(/^\+?\d{5,20}$/)
    .optional(),
})

const pilotPhoneObservation = z.strictObject({
  name: z.enum(["phone.inbound", "phone.playback", "phone.failed"]),
  callId: z.string().min(1).max(128),
  gameId: z.string().max(64).optional(),
  inviteCode: z.string().max(16).optional(),
  dialedNumber: z
    .string()
    .regex(/^\+?\d{5,20}$/u)
    .optional(),
  provider: z.enum(["yemot", "sip", "bms"]).optional(),
  lineId: z
    .enum([
      "israel-shared",
      "uk-shared",
      "sip-uk",
      "bms-preview",
      "bms-archive",
    ])
    .optional(),
  language: z.enum(["he", "en", "unknown"]).optional(),
  asset: z.enum(["greeting", "join_music", "question", "other"]).optional(),
  // This gateway has no provider delivery acknowledgement. It may only report
  // the instruction it requested or its own failure, never caller hearing.
  verification: z.enum(["requested", "failed", "unknown"]).optional(),
  reasonCode: z
    .enum(["network", "provider_unavailable", "timeout", "unknown"])
    .optional(),
  occurrence: z
    .string()
    .regex(/^[A-Za-z0-9_:-]{1,80}$/u)
    .optional(),
  latencyMs: z.number().min(0).max(60_000).optional(),
})
const pilotActivityBody = z.union([
  pilotPhoneObservation,
  z.strictObject({
    name: z.literal("health.sample"),
    provider: z.enum(["yemot", "sip", "bms"]),
    available: z.boolean(),
    statusCode: z.number().int().min(100).max(599).optional(),
    latencyMs: z.number().min(0).max(60_000),
  }),
])

function phoneContext(game: Game | null): ActivityContext {
  if (!game) {
    return {}
  }

  return {
    tenantId: game.contentOwnerId,
    accountId: game.managedClientId ? null : game.contentOwnerId,
    clientId: game.managedClientId ?? null,
    roomId: game.gameId,
    quizId: game.quizId ?? null,
    actorClass: game.activitySnapshot.actorClass,
    mode: "live",
  }
}

function resolvePilotTargetGame(
  registry: Registry,
  {
    gameId,
    inviteCode,
    dialedNumber,
  }: { gameId?: string; inviteCode?: string; dialedNumber?: string },
): { game: Game | null; error?: string } {
  if (dialedNumber && process.env.TADA_PILOT_DIAL_TARGETS) {
    return selectDialedPilotTarget(
      registry.getAllGames(),
      dialedNumber,
      process.env.TADA_PILOT_DIAL_TARGETS,
    )
  }

  const targetGameId = gameId ?? process.env.TADA_ACTIVE_GAME_ID
  const targetInviteCode = inviteCode ?? process.env.TADA_ACTIVE_INVITE_CODE

  if (targetGameId) {
    const byId = registry.getGameById(targetGameId)

    return byId ? { game: byId } : { game: null, error: "errors:game.notFound" }
  }

  if (targetInviteCode) {
    const byCode = registry.getGameByInviteCode(targetInviteCode)

    return byCode
      ? { game: byCode }
      : { game: null, error: "errors:game.notFound" }
  }

  const allGames = registry.getAllGames()

  if (process.env.TADA_PILOT_QUIZ_ID) {
    return selectQuizPilotTarget(
      allGames,
      process.env.TADA_PILOT_QUIZ_ID,
      process.env.TADA_PILOT_OWNER_ID,
    )
  }

  if (allGames.length === 0) {
    return { game: null, error: "errors:game.notFound" }
  }

  if (allGames.length === 1) {
    return { game: allGames[0] }
  }

  // If multiple games exist and no explicit gameId or inviteCode provided: fail closed!
  return { game: null, error: "errors:game.ambiguousTargetGame" }
}

export const gameExtensionRoutes = apiFactory
  .createApp()
  // Public projector displays use an unguessable live game ID, never account credentials.
  .get("/:gameId/display-media", async (c) => {
    const claims = isManagedClientRequest(c) ? await readClaims(c) : undefined

    if (isManagedClientRequest(c) && !claims?.managedClientId) {
      return c.json(
        { error: "client-session-expired" },
        StatusCodes.UNAUTHORIZED,
      )
    }

    const game = Registry.getInstance().getGameById(c.req.param("gameId"))

    if (!game || (claims && !canHostGame(claims, game))) {
      return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
    }

    await grantMediaForGuest(c, game.gameId)

    return c.json({ status: "ready" })
  })
  .get("/:gameId/roster", requireRoomHost, async (c) => {
    const game = Registry.getInstance().getGameById(c.req.param("gameId"))

    if (!game || game.manager.clientId !== c.get("claims").sub) {
      return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
    }

    // A manager may have a valid Bearer session but no /media cookie after
    // reopening a previously created room. Refresh the room-bound ticket.
    await grantMediaForGuest(c, game.gameId)

    return c.json({ presence: game.getHostPresenceSnapshot() })
  })
  .patch(
    "/:gameId/roster/settings",
    requireRoomHost,
    zValidator(
      "json",
      z
        .object({
          phoneInviteOnly: z.boolean().optional(),
          allowUnregisteredPlayers: z.boolean().optional(),
        })
        .refine(
          (value) =>
            value.phoneInviteOnly !== undefined ||
            value.allowUnregisteredPlayers !== undefined,
        ),
      i18nHook,
    ),
    (c) => {
      const game = Registry.getInstance().getGameById(c.req.param("gameId"))

      if (!game || game.manager.clientId !== c.get("claims").sub) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      game.setRosterJoinSettings(c.req.valid("json"))

      return c.json({ presence: game.getHostPresenceSnapshot() })
    },
  )
  .post(
    "/:gameId/roster",
    requireRoomHost,
    zValidator("json", upsertRosterBodySchema, i18nHook),
    (c) => {
      const game = Registry.getInstance().getGameById(c.req.param("gameId"))

      if (!game || game.manager.clientId !== c.get("claims").sub) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      try {
        const participant = game.upsertRosterParticipant(c.req.valid("json"))

        return c.json({
          participant,
          presence: game.getHostPresenceSnapshot(),
        })
      } catch (error) {
        return c.json(
          {
            error:
              error instanceof Error ? error.message : "errors:invalidRequest",
          },
          StatusCodes.BAD_REQUEST,
        )
      }
    },
  )
  .delete("/:gameId/roster/:rosterPlayerId", requireRoomHost, (c) => {
    const game = Registry.getInstance().getGameById(c.req.param("gameId"))

    if (!game || game.manager.clientId !== c.get("claims").sub) {
      return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
    }

    const removed = game.removeRosterParticipant(c.req.param("rosterPlayerId"))

    if (!removed) {
      return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
    }

    return c.json({ presence: game.getHostPresenceSnapshot() })
  })
  .post(
    "/:gameId/roster/import",
    requireRoomHost,
    rosterImportBodyLimit,
    zValidator("json", importRosterBodySchema, i18nHook),
    (c) => {
      const game = Registry.getInstance().getGameById(c.req.param("gameId"))

      if (!game || game.manager.clientId !== c.get("claims").sub) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      const { filename, contentBase64, commit, phoneInviteOnly } =
        c.req.valid("json")
      const snapshot = game.getHostPresenceSnapshot()
      const existingParticipants = snapshot.players
        .filter((p) => p.phoneE164 !== null)
        .map((p) => ({
          rosterPlayerId: p.rosterPlayerId,
          displayName: p.displayName,
          phoneE164: p.phoneE164,
        }))

      // Buffer.byteLength is an allocation-free upper bound for Base64 input.
      // Keep the original parser result/error contract for an oversized file.
      const importResult =
        Buffer.byteLength(contentBase64, "base64") > MAX_ROSTER_IMPORT_BYTES
          ? createRosterImportTooLargeResult(filename)
          : parseRosterImportFile(
              new Uint8Array(Buffer.from(contentBase64, "base64")),
              filename,
              existingParticipants,
            )

      if (!importResult.ok) {
        return c.json(
          {
            error: importResult.fatalError ?? "errors:invalidRequest",
            importResult,
          },
          StatusCodes.BAD_REQUEST,
        )
      }

      if (commit) {
        game.replaceRosterParticipants(
          importResult.validParticipants,
          phoneInviteOnly,
        )
      }

      return c.json({
        importResult,
        presence: game.getHostPresenceSnapshot(),
      })
    },
  )
  .put(
    "/:gameId/roster/participants",
    requireRoomHost,
    zValidator("json", commitParsedRosterBodySchema, i18nHook),
    (c) => {
      const game = Registry.getInstance().getGameById(c.req.param("gameId"))

      if (!game || game.manager.clientId !== c.get("claims").sub) {
        return c.json({ error: "errors:game.notFound" }, StatusCodes.NOT_FOUND)
      }

      const { participants, phoneInviteOnly } = c.req.valid("json")
      game.replaceRosterParticipants(participants, phoneInviteOnly)

      return c.json({ presence: game.getHostPresenceSnapshot() })
    },
  )
  .post(
    "/pilot-phone/activity",
    requirePilotBackendSecret,
    bodyLimit({ maxSize: 2048 }),
    zValidator("json", pilotActivityBody, i18nHook),
    (c) => {
      const body = c.req.valid("json")

      if (body.name === "health.sample") {
        recordActivity({
          name: "health.sample",
          source: "server",
          evidence: "server_confirmed",
          outcome: body.available ? "success" : "failure",
          correlationId: `phone:${body.provider}`,
          metadata: {
            component: "phone",
            available: body.available,
            latencyMs: body.latencyMs,
            ...(body.statusCode ? { statusCode: body.statusCode } : {}),
          },
        })

        return c.json({ received: true }, 202)
      }
      // A shared-line welcome precedes room-code entry. Never attach it to a
      // coincidental sole open game or a retired fixed-room environment flag.

      let game: Game | null | undefined = null

      if (body.gameId) {
        game = Registry.getInstance().getGameById(body.gameId)
      } else if (body.inviteCode) {
        game = Registry.getInstance().getGameByInviteCode(body.inviteCode)
      }

      const configured = phoneLineMetadata(body.dialedNumber)
      const line = {
        lineId: body.lineId ?? configured.lineId,
        provider:
          body.provider ??
          (configured.provider === "unknown" ? "yemot" : configured.provider),
        language: body.language ?? configured.language,
      }
      rememberPhoneLine(body.callId, line)
      recordPhoneActivity(phoneContext(game ?? null), {
        ...body,
        ...line,
      })

      return c.json({ received: true }, 202)
    },
  )
  .post(
    "/pilot-phone",
    requirePilotBackendSecret,
    // This protocol contains only short scalar fields; authenticate before
    // reading or validating an untrusted request body.
    bodyLimit({ maxSize: 16 * 1024 }),
    zValidator("json", pilotPhoneBodySchema, i18nHook),
    async (c, next) => {
      const body = c.req.valid("json")
      const { game } = resolvePilotTargetGame(Registry.getInstance(), body)
      const context = phoneContext(game)
      const closedContext =
        !game && !body.dialedNumber && !body.inviteCode
          ? closedPhoneRoomContext(body.callId, body.gameId)
          : undefined
      const line = phoneLineMetadata(body.dialedNumber)
      rememberPhoneLine(body.callId, line)

      if (body.action !== "hangup") {
        recordPhoneActivity(context, {
          name: "phone.inbound",
          callId: body.callId,
          ...line,
        })
      }

      const began = performance.now()
      await next()
      let reasonCode = "unknown"

      if (c.res.status === 404) {
        reasonCode = "invalid_room"
      }

      if (c.res.status === 403) {
        reasonCode = "forbidden"
      }

      if (game && body.action === "join_or_poll" && c.res.status < 400) {
        recordPhoneActivity(context, {
          name: "phone.room.verified",
          callId: body.callId,
          ...line,
          latencyMs: performance.now() - began,
        })
      }

      if (c.res.status === 404 && closedContext) {
        recordPhoneActivity(closedContext, {
          name: "phone.disconnected",
          callId: body.callId,
          ...line,
          latencyMs: performance.now() - began,
          reasonCode: "room_closed",
        })
      } else if (c.res.status >= 400) {
        recordPhoneActivity(context, {
          name: "phone.failed",
          callId: body.callId,
          ...line,
          latencyMs: performance.now() - began,
          reasonCode,
        })
      }
    },
    (c) => {
      const body = c.req.valid("json")
      const registry = Registry.getInstance()
      const resolved = resolvePilotTargetGame(registry, body)

      if (!resolved.game) {
        const closed =
          !body.dialedNumber &&
          !body.inviteCode &&
          closedPhoneRoomContext(body.callId, body.gameId)

        return c.json(
          {
            ok: false,
            error: resolved.error ?? "errors:game.notFound",
            ...(closed ? { reason: "room_closed" } : {}),
          },
          StatusCodes.NOT_FOUND,
        )
      }

      const { game } = resolved

      if (isPhoneLifecycleV2Adopted(game)) {
        return c.json(
          { ok: false, reason: "phone_protocol_required" },
          StatusCodes.FORBIDDEN,
        )
      }

      if (body.rosterPlayerId) {
        const claimedEntry = game.getRosterEntry(body.rosterPlayerId)
        const callerPhone = normalizePhoneE164(body.phone)

        if (
          !claimedEntry ||
          !callerPhone ||
          callerPhone !== claimedEntry.phoneE164
        ) {
          return c.json(
            { ok: false, reason: "caller_binding_mismatch" },
            StatusCodes.FORBIDDEN,
          )
        }
      }

      if (body.action === "join_or_poll") {
        let rosterId = body.rosterPlayerId
        let joinRes: ReturnType<Game["joinOrRebindPhoneCaller"]> | null = null

        if (!rosterId || !game.getRosterEntry(rosterId)) {
          joinRes = game.joinOrRebindPhoneCaller({
            phoneRaw: body.phone,
            callId: body.callId,
          })

          if (!joinRes.ok || !joinRes.rosterPlayerId) {
            return c.json(
              {
                ok: false,
                error: joinRes.error ?? "errors:game.locked",
                reason: joinDenialReason(
                  joinRes.error,
                  game.settings.phoneInviteOnly,
                ),
              },
              StatusCodes.FORBIDDEN,
            )
          }

          rosterId = joinRes.rosterPlayerId
        } else {
          // Ensure connected if polling after a brief drop or rebind
          const existingEntry = game.getRosterEntry(rosterId)

          if (
            existingEntry?.status === "connected" &&
            existingEntry.activeCallId !== body.callId
          ) {
            return c.json(
              { ok: false, joined: false, reason: "stale_call" },
              StatusCodes.FORBIDDEN,
            )
          }

          if (existingEntry && existingEntry.status !== "connected") {
            joinRes = game.joinOrRebindPhoneCaller({
              phoneRaw: body.phone ?? existingEntry.phoneE164,
              callId: body.callId,
              rosterPlayerId: rosterId,
            })

            if (!joinRes.ok || !joinRes.rosterPlayerId) {
              return c.json(
                {
                  ok: false,
                  reason: joinDenialReason(
                    joinRes.error,
                    game.settings.phoneInviteOnly,
                    "caller_admission_denied",
                  ),
                },
                StatusCodes.FORBIDDEN,
              )
            }
          }
        }

        const qState = game.getQuestionStateForGateway(rosterId)
        const entry = game.getRosterEntry(rosterId)

        return c.json({
          ok: true,
          joined: true,
          reconnected: joinRes?.reconnected ?? false,
          rosterPlayerId: rosterId,
          displayName: entry?.displayName ?? joinRes?.displayName ?? null,
          phoneE164: entry?.phoneE164 ?? joinRes?.phoneE164 ?? null,
          state: qState,
        })
      }

      if (body.action === "answer") {
        let rosterId = body.rosterPlayerId

        if (!rosterId || !game.getRosterEntry(rosterId)) {
          const joinRes = game.joinOrRebindPhoneCaller({
            phoneRaw: body.phone,
            callId: body.callId,
          })

          if (!joinRes.ok || !joinRes.rosterPlayerId) {
            return c.json(
              {
                ok: false,
                error: joinRes.error ?? "errors:game.locked",
                reason: joinDenialReason(
                  joinRes.error,
                  game.settings.phoneInviteOnly,
                ),
              },
              StatusCodes.FORBIDDEN,
            )
          }

          rosterId = joinRes.rosterPlayerId
        }

        const pstn = game.getCurrentQuestionPstnSupport()

        if (typeof body.epoch === "number" && body.epoch !== pstn.epoch) {
          return c.json({
            ok: true,
            accepted: false,
            reason: "stale_question_epoch",
            rosterPlayerId: rosterId,
            state: game.getQuestionStateForGateway(rosterId),
          })
        }

        if (!pstn.supported) {
          return c.json({
            ok: true,
            accepted: false,
            reason: pstn.reason ?? "unsupported_question_type",
            rosterPlayerId: rosterId,
            state: game.getQuestionStateForGateway(rosterId),
          })
        }

        const answer = body.answerIndexes ?? body.answerIndex
        const invalidMultiple =
          pstn.isMultipleSelection &&
          (body.answerIndex !== undefined ||
            !body.answerIndexes ||
            typeof body.epoch !== "number" ||
            new Set(body.answerIndexes).size !== body.answerIndexes.length ||
            body.answerIndexes.some((index) => index > pstn.maxAnswerIndex))
        const invalidSingle =
          !pstn.isMultipleSelection &&
          (body.answerIndexes !== undefined ||
            typeof body.answerIndex !== "number" ||
            body.answerIndex < 0 ||
            body.answerIndex > pstn.maxAnswerIndex)

        if (answer === undefined || invalidMultiple || invalidSingle) {
          return c.json({
            ok: true,
            accepted: false,
            reason: "invalid_answer_index",
            rosterPlayerId: rosterId,
            state: game.getQuestionStateForGateway(rosterId),
          })
        }

        const outcome = game.submitPhoneAnswerByRosterId(
          rosterId,
          answer,
          body.callId,
        )

        return c.json({
          ok: true,
          ...outcome,
          rosterPlayerId: rosterId,
          state: game.getQuestionStateForGateway(rosterId),
        })
      }

      let rosterId = body.rosterPlayerId

      if (!rosterId && body.phone) {
        const matched = game.findRosterByPhone(body.phone)
        rosterId = matched?.rosterPlayerId
      }

      if (rosterId) {
        game.disconnectPhoneCallerByRosterId(rosterId, false, body.callId)
      }

      return c.json({
        ok: true,
        disconnected: Boolean(rosterId),
        rosterPlayerId: rosterId ?? null,
      })
    },
  )
