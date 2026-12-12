import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"
import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { streamSSE } from "hono/streaming"
import {
  isEventLicence,
  listSupportNavigation,
  nativeResult,
  nativeState,
  readNativeEvents,
  resolveSupportNavigation,
  type SupportNavigationContext,
} from "@razzia/extensions/core"
import { z } from "zod"
import { readClaims, requireManager } from "./middleware"
import type { ApiEnv } from "./factory"
import { accountsEnabled, withAccount } from "../services/account-scope"
import { activeAccount, limitAction } from "../services/account-auth"
import { findAccountIdBySupportPhone } from "../services/account-directory"
import { normalizeSupportPhone } from "../services/support-phone"
import { getQuizzMeta } from "../services/config"
import { getBilling } from "../services/billing"
import {
  getActivityStore,
  activityEnvironment,
} from "../services/activity-runtime"
import Registry from "../services/registry"

const enabled = () =>
  process.env.TADAZZ_SUPPORT_ENABLED === "true" && accountsEnabled()
const identifier = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/u)
const coords = z.strictObject({ accountId: identifier, gameId: identifier })
const channelSchema = z.enum(["web", "whatsapp", "voice"])
const phoneLookupSchema = z.strictObject({
  phone: z.string().max(64),
  channel: z.enum(["voice", "whatsapp"]),
  lineLanguage: z.enum(["he", "en"]).nullable().optional(),
})
const nonceCache = new Map<string, number>()
const safeDiagToken = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/u.test(value)
    ? value
    : null
const keyFor = (role: "site" | "authority" | "operator") =>
  role === "operator"
    ? process.env.TADAZZ_SUPPORT_OPERATOR_KEY
    : process.env.TADAZZ_SUPPORT_SITE_KEY

function signature(
  key: string,
  fields: { role: string; path: string; ts: string; nonce: string },
  body: Uint8Array,
) {
  const { role, path, ts, nonce } = fields

  return createHmac("sha256", key)
    .update(`tadazz-support-v1\n${role}\nPOST\n${path}\n${ts}\n${nonce}\n`)
    .update(body)
    .digest("hex")
}
function verifyAuthority(raw: Uint8Array, headers: Headers, path: string) {
  const key = keyFor("authority"),
    ts = headers.get("x-tas-time") ?? "",
    nonce = headers.get("x-tas-nonce") ?? "",
    sig = headers.get("x-tas-signature") ?? ""
  const now = Date.now()

  if (
    !key ||
    key.length < 32 ||
    !/^\d{13}$/u.test(ts) ||
    Math.abs(now - Number(ts)) > 30_000 ||
    !/^[a-f0-9]{32}$/u.test(nonce) ||
    !/^[a-f0-9]{64}$/iu.test(sig)
  ) {
    return false
  }

  const expected = signature(key, { role: "authority", path, ts, nonce }, raw)

  if (!timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"))) {
    return false
  }

  for (const [n, expires] of nonceCache) {
    if (expires <= now) {
      nonceCache.delete(n)
    }
  }

  if (nonceCache.has(nonce) || nonceCache.size >= 10_000) {
    return false
  }

  nonceCache.set(nonce, now + 60_000)

  return true
}
async function supportResponse(
  role: "site" | "operator",
  path: string,
  {
    body,
    signal = AbortSignal.timeout(6000),
  }: {
    body: object
    signal?: AbortSignal
  },
): Promise<Response> {
  const key = keyFor(role)

  if (!key || key.length < 32) {
    throw Error("Support bridge unavailable")
  }

  const base = new URL(process.env.TADAZZ_SUPPORT_SERVICE_URL ?? "")

  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/" ||
    !(
      base.protocol === "https:" ||
      (base.protocol === "http:" && base.hostname === "127.0.0.1")
    )
  ) {
    throw Error("Invalid support bridge")
  }

  const url = new URL(path, base),
    raw = Buffer.from(JSON.stringify(body))
  const ts = String(Date.now()),
    nonce = randomBytes(16).toString("hex")
  const res = await fetch(url, {
    method: "POST",
    body: raw,
    headers: {
      "content-type": "application/json",
      "x-tas-time": ts,
      "x-tas-nonce": nonce,
      "x-tas-signature": signature(
        key,
        { role, path: url.pathname, ts, nonce },
        raw,
      ),
    },
    redirect: "error",
    signal,
  })

  if (!res.ok) {
    throw Error("Support unavailable")
  }

  return res
}
async function callSupport(
  role: "site" | "operator",
  path: string,
  body: object,
): Promise<unknown> {
  const res = await supportResponse(role, path, { body })
  const bytes = await res.arrayBuffer()

  if (bytes.byteLength > 262144) {
    throw Error("Support response too large")
  }

  return JSON.parse(Buffer.from(bytes).toString("utf8")) as unknown
}

