import { describe, expect, it, vi } from "vitest"
import { createHmac, randomBytes } from "node:crypto"
import { app } from "@razzia/socket/app"
import { requireBilling } from "@razzia/socket/services/billing"
import { mintToken } from "@razzia/socket/services/auth"
import { SESSION_ROLES } from "@razzia/common/constants"
import {
  fixture,
  http,
  createOwnedQuiz,
} from "@razzia/socket/test/tql-commercial-runtime"

const secret = "synthetic-support-authority-secret-only-for-tests"
const route = "/api/internal/support/authority"
function signed(accountId: string, gameId: string) {
  const body = JSON.stringify({ accountId, gameId })
  const ts = String(Date.now()),
    nonce = randomBytes(16).toString("hex")
  const sig = createHmac("sha256", secret)
    .update(
      `tadazz-support-v1\nauthority\nPOST\n${route}\n${ts}\n${nonce}\n${body}`,
    )
    .digest("hex")

  return {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-tas-time": ts,
      "x-tas-nonce": nonce,
      "x-tas-signature": sig,
    },
  }
}
describe("Support native HTTP authorization and existing commercial billing", () => {
  it("blocks disabled feature, unsigned and replayed authority, wrong tenant, unpaid copy, expired licence", async () => {
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "false")
    vi.stubEnv("TADAZZ_SUPPORT_SITE_KEY", secret)
    const own = await fixture(20),
      other = await fixture(20)
    expect((await http("/support/options", own.token)).status).toBe(404)
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
    expect(
      (
        await app.request(route, {
          method: "POST",
          body: JSON.stringify({ accountId: own.tenant, gameId: own.quiz }),
        })
      ).status,
    ).toBe(404)
    const req = signed(own.tenant, own.quiz)
    const r = await app.request(route, req)
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({
      entitlement: {
        active: true,
        verified: true,
        accountId: own.tenant,
        gameId: own.quiz,
      },
    })
    expect((await app.request(route, req)).status).toBe(404)
    const foreign = await app.request(route, signed(other.tenant, own.quiz))
    expect(await foreign.json()).toMatchObject({
      entitlement: { active: false },
    })
    const copy = await createOwnedQuiz(own.tenant, "Support unpaid game")
    expect(
      await (await app.request(route, signed(own.tenant, copy))).json(),
    ).toMatchObject({ entitlement: { active: false } })
    const options = await http("/support/options", own.token)
    expect(options.status).toBe(200)
    const info = (await options.json()) as { games: unknown[] }
    expect(info.games).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: own.quiz, paid: true }),
        expect.objectContaining({ id: copy, paid: false }),
      ]),
    )
    expect(info.games).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: other.quiz })]),
    )
    expect(
      (
        await http("/support/code", other.token, {
          gameId: own.quiz,
          channel: "voice",
        })
      ).status,
    ).toBe(403)
    expect(
      (await http("/support/operator/overview", own.token, {})).status,
    ).toBe(404)
    const player = await mintToken(crypto.randomUUID(), SESSION_ROLES.PLAYER)
    expect((await http("/support/options", player.token)).status).not.toBe(200)
    requireBilling()
      .database.sql.prepare("UPDATE billing_grants SET expires_at=? WHERE id=?")
      .run(Date.now() - 1, own.grantId)
    expect(
      await (await app.request(route, signed(own.tenant, own.quiz))).json(),
    ).toMatchObject({ entitlement: { active: false } })
  }, 30000)
})
