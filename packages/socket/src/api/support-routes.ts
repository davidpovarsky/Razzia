import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { requireManager } from "./middleware"
import type { ApiEnv } from "./factory"
import { accountsEnabled, withAccount } from "../services/account-scope"
import { activeAccount, limitAction } from "../services/account-auth"
import { getQuizzMeta } from "../services/config"
import { getBilling } from "../services/billing"
import { isEventLicence } from "@razzia/extensions/core"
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
const nonceCache = new Map<string, number>()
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
async function callSupport(
  role: "site" | "operator",
  path: string,
  body: object,
): Promise<unknown> {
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
    signal: AbortSignal.timeout(6000),
  })

  if (!res.ok) {
    throw Error("Support unavailable")
  }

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
          if (
            event.tenantId !== accountId ||
            event.quizId !== gameId ||
            event.outcome !== "failure" ||
            !["server_confirmed", "provider_verified"].includes(event.evidence)
          ) {
            continue
          }

          if (event.name === "phone.failed") {
            failures.phone += 1
          } else if (event.name === "checkout.failed") {
            failures.billing += 1
          } else if (event.name === "editor.error") {
            failures.save += 1
          } else if (
            event.name === "phone.playback" &&
            event.metadata.verification === "failed"
          ) {
            failures.audio += 1
          } else if (event.name === "error.server") {
            const { component } = event.metadata

            if (component === "billing") {
              failures.billing += 1
            } else if (component === "telephony") {
              failures.phone += 1
            } else if (component === "editor") {
              failures.save += 1
            } else if (component === "game" || component === "room") {
              failures.launch += 1
            }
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
        observedWindowMinutes: 15,
        coverageComplete: false,
      },
    }
  })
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