// This is the authoritative existing native account and billing boundary.
// No creation/reservation, no mutations of billing, no raw user data in response.
export async function supportAuthority(accountId: string, gameId: string) {
  const checkedAt = Date.now()
  const denied = (reason: string) => ({
    entitlement: {
      verified: false,
      active: false,
      reason,
      accountId,
      gameId,
      checkedAt,
      expiresAt: 0,
    },
    diagnostic: { available: false, liveRooms: 0, failures: {} },
  })

  if (!enabled() || !activeAccount(accountId)) {
    return denied("not_authorized")
  }

  return withAccount(accountId, () => {
    const billing = getBilling()

    if (!billing || !getQuizzMeta().some((q) => q.id === gameId)) {
      return denied("not_authorized")
    }

    const { grants } = billing.snapshot(accountId)
    const grant = grants
      .filter(
        (g) =>
          g.tenantId === accountId &&
          g.sourceQuizId === gameId &&
          isEventLicence(g.planId) &&
          !g.revoked &&
          g.targetGame === null &&
          g.startsAt <= checkedAt &&
          g.expiresAt !== null &&
          g.expiresAt > checkedAt &&
          Boolean(
            billing.database.sql
              .prepare(
                "SELECT 1 FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE p.grant_id=? AND g.tenant_id=? AND p.revoked=0",
              )
              .get(g.id, accountId),
          ),
      )
      .sort((a, b) => (b.expiresAt ?? 0) - (a.expiresAt ?? 0))
      .at(0)

    if (!grant || grant.expiresAt === null) {
      return denied("no_active_paid_licence")
    }

    const rooms = Registry.getInstance()
      .getAllGames()
      .filter(
        (g) =>
          g.contentOwnerId === accountId &&
          g.sourceQuizId === gameId &&
          g.activitySnapshot.endedAt === null,
      )
    const failures = {
      phone: 0,
      join: 0,
      billing: 0,
      save: 0,
      audio: 0,
      launch: 0,
    }
    const telephony = {
      dtmfFailures: 0,
      callRouteFailures: 0,
    }
    const recentErrors: Array<{
      event: string
      code: string
      correlationId: string | null
      occurredAt: string
    }> = []
    const correlationIdSet = new Set<string>()
    let lastSavedAt: string | null = null
    let lastPreviewedAt: string | null = null
    let available = false

    try {
      const store = getActivityStore()

      if (store) {
        const { items } = store.events(
          {
            from: new Date(checkedAt - 15 * 60_000).toISOString(),
            to: new Date(checkedAt + 1).toISOString(),
            timezone: "UTC",
            actorClass: "all",
            mode: "all",
            source: "all",
            environment: activityEnvironment(),
            tenantId: accountId,
            quizId: gameId,
            limit: 100,
          },
          { tenants: [accountId] },
        )
        for (const event of items) {
          if (event.tenantId !== accountId || event.quizId !== gameId) {
            continue
          }

          if (
            event.name === "editor.saved" &&
            event.outcome === "success" &&
            (!lastSavedAt || event.occurredAt > lastSavedAt)
          ) {
            lastSavedAt = event.occurredAt
          }

          if (
            event.name === "editor.previewed" &&
            (!lastPreviewedAt || event.occurredAt > lastPreviewedAt)
          ) {
            lastPreviewedAt = event.occurredAt
          }

          if (
            event.outcome !== "failure" ||
            !["server_confirmed", "provider_verified"].includes(event.evidence)
          ) {
            continue
          }

          const reasonCode = safeDiagToken(event.metadata.reasonCode)

          if (event.name === "phone.failed") {
            failures.phone += 1

            if (reasonCode && /dtmf|pin|digit|keypad|code/iu.test(reasonCode)) {
              telephony.dtmfFailures += 1
            } else {
              telephony.callRouteFailures += 1
            }
          } else if (event.name === "phone.room.verified") {
            failures.join += 1
            telephony.dtmfFailures += 1
          } else if (
            event.name === "player.joined" ||
            event.name === "client.code.failed"
          ) {
            failures.join += 1
          } else if (event.name === "checkout.failed") {
            failures.billing += 1
          } else if (
            event.name === "editor.error" ||
            event.name === "editor.saved"
          ) {
            failures.save += 1
          } else if (event.name === "phone.playback") {
            failures.audio += 1
          } else if (
            event.name === "game.launched" ||
            event.name === "room.created" ||
            event.name === "room.started"
          ) {
            failures.launch += 1
          } else if (event.name === "error.server") {
            const { component } = event.metadata

            if (component === "billing") {
              failures.billing += 1
            } else if (component === "telephony") {
              failures.phone += 1
              telephony.callRouteFailures += 1
            } else if (component === "editor") {
              failures.save += 1
            } else if (component === "game" || component === "room") {
              failures.launch += 1
            } else if (
              component === "join" ||
              component === "socket" ||
              component === "player"
            ) {
              failures.join += 1
            }
          }

          const code =
            reasonCode ??
            safeDiagToken(event.metadata.errorCode) ??
            safeDiagToken(event.metadata.component) ??
            event.name
          const corr = safeDiagToken(event.correlationId)

          if (recentErrors.length < 10) {
            recentErrors.push({
              event: event.name,
              code,
              correlationId: corr,
              occurredAt: event.occurredAt,
            })
          }

          if (
            corr &&
            !correlationIdSet.has(corr) &&
            correlationIdSet.size < 10
          ) {
            correlationIdSet.add(corr)
          }
        }
        available = true
      }
    } catch {
      // Never claim absence of problems when telemetry is unavailable.
    }

    return {
      entitlement: {
        verified: true,
        active: true,
        accountId,
        gameId,
        checkedAt,
        expiresAt: grant.expiresAt,
      },
      diagnostic: {
        available,
        liveRooms: rooms.length,
        failures,
        telephony,
        editorStatus: {
          lastSavedAt,
          lastPreviewedAt,
          saveErrors: failures.save,
        },
        recentErrors,
        correlationIds: [...correlationIdSet],
        serviceAvailability: {
          activityStore: available,
          roomRegistry: true,
          liveRoomStates: rooms
            .map((r) => r.activitySnapshot.status)
            .slice(0, 5),
        },
        observedWindowMinutes: 15,
        coverageComplete: false,
      },
    }
  })
}

