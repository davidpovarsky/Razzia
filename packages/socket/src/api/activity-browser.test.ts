import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Hono } from "hono"
const recorded = vi.hoisted(() =>
  vi.fn((event: { eventId: string }) => ({
    accepted: true,
    duplicate: false,
    retryable: false,
    eventId: event.eventId,
  })),
)
vi.mock("../services/activity-runtime", () => ({
  activityEnabled: () => process.env.TADAZZ_ACTIVITY_ENABLED === "true",
  recordActivity: recorded,
}))
vi.mock("./middleware", () => ({
  readClaims: () => Promise.try(() => undefined),
}))
vi.mock("../services/activity-instrumentation", () => ({
  activityContextForClaims: () => ({
    actorClass: "unknown",
    tenantId: null,
    accountId: null,
    clientId: null,
  }),
}))
import { activityBrowser } from "./activity-browser"
import { activityPseudonym } from "../services/activity-privacy"
const app = new Hono().route("/api/activity/collect", activityBrowser)
const makeBatch = () => ({
  schemaVersion: 1,
  consent: "granted",
  events: [
    {
      eventId: crypto.randomUUID(),
      name: "page.viewed",
      occurredAt: new Date().toISOString(),
      metadata: { pageKey: "landing" },
    },
  ],
})
const post = (body: unknown, extra: Record<string, string> = {}) =>
  app.request("https://tadazz.test/api/activity/collect", {
    method: "POST",
    headers: {
      Origin: "https://tadazz.test",
      "Content-Type": "application/json",
      ...extra,
    },
    body: JSON.stringify(body),
  })
describe("optional first-party activity collection", () => {
  beforeEach(() => {
    vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
    vi.stubEnv("TADAZZ_ACTIVITY_BROWSER_ENABLED", "true")
    vi.stubEnv(
      "TADAZZ_ACTIVITY_HMAC_KEY",
      "activity-test-independent-key-1234567890",
    )
    recorded.mockClear()
  })
  afterEach(() => vi.unstubAllEnvs())
  it("reads public capability without creating identifiers or events", async () => {
    const response = await app.request(
      "https://tadazz.test/api/activity/collect",
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(recorded).not.toHaveBeenCalled()
  })
  it("rejects missing/denied consent without any cookie or event", async () => {
    for (const consent of [undefined, "denied"]) {
      const response = await post({ ...makeBatch(), consent })
      expect(response.status).toBe(400)
      expect(response.headers.get("set-cookie")).toBeNull()
    }
    expect(recorded).not.toHaveBeenCalled()
  })
  it("issues a signed optional cookie only after consent, persisting only a HMAC", async () => {
    const response = await post(makeBatch())
    expect(response.status).toBe(202)
    const cookie = response.headers.get("set-cookie")!
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Path=/")
    const value = decodeURIComponent(cookie.split(";")[0].split("=")[1])
    const [raw] = value.split(".")
    const event = recorded.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >
    expect(event.sessionId).toBe(activityPseudonym("session", raw))
    expect(JSON.stringify(event)).not.toContain(raw)
    expect(event.source).toBe("browser")
    expect(event.outcome).toBe("observed")
    const repeat = await post(makeBatch(), { Cookie: cookie.split(";")[0] })
    expect(repeat.headers.get("set-cookie")).toBeNull()
    expect(
      (recorded.mock.calls[1][0] as unknown as Record<string, unknown>)
        .sessionId,
    ).toBe(event.sessionId)
  })
  it("never trusts browser tenant/role/country or authoritative payment events", async () => {
    const cases = [
      { ...makeBatch(), tenantId: "victim" },
      { ...makeBatch(), actorClass: "customer" },
      {
        ...makeBatch(),
        events: [
          {
            ...makeBatch().events[0],
            name: "checkout.succeeded",
            metadata: { amountMinor: 10000, currency: "GBP" },
          },
        ],
      },
      {
        ...makeBatch(),
        events: [{ ...makeBatch().events[0], countryCode: "GB" }],
      },
    ]
    for (const body of cases) {
      expect((await post(body)).status).toBe(400)
    }
    expect(recorded).not.toHaveBeenCalled()
  })
  it("denies cross-origin collection and arbitrary URL metadata", async () => {
    expect(
      (await post(makeBatch(), { Origin: "https://attacker.invalid" })).status,
    ).toBe(403)
    const body = makeBatch()
    Object.assign(body.events[0].metadata, {
      url: "/client?code=secret",
      phone: "+442000000000",
    })
    expect((await post(body)).status).toBe(400)
    expect(recorded).not.toHaveBeenCalled()
  })
  it("has bounded input and never replays events preceding consent", async () => {
    expect((await post({ padding: "x".repeat(40000) })).status).toBe(413)
    const body = makeBatch()
    body.events[0].occurredAt = new Date(
      Date.now() - 2 * 86400000,
    ).toISOString()
    expect((await post(body)).status).toBe(400)
    expect(recorded).not.toHaveBeenCalled()
  })
  it("records categorized preview errors without treating them as authoritative or accepting raw diagnostics", async () => {
    const batch = makeBatch()
    const event = {
      ...batch.events[0],
      name: "error.client",
      metadata: {
        pageKey: "studio",
        component: "preview",
        reasonCode: "unknown",
        errorKind: "preview_failure",
        exceptionKind: "type_error",
        previewKind: "owned",
        previewStage: "mount",
      },
    }
    expect((await post({ ...batch, events: [event] })).status).toBe(202)
    expect(recorded.mock.calls[0][0]).toMatchObject({
      name: "error.client",
      source: "browser",
      evidence: "browser_observed",
      outcome: "observed",
      mode: "preview",
      metadata: event.metadata,
    })
    expect(
      (
        await post({
          ...batch,
          events: [
            {
              ...event,
              metadata: {
                ...event.metadata,
                stack: "private-stack",
              },
            },
          ],
        })
      ).status,
    ).toBe(400)
    expect(recorded).toHaveBeenCalledTimes(1)
  })
  it("withdrawal removes the cookie without creating a replacement", async () => {
    const response = await app.request(
      "https://tadazz.test/api/activity/collect",
      { method: "DELETE", headers: { Origin: "https://tadazz.test" } },
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(recorded).not.toHaveBeenCalled()
  })
  it("feature-disabled or unkeyed collection is closed", async () => {
    vi.stubEnv("TADAZZ_ACTIVITY_BROWSER_ENABLED", "false")
    expect((await post(makeBatch())).status).toBe(503)
    vi.stubEnv("TADAZZ_ACTIVITY_BROWSER_ENABLED", "true")
    vi.stubEnv("TADAZZ_ACTIVITY_HMAC_KEY", "")
    expect((await post(makeBatch())).status).toBe(503)
    expect(recorded).not.toHaveBeenCalled()
  })
})
