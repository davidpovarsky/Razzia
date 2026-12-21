import { createHash } from "node:crypto"
import type { Socket as ClientSocket } from "socket.io-client"
import { describe, expect, it, vi } from "vitest"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import type { ActivityFilters } from "@razzia/common/types/activity"
import { isEnhancedBundle } from "@razzia/extensions/core"
import { mintToken } from "@razzia/socket/services/auth"
import { closeBilling, requireBilling } from "@razzia/socket/services/billing"
import {
  flushActivity,
  getActivityStore,
  stopActivity,
} from "@razzia/socket/services/activity-runtime"
import Registry from "@razzia/socket/services/registry"
import {
  client,
  fixture,
  hostStart,
  http,
  room,
  waitFor,
} from "@razzia/socket/test/tql-commercial-runtime"

const scenario = "TQL-03-COPY-ISOLATION"
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")

async function readObject(response: Response) {
  const value: unknown = await response.json()

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected an actual JSON response object")
  }

  return value as Record<string, unknown>
}

async function exportBundle(token: string, quizId: string) {
  const response = await http(`/extensions/export/${quizId}`, token)
  expect(response.status).toBe(200)
  const value: unknown = await response.json()

  if (!isEnhancedBundle(value)) {
    throw new Error("Actual export did not return a valid enhanced bundle")
  }

  expect(value.extras.quizId).toBe(quizId)

  return value
}

