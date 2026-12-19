import { afterEach, describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { SESSION_ROLES } from "@razzia/common/constants"
import type { SessionClaims } from "@razzia/common/types/auth"
import type { ActivityEvent } from "@razzia/common/types/activity"
import { ActivityStore } from "../../services/activity-store"
import { createActivityRouter, resolveActivityAdmin } from "./index"
const stores: ActivityStore[] = []
const NOW = Date.now()
const claims = (
  sub = "tenant-a",
  extra: Partial<SessionClaims> = {},
): SessionClaims => ({
  sub,
  role: SESSION_ROLES.MANAGER,
  iat: Math.floor(NOW / 1000),
  exp: Math.floor(NOW / 1000) + 3600,
  ...extra,
})
const baseEnv = { TADAZZ_ACTIVITY_ADMINS: "tenant-a" }
function store() {
  const s = new ActivityStore(":memory:")
  stores.push(s)

  return s
}
function seed(
  s: ActivityStore,
  tenantId = "tenant-a",
  extra: Partial<ActivityEvent> = {},
) {
  s.enqueue({
    schemaVersion: 1,
    eventId: randomUUID(),
    name: "auth.login",
    occurredAt: new Date(NOW - 1000).toISOString(),
    source: "server",
    evidence: "server_confirmed",
    outcome: "success",
    tenantId,
    accountId: tenantId,
    clientId: null,
    quizId: null,
    roomId: null,
    sessionId: null,
    correlationId: null,
    actorClass: "customer",
    environment: "test",
    appVersion: "test",
    mode: null,
    countryCode: null,
    countrySource: "unknown",
    device: "unknown",
    browser: "unknown",
    metadata: {},
    ...extra,
  })
  s.drain()
}
function router(
  s: ActivityStore,
  opts: {
    identity?: SessionClaims | null
    env?: NodeJS.ProcessEnv
    active?: boolean
    enabled?: boolean
  } = {},
) {
  return createActivityRouter({
    store: () => s,
    enabled: () => opts.enabled ?? true,
    authenticate: () =>
      Promise.try(() =>
        opts.identity === null ? undefined : (opts.identity ?? claims()),
      ),
    isAccountActive: () => opts.active ?? true,
    adminEnvironment: () => opts.env ?? baseEnv,
  })
}
afterEach(() => {
  for (const s of stores.splice(0)) {
    s.close()
  }
})
describe("customer game insights", () => {
  it("uses scoped customer activity, distinguishes room modes, and omits content", async () => {
    const s = store()
    const quizId = "game-a"
    seed(s, "tenant-a", {
      quizId,
      name: "editor.created",
      metadata: { templateId: "staff-party" },
    })
    seed(s, "tenant-a", {
      quizId,
      name: "editor.saved",
      metadata: { itemCount: 22 },
    })
    seed(s, "tenant-a", {
      quizId,
      name: "room.created",
      mode: "preview",
      roomId: "preview-1",
    })
    seed(s, "tenant-a", {
      quizId,
      name: "room.created",
      mode: "live",
      roomId: "live-1",
    })
    seed(s, "tenant-a", {
      quizId,
      name: "room.started",
      mode: "live",
      roomId: "live-1",
    })
    seed(s, "tenant-a", {
      quizId,
      name: "room.ended",
      mode: "live",
      roomId: "live-1",
      metadata: { reasonCode: "none", peakParticipants: 9 },
    })
    seed(s, "tenant-a", {
      quizId: "test-game",
      actorClass: "automated_test",
      name: "editor.created",
    })
    seed(s, "tenant-a", {
      quizId: "client-game",
      clientId: "client-a",
      name: "editor.created",
    })
    seed(s, "tenant-b", { quizId: "foreign-game", name: "editor.created" })
    const app = router(s)
    const result = await app.request(
      "/customers/tenant-a/games?tenantId=tenant-a&subject=account&environment=test",
    )
    expect(result.status).toBe(200)
    expect(result.headers.get("cache-control")).toBe("no-store")
    expect(await result.json()).toMatchObject({
      items: [
        {
          quizId,
          created: 1,
          saves: 1,
          previews: 1,
          liveRooms: 1,
          liveStarted: 1,
          liveEnded: 1,
          liveCompleted: 1,
          peakParticipants: 9,
          maxRecordedItems: 22,
          templateId: "staff-party",
          saved: null,
        },
      ],
      nextCursor: null,
    })
    expect(
      (
        await app.request(
          "/customers/tenant-b/games?tenantId=tenant-b&subject=account",
        )
      ).status,
    ).toBe(403)
    expect(
      (await app.request("/customers/tenant-a/games?subject=account")).status,
    ).toBe(400)
    expect(
      (
        await router(s, { env: {} }).request(
          "/customers/tenant-a/games?tenantId=tenant-a&subject=account",
        )
      ).status,
    ).toBe(403)
    const client = await app.request(
      "/customers/client-a/games?tenantId=tenant-a&subject=client&environment=test",
    )
    expect(await client.json()).toMatchObject({
      items: [{ quizId: "client-game" }],
    })
  })
})

describe("activity administration trust boundary", () => {
  it("fails closed without server membership, never equates ordinary managers with admins", () => {
    expect(resolveActivityAdmin(claims(), {})).toBeNull()
    expect(resolveActivityAdmin(claims(), baseEnv)?.scope).toEqual({
      tenants: ["tenant-a"],
    })
    expect(
      resolveActivityAdmin(
        claims("tenant-a", { managedClientId: "client-a" }),
        baseEnv,
      ),
    ).toBeNull()
    expect(
      resolveActivityAdmin(claims(), {
        ...baseEnv,
        TADAZZ_ACTIVITY_ADMIN_TENANTS: "bad-json",
      }),
    ).toBeNull()
    expect(
      resolveActivityAdmin(claims(), {
        ...baseEnv,
        TADAZZ_ACTIVITY_ADMIN_TENANTS: '{"tenant-a":[]}',
      }),
    ).toBeNull()
    expect(
      resolveActivityAdmin(claims(), {
        ...baseEnv,
        TADAZZ_ACTIVITY_GLOBAL_ADMINS: "tenant-a",
      })?.global,
    ).toBe(true)
  })
  it("rejects anonymous, disabled, expired and unlisted users plus spoofed membership headers", async () => {
    const s = store()
    expect(
      (await router(s, { identity: null }).request("/events")).status,
    ).toBe(401)
    expect(
      (
        await router(s, { env: {} }).request("/events", {
          headers: { "X-Admin": "true", "X-Tenant": "tenant-a" },
        })
      ).status,
    ).toBe(403)
    expect((await router(s, { active: false }).request("/events")).status).toBe(
      403,
    )
    expect(
      (
        await router(s, { identity: claims("tenant-a", { exp: 1 }) }).request(
          "/events",
        )
      ).status,
    ).toBe(403)
  })
  it("limits tenant admins to explicit scope and does not expose global operational health", async () => {
    const s = store()
    seed(s)
    seed(s, "tenant-b")
    const app = router(s)
    const response = await app.request("/events")
    const data = (await response.json()) as {
      items: Array<{
        tenantId: string | null
        environment: string
      }>
    }
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(data.items).toHaveLength(1)
    expect(data.items[0].tenantId).toBe("tenant-a")
    expect((await app.request("/events?tenantId=tenant-b")).status).toBe(403)
    expect(
      (await app.request("/customers/tenant-b/timeline?subject=account"))
        .status,
    ).toBe(403)
    expect((await app.request("/health")).status).toBe(403)
  })
  it("permits explicitly granted cross-tenant administration while respecting selected tenant filters", async () => {
    const s = store()
    seed(s)
    seed(s, "tenant-b")
    const app = router(s, {
      env: { ...baseEnv, TADAZZ_ACTIVITY_GLOBAL_ADMINS: "tenant-a" },
    })
    expect(
      (
        (await (await app.request("/events")).json()) as {
          items: Array<{
            tenantId: string | null
            environment: string
          }>
        }
      ).items,
    ).toHaveLength(2)
    expect(
      (
        (await (await app.request("/events?tenantId=tenant-b")).json()) as {
          items: Array<{
            tenantId: string | null
            environment: string
          }>
        }
      ).items,
    ).toHaveLength(1)
    expect((await app.request("/health")).status).toBe(200)
  })
  it("validates query windows, pagination, timezones and does not disclose SQL errors", async () => {
    const app = router(store())
    for (const query of [
      "limit=10000",
      "cursor=-1",
      "timezone=Fake%2FTime",
      "from=not-a-time",
      "from=2027-01-01T00%3A00%3A00.000Z&to=2026-01-01T00%3A00%3A00.000Z",
    ]) {
      const response = await app.request(`/events?${query}`)
      expect(response.status).toBe(400)
      expect(await response.text()).not.toMatch(/SELECT|sqlite|schema|stack/u)
    }
  })
})
describe("activity administration behavior", () => {
  it("defaults to this runtime environment and exposes other environments only by explicit selection", async () => {
    const s = store()
    seed(s)
    seed(s, "tenant-a", { environment: "production" })
    const app = router(s)
    expect(
      (
        (await (await app.request("/capabilities")).json()) as {
          environment: string
        }
      ).environment,
    ).toBe("test")
    const defaultPage = (await (await app.request("/events")).json()) as {
      items: Array<{
        tenantId: string | null
        environment: string
      }>
    }
    expect(defaultPage.items).toHaveLength(1)
    expect(defaultPage.items[0].environment).toBe("test")
    expect(
      (
        (await (await app.request("/events?environment=all")).json()) as {
          items: Array<{
            tenantId: string | null
            environment: string
          }>
        }
      ).items,
    ).toHaveLength(2)
    expect(
      (
        (await (
          await app.request("/events?environment=production")
        ).json()) as {
          items: Array<{
            tenantId: string | null
            environment: string
          }>
        }
      ).items[0].environment,
    ).toBe("production")
  })
  it("audits access and provides measured/null overview states with optional real-registry overlay", async () => {
    const s = store()
    seed(s)
    const app = router(s)
    const result = (await (await app.request("/overview")).json()) as {
      liveRooms: number | null
      coverage: {
        historyComplete: boolean
      }
    }
    expect(result.liveRooms).toBeNull()
    expect(result.coverage.historyComplete).toBe(false)
    const real = createActivityRouter({
      store: () => s,
      enabled: () => true,
      authenticate: () => Promise.try(() => claims()),
      isAccountActive: () => true,
      adminEnvironment: () => baseEnv,
      liveSnapshot: () => ({ liveRooms: 2, peakParticipants: 24 }),
    })
    expect(
      (await (await real.request("/overview")).json()) as {
        liveRooms: number | null
        coverage: {
          historyComplete: boolean
        }
      },
    ).toMatchObject({
      liveRooms: 2,
      peakParticipants: 24,
    })
    const audit = s.db.prepare("SELECT * FROM activity_audit").all()
    expect(audit).toHaveLength(2)
    expect(JSON.stringify(audit)).not.toContain("client-a")
  })
  it("exports minimized rows with bounded formats and no metadata/session or credentials", async () => {
    const s = store()
    seed(s, "tenant-a", {
      sessionId: "b".repeat(64),
      name: "checkout.succeeded",
      metadata: { amountMinor: 10000, currency: "GBP" },
    })
    const app = router(s)
    const csv = await app.request("/export")
    expect(csv.status).toBe(200)
    expect(csv.headers.get("content-disposition")).toContain(
      "tadazz-activity.csv",
    )
    const text = await csv.text()
    expect(text).toContain("checkout.succeeded")
    expect(text).not.toContain("b".repeat(64))
    expect(text).not.toContain("metadata")
    const json = (await (await app.request("/export?format=json")).json()) as {
      items: unknown[]
    }
    expect(json.items[0]).not.toHaveProperty("sessionId")
    expect(json.items[0]).not.toHaveProperty("metadata")
    expect((await app.request("/export?format=sql")).status).toBe(400)
  })
  it("erases only explicitly selected activity subjects and records an audit without retaining the deleted identifier", async () => {
    const s = store()
    seed(s, "tenant-a", { clientId: "client-remove" })
    seed(s, "tenant-a", { clientId: "client-keep" })
    seed(s, "tenant-b", { clientId: "client-remove" })
    const app = router(s)
    const body = JSON.stringify({
      tenantId: "tenant-a",
      clientId: "client-remove",
      confirm: true,
    })
    expect(
      (await app.request("/privacy/erase", { method: "POST", body })).status,
    ).toBe(400)
    const headers = {
      "X-Tadazz-Activity-Action": "erase-subject",
      "Content-Type": "application/json",
    }
    const result = await app.request("/privacy/erase", {
      method: "POST",
      headers,
      body,
    })
    expect(result.status).toBe(200)
    expect((await result.json()) as unknown).toEqual({
      deletedEvents: 1,
      purchaseLedgerChanged: false,
    })
    expect(
      (
        s.db.prepare("SELECT count(*) n FROM activity_events").get() as {
          n: number
        }
      ).n,
    ).toBe(2)
    expect(
      JSON.stringify(s.db.prepare("SELECT * FROM activity_audit").all()),
    ).not.toContain("client-remove")
    expect(
      (
        await app.request("/privacy/erase", {
          method: "POST",
          headers,
          body: JSON.stringify({
            tenantId: "tenant-b",
            clientId: "client-remove",
            confirm: true,
          }),
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await app.request("/privacy/erase", {
          method: "POST",
          headers,
          body: "x".repeat(3000),
        })
      ).status,
    ).toBe(413)
  })
  it("emits an authenticated resumable live stream of scoped real events", async () => {
    const s = store()
    seed(s)
    seed(s, "tenant-b")
    const app = router(s)
    const response = await app.request("/stream?after=0")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("text/event-stream")
    const reader = response.body!.getReader()
    const first = await reader.read(),
      text = new TextDecoder().decode(first.value)
    expect(text).toContain('"tenantId":"tenant-a"')
    expect(text).not.toContain("tenant-b")
    expect(text).toContain("id: 1")
    await reader.cancel()
  })
  it("communicates disabled telemetry rather than serving invented empty activity", async () => {
    const app = router(store(), { enabled: false })
    expect(
      (await (await app.request("/capabilities")).json()) as {
        environment: string
      },
    ).toMatchObject({
      enabled: false,
      role: "activity_admin",
    })
    expect((await app.request("/overview")).status).toBe(503)
  })
})
