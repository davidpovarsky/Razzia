import { describe, expect, it, vi } from "vitest"
import { createHmac, randomBytes } from "node:crypto"
import { app } from "@razzia/socket/app"
import { getAccountDb } from "@razzia/socket/services/account-db"
import { requireBilling } from "@razzia/socket/services/billing"
import { mintToken } from "@razzia/socket/services/auth"
import { normalizeSupportPhone } from "@razzia/socket/services/support-phone"
import { SESSION_ROLES } from "@razzia/common/constants"
import {
  fixture,
  http,
  room,
  createOwnedQuiz,
} from "@razzia/socket/test/tql-commercial-runtime"
import { recordPurchase } from "../../../../extensions/src/server/billing/purchases"
import { plan } from "../../../../extensions/src/server/billing/test-fixture"

const secret = "synthetic-support-authority-secret-only-for-tests"
const authorityRoute = "/api/internal/support/authority"
const phoneLookupRoute = "/api/internal/support/phone-lookup"

function signedPost(path: string, payload: object) {
  const body = JSON.stringify(payload)
  const ts = String(Date.now()),
    nonce = randomBytes(16).toString("hex")
  const sig = createHmac("sha256", secret)
    .update(
      `tadazz-support-v1\nauthority\nPOST\n${path}\n${ts}\n${nonce}\n${body}`,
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

const signed = (accountId: string, gameId: string) =>
  signedPost(authorityRoute, { accountId, gameId })

const signedPhoneLookup = (payload: {
  phone: string
  channel: "voice" | "whatsapp"
  lineLanguage?: "he" | "en"
}) => signedPost(phoneLookupRoute, payload)

const patchSupportPhone = (token: string, body: unknown) =>
  app.request("/api/accounts/me/support-phone", {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  })

describe("Support phone E.164 normalization", () => {
  it("normalizes international E.164 and 00-prefixed numbers and strips formatting", () => {
    expect(normalizeSupportPhone("+972 50-123-4567")).toBe("+972501234567")
    expect(normalizeSupportPhone("(+44) 7700.900123")).toBe("+447700900123")
    expect(normalizeSupportPhone("00 972 50-123-4567")).toBe("+972501234567")
    expect(normalizeSupportPhone("0044 7700 900123")).toBe("+447700900123")
    expect(normalizeSupportPhone("+1 (212) 555-0199")).toBe("+12125550199")
    expect(normalizeSupportPhone("\u200e+972 50-123-4567\u200f")).toBe(
      "+972501234567",
    )
  })

  it("rejects anonymous, withheld, empty, malformed, and ambiguous numbers", () => {
    for (const bad of [
      "",
      "   ",
      "anonymous",
      "Anonymous",
      "withheld",
      "PRIVATE",
      "restricted",
      "unknown",
      "unavailable",
      "+0123456789",
      "00012345678",
      "+123456",
      "+1234567890123456",
      "+972+501234567",
      null,
      undefined,
      972501234567,
    ]) {
      expect(normalizeSupportPhone(bad, { defaultRegion: "he" })).toBeNull()
      expect(normalizeSupportPhone(bad, { defaultRegion: "en" })).toBeNull()
      expect(normalizeSupportPhone(bad, { defaultRegion: null })).toBeNull()
    }
  })

  it("requires explicit international prefix when defaultRegion is null", () => {
    expect(
      normalizeSupportPhone("050-123-4567", { defaultRegion: null }),
    ).toBeNull()
    expect(
      normalizeSupportPhone("07700 900123", { defaultRegion: null }),
    ).toBeNull()
    expect(
      normalizeSupportPhone("972501234567", { defaultRegion: null }),
    ).toBeNull()
    expect(
      normalizeSupportPhone("447700900123", { defaultRegion: null }),
    ).toBeNull()
    expect(
      normalizeSupportPhone("+972 50 123 4567", { defaultRegion: null }),
    ).toBe("+972501234567")
    expect(
      normalizeSupportPhone("00 44 7700 900123", { defaultRegion: null }),
    ).toBe("+447700900123")
  })

  it("supports region-aware Israeli (he) and UK (en) local formats", () => {
    expect(normalizeSupportPhone("050-123-4567", { defaultRegion: "he" })).toBe(
      "+972501234567",
    )
    expect(normalizeSupportPhone("02-623-4567", { defaultRegion: "he" })).toBe(
      "+97226234567",
    )
    expect(normalizeSupportPhone("972501234567", { defaultRegion: "he" })).toBe(
      "+972501234567",
    )
    expect(
      normalizeSupportPhone("07700 900123", { defaultRegion: "he" }),
    ).toBeNull()

    expect(normalizeSupportPhone("07700 900123", { defaultRegion: "en" })).toBe(
      "+447700900123",
    )
    expect(
      normalizeSupportPhone("020 7946 0123", { defaultRegion: "en" }),
    ).toBe("+442079460123")
    expect(normalizeSupportPhone("447700900123", { defaultRegion: "en" })).toBe(
      "+447700900123",
    )
    expect(
      normalizeSupportPhone("050-123-4567", { defaultRegion: "en" }),
    ).toBeNull()
  })
})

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
        await app.request(authorityRoute, {
          method: "POST",
          body: JSON.stringify({ accountId: own.tenant, gameId: own.quiz }),
        })
      ).status,
    ).toBe(404)
    const req = signed(own.tenant, own.quiz)
    const r = await app.request(authorityRoute, req)
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({
      entitlement: {
        active: true,
        verified: true,
        accountId: own.tenant,
        gameId: own.quiz,
      },
    })
    expect((await app.request(authorityRoute, req)).status).toBe(404)
    const foreign = await app.request(
      authorityRoute,
      signed(other.tenant, own.quiz),
    )
    expect(await foreign.json()).toMatchObject({
      entitlement: { active: false },
    })
    const copy = await createOwnedQuiz(own.tenant, "Support unpaid game")
    expect(
      await (
        await app.request(authorityRoute, signed(own.tenant, copy))
      ).json(),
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
      await (
        await app.request(authorityRoute, signed(own.tenant, own.quiz))
      ).json(),
    ).toMatchObject({ entitlement: { active: false } })
  }, 30000)

  it("manages customer support phone via PATCH /api/accounts/me/support-phone with validation, uniqueness, and clearing", async () => {
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
    vi.stubEnv("TADAZZ_SUPPORT_SITE_KEY", secret)
    const acctA = await fixture(20)
    const acctB = await fixture(20)

    // Player token and unauthenticated requests rejected
    const player = await mintToken(crypto.randomUUID(), SESSION_ROLES.PLAYER)
    expect([401, 403]).toContain(
      (await patchSupportPhone(player.token, { phone: "+972501112233" }))
        .status,
    )
    expect(
      (
        await app.request("/api/accounts/me/support-phone", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phone: "+972501112233" }),
        })
      ).status,
    ).toBe(401)

    // Local number without country prefix rejected (400 invalid-phone)
    const localReject = await patchSupportPhone(acctA.token, {
      phone: "050-111-2233",
    })
    expect(localReject.status).toBe(400)
    expect(await localReject.json()).toEqual({ error: "invalid-phone" })

    const anonReject = await patchSupportPhone(acctA.token, {
      phone: "anonymous",
    })
    expect(anonReject.status).toBe(400)
    expect(await anonReject.json()).toEqual({ error: "invalid-phone" })

    // Set international E.164 phone
    const setRes = await patchSupportPhone(acctA.token, {
      phone: "+972 50-111-2233",
    })
    expect(setRes.status).toBe(200)
    expect(await setRes.json()).toEqual({ supportPhoneE164: "+972501112233" })

    const meA = await http("/accounts/me", acctA.token)
    expect(meA.status).toBe(200)
    expect(await meA.json()).toMatchObject({
      id: acctA.tenant,
      supportPhoneE164: "+972501112233",
    })

    // Duplicate phone bound to another account -> 409 phone-already-in-use
    const dupRes = await patchSupportPhone(acctB.token, {
      phone: "00972501112233",
    })
    expect(dupRes.status).toBe(409)
    expect(await dupRes.json()).toEqual({ error: "phone-already-in-use" })

    // Updating own phone with 00-prefixed UK number succeeds and frees old number
    const updateRes = await patchSupportPhone(acctA.token, {
      phone: "00 44 7700 900111",
    })
    expect(updateRes.status).toBe(200)
    expect(await updateRes.json()).toEqual({
      supportPhoneE164: "+447700900111",
    })

    // Freed number can now be bound by account B
    const claimOld = await patchSupportPhone(acctB.token, {
      phone: "+972501112233",
    })
    expect(claimOld.status).toBe(200)
    expect(await claimOld.json()).toEqual({
      supportPhoneE164: "+972501112233",
    })

    // Clear with empty string -> null
    const clearEmpty = await patchSupportPhone(acctB.token, { phone: "" })
    expect(clearEmpty.status).toBe(200)
    expect(await clearEmpty.json()).toEqual({ supportPhoneE164: null })

    // Clear with null -> null and reflected in /accounts/me
    const clearNull = await patchSupportPhone(acctA.token, { phone: null })
    expect(clearNull.status).toBe(200)
    expect(await clearNull.json()).toEqual({ supportPhoneE164: null })

    const meAAfter = await http("/accounts/me", acctA.token)
    expect(await meAAfter.json()).toMatchObject({
      id: acctA.tenant,
      supportPhoneE164: null,
    })
  }, 30000)

  it("verifies signed POST /api/internal/support/phone-lookup with active licence, live room priority, expiry, anonymous, unrecognized, and tenant isolation", async () => {
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "false")
    vi.stubEnv("TADAZZ_SUPPORT_SITE_KEY", secret)
    const acctA = await fixture(20)
    const acctB = await fixture(20)

    expect(
      (
        await app.request(
          phoneLookupRoute,
          signedPhoneLookup({
            phone: "+972502223344",
            channel: "voice",
            lineLanguage: "he",
          }),
        )
      ).status,
    ).toBe(404)

    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")

    // Unsigned request rejected with 404
    expect(
      (
        await app.request(phoneLookupRoute, {
          method: "POST",
          body: JSON.stringify({
            phone: "+972502223344",
            channel: "voice",
          }),
        })
      ).status,
    ).toBe(404)

    // Bind distinct phones to A (IL) and B (UK)
    expect(
      (await patchSupportPhone(acctA.token, { phone: "+972502223344" })).status,
    ).toBe(200)
    expect(
      (await patchSupportPhone(acctB.token, { phone: "+447700900222" })).status,
    ).toBe(200)

    // Anonymous / withheld caller -> eligible: false, reason: "anonymous"
    for (const hidden of ["anonymous", "withheld", ""]) {
      const res = await app.request(
        phoneLookupRoute,
        signedPhoneLookup({
          phone: hidden,
          channel: "voice",
          lineLanguage: "he",
        }),
      )
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        eligible: false,
        reason: "anonymous",
      })
    }

    // Unrecognized number -> eligible: false, reason: "unrecognized"
    const unrec = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({ phone: "+972509998877", channel: "whatsapp" }),
    )
    expect(unrec.status).toBe(200)
    expect(await unrec.json()).toEqual({
      eligible: false,
      reason: "unrecognized",
    })

    // Active paid licence via Israeli local voice caller ID -> eligible + scoped diagnostics
    const lookupReq = signedPhoneLookup({
      phone: "050-222-3344",
      channel: "voice",
      lineLanguage: "he",
    })
    const okA = await app.request(phoneLookupRoute, lookupReq)
    expect(okA.status).toBe(200)
    const bodyA: unknown = await okA.json()
    expect(bodyA).toMatchObject({
      eligible: true,
      verificationTier: "caller_id_general",
      accountId: acctA.tenant,
      gameId: acctA.quiz,
      entitlement: {
        active: true,
        verified: true,
        accountId: acctA.tenant,
        gameId: acctA.quiz,
      },
      diagnostic: {
        liveRooms: 0,
      },
    })

    // Replayed signed request rejected with 404
    expect((await app.request(phoneLookupRoute, lookupReq)).status).toBe(404)

    // Strict tenant isolation: B's UK local caller ID resolves ONLY to B, never A
    const okB = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({
        phone: "07700 900222",
        channel: "voice",
        lineLanguage: "en",
      }),
    )
    expect(okB.status).toBe(200)
    const bodyB = (await okB.json()) as {
      eligible: boolean
      accountId: string
      gameId: string
      entitlement: { accountId: string; gameId: string }
    }
    expect(bodyB).toMatchObject({
      eligible: true,
      verificationTier: "caller_id_general",
      accountId: acctB.tenant,
      gameId: acctB.quiz,
      entitlement: {
        active: true,
        verified: true,
        accountId: acctB.tenant,
        gameId: acctB.quiz,
      },
    })
    expect(bodyB.accountId).not.toBe(acctA.tenant)
    expect(bodyB.gameId).not.toBe(acctA.quiz)

    // Second paid quiz for A with a later expiry is selected by default,
    // until A's first quiz has a live room (which takes priority!)
    const secondQuizA = await createOwnedQuiz(acctA.tenant, "Second paid quiz")
    const now = Date.now()
    recordPurchase(requireBilling().database, {
      id: `tql-second-${acctA.tenant}`,
      tenantId: acctA.tenant,
      plan: {
        ...plan,
        id: "single-20",
        participants: 20,
        phoneMinutes: 0,
      },
      startsAt: now,
      expiresAt: now + 90 * 86_400_000,
      transactionId: `fixture-second:${acctA.tenant}`,
      sourceQuizId: secondQuizA,
    })
    // Push second grant expiry further out explicitly
    requireBilling()
      .database.sql.prepare("UPDATE billing_grants SET expires_at=? WHERE id=?")
      .run(now + 90 * 86_400_000, `tql-second-${acctA.tenant}`)

    const latestRes = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({ phone: "+972502223344", channel: "whatsapp" }),
    )
    expect(await latestRes.json()).toMatchObject({
      eligible: true,
      accountId: acctA.tenant,
      gameId: secondQuizA,
    })

    // Start a live room on acctA.quiz -> phone-lookup must prioritize the live room!
    await room(acctA.token, acctA.quiz, "live")
    const livePriorityRes = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({ phone: "+972502223344", channel: "whatsapp" }),
    )
    expect(await livePriorityRes.json()).toMatchObject({
      eligible: true,
      accountId: acctA.tenant,
      gameId: acctA.quiz,
      diagnostic: {
        liveRooms: 1,
      },
    })

    // Expire B's licence -> eligible: false, reason: "no_active_paid_licence"
    requireBilling()
      .database.sql.prepare("UPDATE billing_grants SET expires_at=? WHERE id=?")
      .run(Date.now() - 1, acctB.grantId)
    const expiredB = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({ phone: "+447700900222", channel: "whatsapp" }),
    )
    expect(expiredB.status).toBe(200)
    expect(await expiredB.json()).toEqual({
      eligible: false,
      reason: "no_active_paid_licence",
    })

    // Disabling account A makes lookup return unrecognized
    getAccountDb()
      .prepare("UPDATE accounts SET disabled=1 WHERE id=?")
      .run(acctA.tenant)
    const disabledA = await app.request(
      phoneLookupRoute,
      signedPhoneLookup({ phone: "+972502223344", channel: "whatsapp" }),
    )
    expect(disabledA.status).toBe(200)
    expect(await disabledA.json()).toEqual({
      eligible: false,
      reason: "unrecognized",
    })
  }, 30000)
})

