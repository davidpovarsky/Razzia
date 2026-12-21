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
            phoneRaw: `+1650555${String(n).padStart(4, "0")}`,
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
          phoneRaw: "+16505550002",
        }).ok,
      ).toBe(true)
      expect(
        second.native.joinOrRebindPhoneCaller({
          callId: "new-distinct",
          phoneRaw: "+16505550999",
          fallbackName: "New distinct",
        }).error,
      ).toContain("participantLimit")
      const secondHost = await hostStart(f.token, second.gameId)
      const snapshot = requireBilling().snapshot(f.tenant)
      expect(snapshot.eventLicences).toContainEqual(
        expect.objectContaining({
          id: f.grantId,
          status: "active",
          sourceQuizId: f.quiz,
          participants: seats,
          uniqueParticipantsUsed: seats,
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
          phoneRaw: "+16505550002",
        }).ok,
      ).toBe(true)
      secondHost.disconnect()
      Registry.getInstance().removeGame(second.gameId)
    },
    30000,
  )
  it("practice participants are limited across rooms and counted anew in live mode", async () => {
    const f = await fixture(50)
    const practice = await room(f.token, f.quiz, "practice")
    const second = await room(f.token, f.quiz, "practice")
    for (let n = 0; n < 5; n += 1) {
      expect(
        practice.native.joinOrRebindPhoneCaller({
          callId: `practice-${n}`,
          phoneRaw: `+1650555010${n}`,
          fallbackName: `Tester ${n}`,
        }).ok,
      ).toBe(true)
    }
    expect(
      second.native.joinOrRebindPhoneCaller({
        callId: "practice-return",
        phoneRaw: "+16505550100",
        fallbackName: "Return",
      }).ok,
    ).toBe(true)
    expect(
      second.native.joinOrRebindPhoneCaller({
        callId: "practice-sixth",
        phoneRaw: "+16505550105",
        fallbackName: "Sixth",
      }).error,
    ).toContain("practiceParticipantLimit")
    expect(requireBilling().snapshot(f.tenant).eventLicences).toContainEqual(
      expect.objectContaining({
        id: f.grantId,
        uniqueParticipantsUsed: 0,
        practiceParticipantsUsed: 5,
      }),
    )
    const live = await room(f.token, f.quiz)
    expect(
      live.native.joinOrRebindPhoneCaller({
        callId: "live-from-practice",
        phoneRaw: "+16505550100",
        fallbackName: "Tester",
      }).ok,
    ).toBe(true)
    expect(requireBilling().snapshot(f.tenant).eventLicences).toContainEqual(
      expect.objectContaining({
        id: f.grantId,
        uniqueParticipantsUsed: 1,
        practiceParticipantsUsed: 5,
      }),
    )
    for (const r of [practice, second, live]) {
      Registry.getInstance().removeGame(r.gameId)
    }
  })
  it("parallel web joins in two rooms share the last live seat, and returning browser identities remain free", async () => {
    const f = await fixture(20)
    const a = await room(f.token, f.quiz)
    const b = await room(f.token, f.quiz)
    for (let n = 0; n < 19; n += 1) {
      expect(
        a.native.joinOrRebindPhoneCaller({
          callId: `fill-${n}`,
          phoneRaw: `+1650555${String(n).padStart(4, "0")}`,
          fallbackName: `Caller ${n}`,
        }).ok,
      ).toBe(true)
    }
    const tokens = await Promise.all(
      [0, 1].map(
        async () =>
          (await mintToken(crypto.randomUUID(), SESSION_ROLES.PLAYER)).token,
      ),
    )
    async function joinWeb(token: string, r: typeof a, username: string) {
      const response = await http("/games/join", token, {
        inviteCode: r.inviteCode,
        username,
      })
      expect(response.status).toBe(200)
      const { ticket } = (await response.json()) as { ticket: string }
      const socket = await client(token)
      const result = new Promise<{ ok: boolean; error?: unknown }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Missing join response")),
            5000,
          )
          socket.once(EVENTS.GAME.SUCCESS_JOIN, () => {
            clearTimeout(timer)
            resolve({ ok: true })
          })
          socket.once(EVENTS.GAME.RESET, (error: unknown) => {
            clearTimeout(timer)
            resolve({ ok: false, error })
          })
        },
      )
      socket.emit(EVENTS.PLAYER.LOGIN, { ticket })
      const outcome = await result
      socket.disconnect()

      return outcome
    }
    const results = await Promise.all([
      joinWeb(tokens[0], a, "Web A"),
      joinWeb(tokens[1], b, "Web B"),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)?.error).toContain("participantLimit")
    const won = results[0].ok ? 0 : 1
    expect(
      (await joinWeb(tokens[won], won === 0 ? b : a, "Returning Web")).ok,
    ).toBe(true)
    expect(requireBilling().snapshot(f.tenant).eventLicences).toContainEqual(
      expect.objectContaining({ id: f.grantId, uniqueParticipantsUsed: 20 }),
    )
    for (const r of [a, b]) {
      Registry.getInstance().removeGame(r.gameId)
    }
  })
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