export async function supportPhoneLookup(
  phone: string,
  _channel: "voice" | "whatsapp",
  lineLanguage?: "he" | "en",
) {
  if (!enabled()) {
    return { eligible: false as const, reason: "not_authorized" as const }
  }

  const e164 = normalizeSupportPhone(phone, {
    defaultRegion: lineLanguage ?? null,
  })

  if (!e164) {
    return { eligible: false as const, reason: "anonymous" as const }
  }

  const accountId = findAccountIdBySupportPhone(e164)

  if (!accountId || !activeAccount(accountId)) {
    return { eligible: false as const, reason: "unrecognized" as const }
  }

  const checkedAt = Date.now()
  const selectedGameId = await withAccount(accountId, () => {
    const billing = getBilling()

    if (!billing) {
      return null
    }

    const ownedQuizIds = new Set(getQuizzMeta().map((q) => q.id))
    const { grants } = billing.snapshot(accountId)
    const validGrants = grants
      .filter(
        (g): g is typeof g & { sourceQuizId: string; expiresAt: number } =>
          g.tenantId === accountId &&
          typeof g.sourceQuizId === "string" &&
          ownedQuizIds.has(g.sourceQuizId) &&
          isEventLicence(g.planId) &&
          !g.revoked &&
          g.targetGame === null &&
          g.startsAt <= checkedAt &&
          g.expiresAt !== null &&
          g.expiresAt > checkedAt &&
          Boolean(
            billing.database.sql
              .prepare(
                "SELECT 1 FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE p.grant_id=? AND g.tenant_id=? AND p.revoked=0",
              )
              .get(g.id, accountId),
          ),
      )
      .sort((a, b) => b.expiresAt - a.expiresAt)

    if (validGrants.length === 0) {
      return null
    }

    const liveQuizIds = new Set(
      Registry.getInstance()
        .getAllGames()
        .flatMap((g) =>
          g.contentOwnerId === accountId &&
          g.activitySnapshot.endedAt === null &&
          typeof g.sourceQuizId === "string"
            ? [g.sourceQuizId]
            : [],
        ),
    )

    const liveGrant = validGrants.find((g) => liveQuizIds.has(g.sourceQuizId))

    return (liveGrant ?? validGrants[0]).sourceQuizId
  })

  if (!selectedGameId) {
    return {
      eligible: false as const,
      reason: "no_active_paid_licence" as const,
    }
  }

  const authority = await supportAuthority(accountId, selectedGameId)

  if (!authority.entitlement.active) {
    return {
      eligible: false as const,
      reason: "no_active_paid_licence" as const,
    }
  }

  return {
    eligible: true as const,
    verificationTier: "caller_id_general" as const,
    accountId,
    gameId: selectedGameId,
    entitlement: authority.entitlement,
    diagnostic: authority.diagnostic,
  }
}