describe("Support navigation contract", () => {
  it("lists and resolves admitted targets in the authenticated saved game context", async () => {
    const own = await fixture(20)
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "false")
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS", "editor.timer")
    const route = "/support/navigation/v1"
    expect((await http(route + "/targets", own.token)).status).toBe(404)
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "true")
    const list = await http(
      route + "/targets?locale=he&gameId=" + own.quiz,
      own.token,
    )
    expect(list.status).toBe(200)
    expect(await list.json()).toMatchObject({
      version: 1,
      targets: expect.arrayContaining([
        expect.objectContaining({
          id: "editor.timer",
          title: "תזמון",
          mode: "bridge",
        }),
      ]),
    })
    const resolved = await http(route + "/resolve", own.token, {
      targetId: "editor.timer",
      gameId: own.quiz,
      locale: "he",
    })
    expect(resolved.status).toBe(200)
    expect(await resolved.json()).toMatchObject({
      targetId: "editor.timer",
      href: "/manager/quizz/" + own.quiz + "#tdz=editor.timer",
    })
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS", "")
    expect(
      (
        await http(route + "/resolve", own.token, {
          targetId: "editor.timer",
          gameId: own.quiz,
        })
      ).status,
    ).toBe(404)
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "false")
  }, 30000)
  it("preserves game ownership and manager-only access", async () => {
    const own = await fixture(20),
      other = await fixture(20)
    vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "true")
    const route = "/support/navigation/v1"
    expect(
      (await http(route + "/targets?gameId=" + other.quiz, own.token)).status,
    ).toBe(404)
    expect(
      (
        await http(route + "/resolve", own.token, {
          targetId: "editor.game",
          gameId: other.quiz,
        })
      ).status,
    ).toBe(404)
    const player = await mintToken(crypto.randomUUID(), SESSION_ROLES.PLAYER)
    expect((await http(route + "/targets", player.token)).status).not.toBe(200)
    vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "false")
  }, 30000)
})