describe("Saved-quiz copy licence boundary through actual HTTP and Socket.IO", () => {
  it("TQL-03-COPY-ISOLATION: an exported/imported saved copy cannot inherit the original licence", async () => {
    // Account verification and purchase are seeded by the existing fixture.
    // All copy, join and start operations below use the actual application.
    vi.stubEnv("TADAZZ_EVENT_LICENCE_DAYS", undefined)
    vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
    vi.stubEnv("TADAZZ_ACTIVITY_ENVIRONMENT", "test")
    vi.stubEnv(
      "TADAZZ_ACTIVITY_HMAC_KEY",
      "synthetic-copy-activity-hmac-key-with-32-characters",
    )
    const beganAt = Date.now()
    const ownedClients: ClientSocket[] = []
    let tenantId: string | undefined = undefined
    let loopbackOrigin: string | undefined = undefined
    const actualFetch = globalThis.fetch
    const requestGuard = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        )

        if (
          url.protocol !== "http:" ||
          url.hostname !== "127.0.0.1" ||
          !url.port ||
          (loopbackOrigin !== undefined && url.origin !== loopbackOrigin)
        ) {
          throw new Error("This native fixture permits only its loopback HTTP")
        }

        loopbackOrigin ??= url.origin

        return actualFetch(input, init)
      })

    try {
      const f = await fixture(20)
      tenantId = f.tenant
      vi.stubEnv("TADAZZ_ACTIVITY_TEST_ACCOUNTS", f.tenant)
      const database = requireBilling().database.sql
      const financialFacts = () => ({
        grants: database
          .prepare("SELECT * FROM billing_grants WHERE tenant_id=? ORDER BY id")
          .all(f.tenant),
        purchases: database
          .prepare(
            "SELECT * FROM billing_purchases WHERE grant_id=? ORDER BY transaction_id",
          )
          .all(f.grantId),
      })
      const factsBefore = financialFacts()
      expect(factsBefore.grants).toHaveLength(1)
      expect(factsBefore.purchases).toHaveLength(1)
      const grant = factsBefore.grants.at(0)

      if (
        !grant ||
        typeof grant.starts_at !== "number" ||
        typeof grant.expires_at !== "number"
      ) {
        throw new Error("Seeded native grant has no stored validity interval")
      }

      expect(grant.plan_id).toBe("single-20")
      expect(grant.source_quiz_id).toBe(f.quiz)
      expect(grant.expires_at - grant.starts_at).toBe(30 * 86_400_000)

      const startOriginal = async () => {
        const created = await room(f.token, f.quiz)
        const { token } = await mintToken(
          crypto.randomUUID(),
          SESSION_ROLES.PLAYER,
        )
        const admitted = await http("/games/join", token, {
          inviteCode: created.inviteCode,
          username: "QA copy player",
        })
        expect(admitted.status).toBe(200)
        const join = await readObject(admitted)
        expect(join.ticket).toBeTypeOf("string")
        const player = await client(token)
        ownedClients.push(player)
        const joined = waitFor(player, EVENTS.GAME.SUCCESS_JOIN)
        player.emit(EVENTS.PLAYER.LOGIN, { ticket: join.ticket })
        await joined
        expect(requireBilling().entitlements.count(created.gameId)).toBe(1)
        const host = await hostStart(f.token, created.gameId)
        ownedClients.push(host)
        expect(created.native.started).toBe(true)
        expect(created.native.sourceQuizId).toBe(f.quiz)
        expect(
          database
            .prepare(
              "SELECT grant_id FROM billing_games WHERE game_id=? AND started_at IS NOT NULL",
            )
            .get(created.gameId)?.grant_id,
        ).toBe(f.grantId)

        return { ...created, host, player }
      }

      const sourceResponse = await http(`/quizz/${f.quiz}`, f.token)
      expect(sourceResponse.status).toBe(200)
      const sourceBase = await readObject(sourceResponse)
      expect(sourceBase.id).toBe(f.quiz)

      const first = await startOriginal()
      first.host.disconnect()
      first.player.disconnect()
      expect(Registry.getInstance().removeGame(first.gameId)).toBe(true)

      // This is the same export/import pair used by My Games' Duplicate.
      const exported = await exportBundle(f.token, f.quiz)
      const unchangedImportInput = JSON.stringify(exported)
      const importedResponse = await http(
        "/extensions/import",
        f.token,
        exported,
      )
      expect(importedResponse.status).toBe(201)
      const imported = await readObject(importedResponse)

      if (typeof imported.quizId !== "string") {
        throw new Error("Actual import did not return a saved-quiz identity")
      }

      const copyId = imported.quizId
      expect(copyId).not.toBe(f.quiz)
      expect(imported.revision).toBe(1)
      expect(JSON.stringify(exported)).toBe(unchangedImportInput)
      const copyResponse = await http(`/quizz/${copyId}`, f.token)
      expect(copyResponse.status).toBe(200)
      const copiedBase = await readObject(copyResponse)
      expect(copiedBase.id).toBe(copyId)
      expect({ ...copiedBase, id: f.quiz }).toEqual(sourceBase)
      const sourceAfter = await http(`/quizz/${f.quiz}`, f.token)
      expect(sourceAfter.status).toBe(200)
      expect(await readObject(sourceAfter)).toEqual(sourceBase)

      const copied = await exportBundle(f.token, copyId)
      const sourceIds = exported.extras.questionIds
      const copiedIds = copied.extras.questionIds
      expect(sourceIds).toHaveLength(1)
      expect(copiedIds).toHaveLength(sourceIds.length)
      expect(new Set(copiedIds).size).toBe(sourceIds.length)
      expect(copiedIds.some((id) => sourceIds.includes(id))).toBe(false)

      if (
        exported.extras.schemaVersion !== 2 ||
        copied.extras.schemaVersion !== 2
      ) {
        throw new Error("The current native fixture must export V2 extras")
      }

      const sourceTimelineIds = exported.extras.timeline.map((item) => item.id)
      const copiedTimelineIds = copied.extras.timeline.map((item) => item.id)
      expect(copied.extras.timeline.map((item) => item.kind)).toEqual(
        exported.extras.timeline.map((item) => item.kind),
      )
      expect(new Set(copiedTimelineIds).size).toBe(sourceTimelineIds.length)
      expect(
        copiedTimelineIds.some((id) => sourceTimelineIds.includes(id)),
      ).toBe(false)

      for (const item of copied.extras.timeline) {
        if (item.kind === "question") {
          expect(copiedIds).toContain(item.questionId)
        }
      }

      expect(financialFacts()).toEqual(factsBefore)
      expect(
        requireBilling()
          .snapshot(f.tenant)
          .eventLicences?.some((licence) => licence.sourceQuizId === copyId),
      ).toBe(false)
      const roomsBefore = Registry.getInstance()
        .getAllGames()
        .filter((game) => game.contentOwnerId === f.tenant)
        .map((game) => game.gameId)
        .sort()
      const allocations = () =>
        database
          .prepare(
            "SELECT * FROM billing_games WHERE tenant_id=? ORDER BY game_id",
          )
          .all(f.tenant)
      const allocationsBefore = allocations()
      const denied = await http("/games", f.token, {
        quizzId: copyId,
        requestId: crypto.randomUUID(),
      })
      const deniedBody = await readObject(denied)
      console.info(
        "TQL_COPY_BOUNDARY",
        JSON.stringify({
          scenario,
          syntheticOnly: true,
          loopbackOrigin,
          sourceQuizId: f.quiz,
          copiedQuizId: copyId,
          status: denied.status,
          error: deniedBody.error ?? null,
          nativeRoomReturned: typeof deniedBody.gameId === "string",
        }),
      )
      expect(denied.status).toBe(400)
      expect(deniedBody).toEqual({
        error: "extensions:billing.errors.noGames",
      })
      expect(allocations()).toEqual(allocationsBefore)
      expect(
        Registry.getInstance()
          .getAllGames()
          .filter((game) => game.contentOwnerId === f.tenant)
          .map((game) => game.gameId)
          .sort(),
      ).toEqual(roomsBefore)

      const second = await startOriginal()
      expect(second.gameId).not.toBe(first.gameId)
      expect(financialFacts()).toEqual(factsBefore)

      flushActivity(500)
      const activity = getActivityStore()

      if (!activity) {
        throw new Error("Actual Activity store was not enabled")
      }

      const filters: ActivityFilters = {
        from: new Date(beganAt - 1000).toISOString(),
        to: new Date(Date.now() + 1000).toISOString(),
        timezone: "UTC",
        actorClass: "all",
        mode: "all",
        source: "all",
        environment: "test",
        tenantId: f.tenant,
        limit: 200,
      }
      const events = activity.events(filters).items
      const imports = events.filter((event) => event.name === "editor.imported")
      expect(imports).toHaveLength(1)
      expect(imports[0]).toMatchObject({
        quizId: copyId,
        outcome: "success",
        actorClass: "automated_test",
      })
      const launches = events.filter((event) => event.name === "game.launched")
      expect(launches).toHaveLength(2)
      expect(launches.map((event) => event.quizId)).toEqual([f.quiz, f.quiz])
      expect(
        launches
          .map((event) => event.roomId)
          .sort((left, right) => {
            const a = String(left)
            const b = String(right)

            if (a < b) {
              return -1
            }

            if (a > b) {
              return 1
            }

            return 0
          }),
      ).toEqual([first.gameId, second.gameId].sort())
      console.info(
        "TQL_COPY_RECEIPT",
        JSON.stringify({
          scenario,
          syntheticOnly: true,
          loopbackOrigin,
          sourceQuizId: f.quiz,
          copiedQuizId: copyId,
          sourceQuestionIds: sourceIds,
          copiedQuestionIds: copiedIds,
          sourceTimelineIds,
          copiedTimelineIds,
          firstRoomId: first.gameId,
          secondRoomId: second.gameId,
          sourceContentSha256: digest(sourceBase),
          copiedContentWithSourceIdentitySha256: digest({
            ...copiedBase,
            id: f.quiz,
          }),
          financialSha256Before: digest(factsBefore),
          financialSha256After: digest(financialFacts()),
          durationMs: grant.expires_at - grant.starts_at,
          actualImportEvents: imports.length,
          actualLaunchEvents: launches.length,
          copiedLaunchStatus: denied.status,
          copiedLaunchError: deniedBody.error,
        }),
      )
    } finally {
      for (const socket of ownedClients) {
        socket.disconnect()
      }

      if (tenantId !== undefined) {
        for (const game of Registry.getInstance().getAllGames()) {
          if (game.contentOwnerId === tenantId) {
            Registry.getInstance().removeGame(game.gameId)
          }
        }
      }

      closeBilling()
      vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "false")
      stopActivity()
      requestGuard.mockRestore()
    }
  }, 30000)
})