const operatorRole = (account: string) => {
  if (account === process.env.TADAZZ_SUPPORT_OWNER_A_ACCOUNT) {
    return "owner_a"
  }

  if (account === process.env.TADAZZ_SUPPORT_OWNER_B_ACCOUNT) {
    return "owner_b"
  }

  return null
}

export const supportAuthorityRoutes = new Hono()
  .use("*", bodyLimit({ maxSize: 16384 }))
  .post("/authority", async (c) => {
    c.header("Cache-Control", "no-store")

    if (!enabled()) {
      return c.json({ error: "not-found" }, 404)
    }

    const raw = new Uint8Array(await c.req.arrayBuffer())

    if (!verifyAuthority(raw, c.req.raw.headers, new URL(c.req.url).pathname)) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const b = coords.parse(JSON.parse(Buffer.from(raw).toString("utf8")))

      if (!limitAction(`support-authority:${b.accountId}`, 240, 60_000)) {
        return c.json({ error: "rate-limited" }, 429)
      }

      return c.json(await supportAuthority(b.accountId, b.gameId))
    } catch {
      return c.json({ error: "authority-unavailable" }, 503)
    }
  })
  .post("/phone-lookup", async (c) => {
    c.header("Cache-Control", "no-store")

    if (!enabled()) {
      return c.json({ error: "not-found" }, 404)
    }

    const raw = new Uint8Array(await c.req.arrayBuffer())

    if (!verifyAuthority(raw, c.req.raw.headers, new URL(c.req.url).pathname)) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const b = phoneLookupSchema.parse(
        JSON.parse(Buffer.from(raw).toString("utf8")),
      )
      const phoneKey = createHash("sha256")
        .update(b.phone)
        .digest("hex")
        .slice(0, 16)

      if (!limitAction(`support-phone-lookup:${phoneKey}`, 120, 60_000)) {
        return c.json({ error: "rate-limited" }, 429)
      }

      return c.json(
        await supportPhoneLookup(
          b.phone,
          b.channel,
          b.lineLanguage ?? undefined,
        ),
      )
    } catch {
      return c.json({ error: "authority-unavailable" }, 503)
    }
  })

