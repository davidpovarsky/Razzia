import { describe, expect, it } from "vitest"
import { mintToken } from "@razzia/socket/services/auth"
import { requireBilling } from "@razzia/socket/services/billing"
import Registry from "@razzia/socket/services/registry"
import { SESSION_ROLES, EVENTS } from "@razzia/common/constants"
import { recordPurchase } from "../../../../extensions/src/server/billing/purchases"
import { plan } from "../../../../extensions/src/server/billing/test-fixture"
import {
  client,
  fixture,
  hostStart,
  http,
  room,
  waitFor,
  createOwnedQuiz,
} from "@razzia/socket/test/tql-commercial-runtime"

describe("TQL independent commercial licence acceptance (real HTTP and Socket.IO; simulated PSTN)", () => {
  it.each([20, 50, 100, 250])(
    "TQL-03-NATIVE-%i: shared mixed cap, actual host start, fresh-room repeat and expiry",
    async (seats) => {
      const f = await fixture(seats)
      const first = await room(f.token, f.quiz)
      await Promise.all(
        [0, 1].map(async (n) => {
          const { token: playerToken } = await mintToken(
            crypto.randomUUID(),
            SESSION_ROLES.PLAYER,
          )
          const response = await http("/games/join", playerToken, {
            inviteCode: first.inviteCode,
            username: `TQL web ${n}`,
          })
          expect(response.status).toBe(200)
          const { ticket } = (await response.json()) as { ticket: string }
          const player = await client(playerToken)
          const joined = waitFor(player, EVENTS.GAME.SUCCESS_JOIN)
          player.emit(EVENTS.PLAYER.LOGIN, { ticket })
          await joined
        }),
      )
      for (let n = 2; n < seats; n += 1) {
        expect(
          first.native.joinOrRebindPhoneCaller({
            callId: `synthetic-${f.tenant}-${n}`,
            fallbackName: `TQL phone ${n}`,
          }).ok,
        ).toBe(true)
      }
      expect(
        first.native.joinOrRebindPhoneCaller({
          callId: `synthetic-over-${f.tenant}`,
          fallbackName: "TQL excess",
        }).error,
      ).toContain("participantLimit")
      expect(requireBilling().entitlements.count(first.gameId)).toBe(seats)
      const host = await hostStart(f.token, first.gameId)
      expect(first.native.started).toBe(true)
      host.disconnect()
      Registry.getInstance().removeGame(first.gameId)
      const second = await room(f.token, f.quiz)
      expect(second.gameId).not.toBe(first.gameId)
      expect(
        second.native.joinOrRebindPhoneCaller({
          callId: `synthetic-repeat-${f.tenant}`,
          fallbackName: "TQL repeat",
        }).ok,
      ).toBe(true)
      const secondHost = await hostStart(f.token, second.gameId)
      const snapshot = requireBilling().snapshot(f.tenant)
      expect(snapshot.eventLicences).toContainEqual(
        expect.objectContaining({
          id: f.grantId,
          status: "active",
          sourceQuizId: f.quiz,
          participants: seats,
        }),
      )
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT COUNT(*) AS n FROM billing_purchases WHERE grant_id=?",
          )
          .get(f.grantId)?.n,
      ).toBe(1)
      requireBilling()
        .database.sql.prepare(
          "UPDATE billing_grants SET expires_at=? WHERE id=?",
        )
        .run(Date.now() - 1, f.grantId)
      expect(
        (
          await http("/games", f.token, {
            quizzId: f.quiz,
            requestId: crypto.randomUUID(),
          })
        ).status,
      ).toBe(400)
      expect(
        second.native.joinOrRebindPhoneCaller({
          callId: `synthetic-continuity-${f.tenant}`,
          fallbackName: "TQL continuity",
        }).ok,
      ).toBe(true)
      secondHost.disconnect()
      Registry.getInstance().removeGame(second.gameId)
    },
    30000,
  )
  it("TQL-04-RETRY: a corrected rejected admission can reuse the same still-connected provider call", async () => {
    const f = await fixture(20)
    const r = await room(f.token, f.quiz)
    const rejected = r.native.joinOrRebindPhoneCaller({
      callId: "synthetic-retry",
      fallbackName: "",
    })
    expect(rejected.ok).toBe(false)
    expect(requireBilling().entitlements.count(r.gameId)).toBe(0)
    const retried = r.native.joinOrRebindPhoneCaller({
      callId: "synthetic-retry",
      fallbackName: "TQL corrected",
    })
    expect(retried).toMatchObject({ ok: true })

    if (!retried.rosterPlayerId) {
      throw new Error("Successful native admission must return roster identity")
    }

    expect(requireBilling().entitlements.count(r.gameId)).toBe(1)
    expect(
      r.native.disconnectPhoneCallerByRosterId(
        retried.rosterPlayerId,
        false,
        "synthetic-retry",
      ),
    ).toBe(true)
    expect(
      r.native.joinOrRebindPhoneCaller({
        callId: "synthetic-retry",
        rosterPlayerId: retried.rosterPlayerId,
      }).error,
    ).toContain("invalidRequest")
    expect(
      r.native.joinOrRebindPhoneCaller({
        callId: "synthetic-new-call",
        rosterPlayerId: retried.rosterPlayerId,
      }).ok,
    ).toBe(true)
    expect(requireBilling().entitlements.count(r.gameId)).toBe(1)
    Registry.getInstance().removeGame(r.gameId)
  })
  it("TQL-03-ISOLATION: copied and foreign games cannot inherit a licence; concurrent assignment binds once", async () => {
    const own = await fixture(20)
    const foreign = await fixture(20)
    const copy = await createOwnedQuiz(own.tenant, "TQL copy")
    expect(copy).not.toBe(own.quiz)
    expect((await http("/games", own.token, { quizzId: copy })).status).toBe(
      400,
    )
    expect(
      (await http("/games", foreign.token, { quizzId: own.quiz })).status,
    ).toBe(404)
    const credit = `unassigned-${own.tenant}`
    recordPurchase(requireBilling().database, {
      id: credit,
      tenantId: own.tenant,
      plan: { ...plan, id: "single-20", participants: 20, phoneMinutes: 0 },
      startsAt: Date.now(),
      expiresAt: null,
      transactionId: `fixture-credit:${own.tenant}`,
    })
    const assign = (token: string, quizId: string) =>
      http("/billing/licences/assign", token, { grantId: credit, quizId })
    expect((await assign(foreign.token, foreign.quiz)).status).toBe(404)
    expect((await assign(own.token, foreign.quiz)).status).toBe(404)
    expect((await assign(own.token, own.quiz)).status).toBe(400)
    const other = await createOwnedQuiz(own.tenant, "TQL other")
    const results = await Promise.all([
      assign(own.token, copy),
      assign(own.token, other),
    ])
    expect(
      results.map((result) => result.status).sort((a, b) => a - b),
    ).toEqual([200, 400])
    const bound = requireBilling()
      .snapshot(own.tenant)
      .eventLicences?.find((item) => item.id === credit)
    expect([copy, other]).toContain(bound?.sourceQuizId)

    if (!bound?.sourceQuizId) {
      throw new Error("Exactly one owned saved quiz must be bound")
    }

    expect((await assign(own.token, bound.sourceQuizId)).status).toBe(200)
    const remaining = bound.sourceQuizId === copy ? other : copy
    expect((await assign(own.token, remaining)).status).toBe(400)
    expect(
      (await http("/games", own.token, { quizzId: remaining })).status,
    ).toBe(400)
    const grantedRoom = await room(own.token, bound.sourceQuizId)
    expect(grantedRoom.native.sourceQuizId).toBe(bound.sourceQuizId)
    Registry.getInstance().removeGame(grantedRoom.gameId)
  })
})