describe("Native Studio conversation API", () => {
  it("forwards only the authenticated paid game and resolves approved links", async () => {
    const own = await fixture(20)
    const other = await fixture(20)
    let calls = 0
    const { createServer } = await import("node:http")
    const bridge = createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
      res.setHeader("Content-Type", "application/json")
      if (req.url === "/internal/studio/capabilities") {
        res.end(JSON.stringify({ enabled: true, version: 1 }))
        return
      }
      calls++
      expect(body.accountId).toBe(own.tenant)
      expect(body.gameId).toBe(own.quiz)
      expect(body.allowedTargets).toContain("editor.timer")
      res.end(
        JSON.stringify({
          ok: true,
          text: "Open the timing control.",
          generated: true,
          handoff: false,
          targetIds: ["editor.timer", "studio.activity", "unknown.target"],
          steps: ["Select a question"],
          checklist: [],
          choices: [],
        }),
      )
    })
    await new Promise<void>((resolve) => {
      bridge.listen(0, "127.0.0.1", resolve)
    })
    try {
      vi.stubEnv("TADAZZ_SUPPORT_ENABLED", "true")
      vi.stubEnv("TADAZZ_SUPPORT_STUDIO_ENABLED", "true")
      vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "true")
      vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS", "editor.timer")
      vi.stubEnv("TADAZZ_SUPPORT_SITE_KEY", secret)
      vi.stubEnv(
        "TADAZZ_SUPPORT_SERVICE_URL",
        "http://127.0.0.1:" + (bridge.address() as { port: number }).port,
      )
      const path = "/support/studio/v1"
      const body = {
        gameId: own.quiz,
        locale: "en",
        conversationId: crypto.randomUUID(),
        eventId: crypto.randomUUID(),
        text: "How do I change the timer?",
      }
      expect(
        (await http(path + "/capabilities?gameId=" + own.quiz, own.token))
          .status,
      ).toBe(200)
      expect((await http(path + "/turn", other.token, body)).status).toBe(404)
      expect(calls).toBe(0)
      const response = await http(path + "/turn", own.token, body)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        generated: true,
        targets: [
          {
            targetId: "editor.timer",
            href: "/manager/quizz/" + own.quiz + "#tdz=editor.timer",
          },
        ],
      })
      expect(calls).toBe(1)
      expect(
        (
          await http(path + "/turn", own.token, {
            ...body,
            accountId: other.tenant,
          })
        ).status,
      ).toBe(400)
    } finally {
      vi.stubEnv("TADAZZ_SUPPORT_STUDIO_ENABLED", "false")
      vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_ENABLED", "false")
      vi.stubEnv("TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS", "")
      await new Promise<void>((resolve) => {
        bridge.close(() => resolve())
      })
    }
  }, 30000)
})