const navigationQuery = z.strictObject({
  gameId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/u)
    .optional(),
  locale: z.enum(["he", "en"]).optional(),
})
const navigationRequest = navigationQuery.extend({
  targetId: z.string().regex(/^[a-z][a-z0-9.-]{1,100}$/u),
})

// The requireManager middleware already establishes the authenticated tenant's AsyncLocalStorage.
// Game identity is selected by the host UI and must be checked against that scope.
function supportNavigationContext(
  accountId: string,
  gameId?: string,
): SupportNavigationContext | null {
  if (gameId && !getQuizzMeta().some((game) => game.id === gameId)) {
    return null
  }

  return {
    enabled: true,
    authenticated: true,
    owner: Boolean(operatorRole(accountId)),
    gameId,
    bridgeTargets: new Set(
      (process.env.TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  }
}

export const supportRoutes = new Hono<ApiEnv>()
  .use("*", bodyLimit({ maxSize: 16384 }))
  .use("*", async (c, next) => {
    c.header("Cache-Control", "no-store")

    if (!enabled()) {
      return c.json({ error: "not-found" }, 404)
    }

    await next()
  })
  .use("*", requireManager)
  .use("*", async (c, next) => {
    if (!activeAccount(c.get("claims").sub)) {
      return c.json({ error: "not-found" }, 404)
    }

    await next()
  })
  .get("/navigation/v1/targets", (c) => {
    if (process.env.TADAZZ_SUPPORT_NAVIGATION_ENABLED !== "true") {
      return c.json({ error: "not-found" }, 404)
    }

    const accountId = c.get("claims").sub

    if (!limitAction(`support-navigation:${accountId}`, 120, 60_000)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    const parsed = navigationQuery.safeParse(c.req.query())

    if (!parsed.success) {
      return c.json({ error: "invalid-request" }, 400)
    }

    try {
      const context = supportNavigationContext(accountId, parsed.data.gameId)

      if (!context) {
        return c.json({ error: "not-found" }, 404)
      }

      return c.json({
        version: 1,
        targets: listSupportNavigation(context, parsed.data.locale),
      })
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/navigation/v1/resolve", async (c) => {
    if (process.env.TADAZZ_SUPPORT_NAVIGATION_ENABLED !== "true") {
      return c.json({ error: "not-found" }, 404)
    }

    const accountId = c.get("claims").sub

    if (!limitAction(`support-navigation:${accountId}`, 120, 60_000)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    const parsed = navigationRequest.safeParse(
      await c.req.json().catch(() => null),
    )

    if (!parsed.success) {
      return c.json({ error: "invalid-request" }, 400)
    }

    try {
      const context = supportNavigationContext(accountId, parsed.data.gameId)

      if (!context) {
        return c.json({ error: "not-found" }, 404)
      }

      const result = resolveSupportNavigation(
        parsed.data.targetId,
        context,
        parsed.data.locale,
      )

      return result ? c.json(result) : c.json({ error: "not-found" }, 404)
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/native/v1/:action", async (c) => {
    const action = c.req.param("action")

    if (
      process.env.TADAZZ_SUPPORT_NATIVE_ENABLED !== "true" ||
      !["state", "turn", "handoff", "end"].includes(action)
    ) {
      return c.json({ error: "not-found" }, 404)
    }

    const accountId = c.get("claims").sub

    if (!limitAction(`support-native:${accountId}`, 30, 60_000)) {
      return c.json({ error: "rate-limited" }, 429)
    }

    const baseSchema = z.strictObject({
      gameId: identifier,
      locale: z.enum(["he", "en"]).optional(),
    })
    const parsed = (
      action === "turn"
        ? baseSchema.extend({
            eventId: z.uuid(),
            text: z.string().trim().min(1).max(2000),
          })
        : baseSchema
    ).safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) {
      return c.json({ error: "invalid-request" }, 400)
    }

    const { gameId, locale = "en" } = parsed.data

    if (!getQuizzMeta().some((game) => game.id === gameId)) {
      return c.json({ error: "not-found" }, 404)
    }

    if (
      !["handoff", "end"].includes(action) &&
      !(await supportAuthority(accountId, gameId)).entitlement.active
    ) {
      return c.json({ error: "active-paid-licence-required" }, 403)
    }

    try {
      if (action !== "turn") {
        const result = await callSupport("site", `/internal/native/${action}`, {
          accountId,
          gameId,
        })

        return c.json(
          (action === "state" ? nativeState : nativeResult).parse(result),
        )
      }

      if (!("text" in parsed.data) || !("eventId" in parsed.data)) {
        return c.json({ error: "invalid-request" }, 400)
      }

      const context = supportNavigationContext(accountId, gameId)
      const targets =
        context && process.env.TADAZZ_SUPPORT_NAVIGATION_ENABLED === "true"
          ? listSupportNavigation(context, locale)
          : []
      const body = {
        accountId,
        gameId,
        text: parsed.data.text,
        eventId: parsed.data.eventId,
        lang: locale,
        navigationTargetIds: targets.map((target) => target.id),
      }

      return streamSSE(c, async (stream) => {
        const cancelled = new AbortController()
        stream.onAbort(() => cancelled.abort())
        const signal = AbortSignal.any([
          c.req.raw.signal,
          cancelled.signal,
          AbortSignal.timeout(15000),
        ])

        try {
          const upstream = await supportResponse(
            "site",
            "/internal/native/turn",
            { body, signal },
          )
          for await (const event of readNativeEvents(upstream)) {
            if (signal.aborted) {
              break
            }

            if (event.event === "progress") {
              await stream.writeSSE({
                event: "progress",
                data: JSON.stringify(event.data),
              })

              continue
            }

            const currentClaims = await readClaims(c)

            if (
              !currentClaims ||
              currentClaims.sub !== accountId ||
              currentClaims.sid !== c.get("claims").sid ||
              currentClaims.role !== c.get("claims").role ||
              !activeAccount(accountId) ||
              !enabled() ||
              process.env.TADAZZ_SUPPORT_NATIVE_ENABLED !== "true" ||
              !(await supportAuthority(accountId, gameId)).entitlement.active
            ) {
              await stream.writeSSE({
                event: "answer",
                data: JSON.stringify({ ok: false, code: "unavailable" }),
              })

              break
            }

            const current = supportNavigationContext(accountId, gameId)
            const navigation =
              current &&
              process.env.TADAZZ_SUPPORT_NAVIGATION_ENABLED === "true"
                ? (event.data.answer?.navigationTargetIds ?? []).flatMap(
                    (id) => {
                      const target = resolveSupportNavigation(
                        id,
                        current,
                        locale,
                      )

                      return target ? [target] : []
                    },
                  )
                : []
            await stream.writeSSE({
              event: "answer",
              data: JSON.stringify({ ...event.data, navigation }),
            })
          }
        } catch {
          if (!signal.aborted) {
            await stream.writeSSE({
              event: "answer",
              data: JSON.stringify({ ok: false, code: "unavailable" }),
            })
          }
        } finally {
          cancelled.abort()
        }
      })
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .get("/options", (c) => {
    try {
      const accountId = c.get("claims").sub,
        billing = getBilling()
      const paid = new Set(
        (billing?.snapshot(accountId).grants ?? [])
          .filter(
            (g) =>
              g.tenantId === accountId &&
              g.sourceQuizId &&
              isEventLicence(g.planId) &&
              !g.revoked &&
              g.targetGame === null &&
              g.startsAt <= Date.now() &&
              g.expiresAt !== null &&
              g.expiresAt > Date.now() &&
              Boolean(
                billing?.database.sql
                  .prepare(
                    "SELECT 1 FROM billing_purchases WHERE grant_id=? AND revoked=0",
                  )
                  .get(g.id),
              ),
          )
          .map((g) => g.sourceQuizId),
      )

      return c.json({
        games: getQuizzMeta().map((q) => ({
          id: q.id,
          title: q.subject,
          paid: paid.has(q.id),
        })),
        channels: {
          native: process.env.TADAZZ_SUPPORT_NATIVE_ENABLED === "true",
          web: process.env.TADAZZ_SUPPORT_CRISP_ENABLED === "true",
          voice: process.env.TADAZZ_SUPPORT_VOICE_ENABLED === "true",
          whatsapp: process.env.TADAZZ_SUPPORT_WHATSAPP_ENABLED === "true",
        },
        phone: process.env.TADAZZ_SUPPORT_PHONE ?? null,
        whatsapp: process.env.TADAZZ_SUPPORT_WHATSAPP_NUMBER ?? null,
      })
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .get("/operator/capabilities", (c) => {
    const owner = operatorRole(c.get("claims").sub)

    return c.json({
      enabled: enabled(),
      authorized: Boolean(owner),
      owner,
      channels: {
        web: process.env.TADAZZ_SUPPORT_CRISP_ENABLED === "true",
        voice: process.env.TADAZZ_SUPPORT_VOICE_ENABLED === "true",
        whatsapp: process.env.TADAZZ_SUPPORT_WHATSAPP_ENABLED === "true",
      },
    })
  })
  .post("/code", async (c) => {
    try {
      const b = z
          .strictObject({ gameId: identifier, channel: channelSchema })
          .parse(await c.req.json()),
        accountId = c.get("claims").sub

      if (!limitAction(`support-code:${accountId}`, 5, 900_000)) {
        return c.json({ error: "rate-limited" }, 429)
      }

      const a = await supportAuthority(accountId, b.gameId)

      if (!a.entitlement.active) {
        return c.json({ error: "active-paid-licence-required" }, 403)
      }

      return c.json(
        await callSupport("site", "/internal/issue", { accountId, ...b }),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/intake", async (c) => {
    try {
      const b = z
          .strictObject({
            gameId: identifier,
            reason: z.enum(["payment", "access", "technical"]),
          })
          .parse(await c.req.json()),
        accountId = c.get("claims").sub

      if (!limitAction(`support-intake:${accountId}`, 3, 900_000)) {
        return c.json({ error: "rate-limited" }, 429)
      }

      if (!getQuizzMeta().some((q) => q.id === b.gameId)) {
        return c.json({ error: "not-found" }, 404)
      }

      return c.json(
        await callSupport("site", "/internal/customer-intake", {
          accountId,
          ...b,
        }),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/operator/overview", async (c) => {
    const owner = operatorRole(c.get("claims").sub)

    if (!owner) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      return c.json(
        await callSupport("operator", "/internal/operator/overview", {}),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/operator/ack", async (c) => {
    const owner = operatorRole(c.get("claims").sub)

    if (!owner) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const { incidentId } = z
        .strictObject({ incidentId: identifier })
        .parse(await c.req.json())

      return c.json(
        await callSupport("operator", "/internal/operator/ack", {
          incidentId,
          owner,
        }),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/operator/intake", async (c) => {
    if (!operatorRole(c.get("claims").sub)) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const b = z
        .strictObject({
          id: identifier,
          action: z.enum(["contact", "ack", "takeover"]),
        })
        .parse(await c.req.json())

      return c.json(
        await callSupport("operator", "/internal/operator/intake", b),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/operator/privacy/export", async (c) => {
    if (!operatorRole(c.get("claims").sub)) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const { accountId } = z
        .strictObject({ accountId: identifier })
        .parse(await c.req.json())

      return c.json(
        await callSupport("operator", "/internal/operator/privacy/export", {
          accountId,
        }),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
  .post("/operator/privacy/delete", async (c) => {
    if (!operatorRole(c.get("claims").sub)) {
      return c.json({ error: "not-found" }, 404)
    }

    try {
      const { accountId } = z
        .strictObject({ accountId: identifier })
        .parse(await c.req.json())

      return c.json(
        await callSupport("operator", "/internal/operator/privacy/delete", {
          accountId,
        }),
      )
    } catch {
      return c.json({ error: "support-unavailable" }, 503)
    }
  })
