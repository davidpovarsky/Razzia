import { describe, expect, it } from "vitest"
import { mintToken } from "@razzia/socket/services/auth"
import { requireBilling } from "@razzia/socket/services/billing"
import Registry from "@razzia/socket/services/registry"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import { recordPurchase } from "../../../../extensions/src/server/billing/purchases"
import { plan } from "../../../../extensions/src/server/billing/test-fixture"
import {
  client,
  fixture,
  hostStart,
  http,
  room,
  waitFor,
} from "@razzia/socket/test/tql-commercial-runtime"

describe("Live event licence upgrade — synthetic confirmed purchase", () => {
  const tiers = [
    [20, 50],
    [20, 100],
    [20, 250],
    [50, 100],
    [50, 250],
    [100, 250],
  ] as const

  it.each(
    tiers.flatMap(([from, to]) =>
      (["room", "licence"] as const).map((scope) => ({ from, to, scope })),
    ),
  )(
    "increases $from to $to seats ($scope upgrade) without restarting or resetting players",
    async ({ from, to, scope }) => {
      const f = await fixture(from)
      const r = await room(f.token, f.quiz)
      const billing = requireBilling()
      const originalLicence = billing
        .snapshot(f.tenant)
        .eventLicences?.find((licence) => licence.id === f.grantId)
      expect(originalLicence?.participants).toBe(from)
      for (let n = 0; n < from; n += 1) {
        expect(
          r.native.joinOrRebindPhoneCaller({
            callId: `before-${f.tenant}-${n}`,
            phoneRaw: `+1650555${String(n).padStart(4, "0")}`,
            fallbackName: `Caller ${n}`,
          }).ok,
        ).toBe(true)
      }
      const host = await hostStart(f.token, r.gameId)

      try {
        expect(r.native.started).toBe(true)
        const denied = r.native.joinOrRebindPhoneCaller({
          callId: `extra-before-${f.tenant}`,
          phoneRaw: "+16505550999",
          fallbackName: "Extra caller",
        })
        expect(denied.error).toContain("participantLimit")
        const previousPlayers = r.native.players.map(
          ({ clientId, points, connected }) => ({
            clientId,
            points,
            connected,
          }),
        )
        const previousQuestion = r.native.roundManager.currentQuestionIndex
        const previousPin = r.native.inviteCode
        const previousStarted = billing.database.sql
          .prepare("SELECT started_at FROM billing_games WHERE game_id=?")
          .get(r.gameId)?.started_at
        // The test is deliberately not a real checkout. It records a synthetic
        // completed purchase through the native billing grant/ledger boundary.
        recordPurchase(billing.database, {
          id: `tql-upgrade-${f.tenant}`,
          tenantId: f.tenant,
          plan: {
            ...plan,
            id: `upgrade-${from}-${to}`,
            kind: "upgrade",
            participants: to,
          },
          startsAt: Date.now(),
          expiresAt: null,
          transactionId: `synthetic-upgrade:${f.tenant}`,
          ...(scope === "room"
            ? { targetGame: r.gameId }
            : { targetGrant: f.grantId }),
        })
        expect(
          r.native.joinOrRebindPhoneCaller({
            callId: `extra-after-${f.tenant}`,
            phoneRaw: "+16505550999",
            fallbackName: "Extra caller",
          }).ok,
        ).toBe(true)
        const { token } = await mintToken(
          crypto.randomUUID(),
          SESSION_ROLES.PLAYER,
        )
        const response = await http("/games/join", token, {
          inviteCode: r.inviteCode,
          username: "Late web participant",
        })
        expect(response.status).toBe(200)
        const { ticket } = (await response.json()) as { ticket: string }
        const player = await client(token)
        const joined = waitFor(player, EVENTS.GAME.SUCCESS_JOIN)
        player.emit(EVENTS.PLAYER.LOGIN, { ticket })
        await joined

        expect(Registry.getInstance().getGameById(r.gameId)).toBe(r.native)
        expect(r.native.inviteCode).toBe(previousPin)
        expect(r.native.started).toBe(true)
        expect(r.native.roundManager.currentQuestionIndex).toBe(
          previousQuestion,
        )
        expect(
          billing.database.sql
            .prepare("SELECT started_at FROM billing_games WHERE game_id=?")
            .get(r.gameId)?.started_at,
        ).toBe(previousStarted)
        expect(
          r.native.players.map(({ clientId, points, connected }) => ({
            clientId,
            points,
            connected,
          })),
        ).toEqual(expect.arrayContaining(previousPlayers))
        expect(billing.snapshot(f.tenant).eventLicences).toContainEqual(
          expect.objectContaining({
            id: f.grantId,
            participants: to,
            uniqueParticipantsUsed: from + 2,
            expiresAt: originalLicence?.expiresAt,
          }),
        )
        expect(billing.entitlements.usage(f.tenant)).toContainEqual(
          expect.objectContaining({
            gameId: r.gameId,
            started: true,
            participants: from + 2,
            participantLimit: to,
            licenceId: f.grantId,
            roomMode: "live",
          }),
        )
        player.disconnect()
      } finally {
        host.disconnect()
        Registry.getInstance().removeGame(r.gameId)
      }
    },
    30000,
  )
})
