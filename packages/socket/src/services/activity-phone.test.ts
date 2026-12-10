import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Hono } from "hono"
import type {
  ActivityEventName,
  ActivityFilters,
} from "@razzia/common/types/activity"
import {
  markPhoneRoomClosed,
  phoneLineMetadata,
  recordPhoneActivity,
  rememberPhoneLine,
} from "./activity-phone"
import {
  flushActivity,
  getActivityStore,
  stopActivity,
} from "./activity-runtime"
import { gameExtensionRoutes } from "../api/extensions/game-routes"

let directory = ""
const context = {
  accountId: "fixture-owner",
  tenantId: "fixture-owner",
  roomId: "fixture-room",
  actorClass: "automated_test" as const,
  mode: "live" as const,
}
const filters = (name?: ActivityEventName): ActivityFilters => ({
  from: new Date(Date.now() - 60_000).toISOString(),
  to: new Date(Date.now() + 10_000).toISOString(),
  timezone: "UTC",
  actorClass: "all",
  mode: "all",
  source: "all",
  limit: 100,
  ...(name ? { name } : {}),
})
const events = (name?: ActivityEventName) => {
  flushActivity(500)

  return getActivityStore()!.events(filters(name)).items
}
beforeEach(() => {
  stopActivity()
  directory = mkdtempSync(join(tmpdir(), "tadazz-phone-activity-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACTIVITY_ENABLED", "true")
  vi.stubEnv(
    "TADAZZ_ACTIVITY_HMAC_KEY",
    "synthetic-phone-activity-key-with-32-characters",
  )
  vi.stubEnv(
    "TADA_PILOT_INTERNAL_SECRET",
    "synthetic-protected-backend-secret-for-tests",
  )
  vi.stubEnv(
    "TADAZZ_ACTIVITY_PHONE_LINES",
    JSON.stringify({
      "97239999999": {
        lineId: "israel-shared",
        provider: "yemot",
        language: "he",
      },
    }),
  )
})
afterEach(() => {
  stopActivity()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

describe("minimized phone activity", () => {
  it("keys already-hashed call IDs with the private HMAC and inherits only configured line aliases", () => {
    const callId = "c".repeat(64)
    rememberPhoneLine(callId, phoneLineMetadata("+97239999999"))
    for (let i = 0; i < 2; i += 1) {
      recordPhoneActivity(context, {
        name: "phone.joined",
        callId,
        provider: "unknown",
        language: "unknown",
      })
    }
    const joined = events("phone.joined")
    expect(joined).toHaveLength(1)
    expect(joined[0]).toMatchObject({
      evidence: "server_confirmed",
      metadata: { provider: "yemot", lineId: "israel-shared", language: "he" },
    })
    expect(joined[0].metadata.callId).toMatch(/^[a-f0-9]{64}$/u)
    expect(joined[0].metadata.callId).not.toBe(callId)
    expect(JSON.stringify(joined)).not.toContain("97239999999")
    expect(JSON.stringify(joined)).not.toContain(callId)
    expect(phoneLineMetadata("+15550000000")).toEqual({
      provider: "unknown",
      language: "unknown",
    })
  })
  it("deduplicates an inbound call before and after room resolution and distinguishes playback requests", () => {
    recordPhoneActivity({}, { name: "phone.inbound", callId: "private-call" })
    recordPhoneActivity(context, {
      name: "phone.inbound",
      callId: "private-call",
    })
    for (const asset of ["greeting", "join_music"] as const) {
      recordPhoneActivity(context, {
        name: "phone.playback",
        callId: "private-call",
        asset,
        verification: "requested",
        occurrence: asset,
      })
    }
    expect(events("phone.inbound")).toHaveLength(1)
    expect(events("phone.playback")).toHaveLength(2)
    expect(
      events("phone.playback").every(
        (row) =>
          row.outcome === "observed" &&
          row.metadata.verification === "requested",
      ),
    ).toBe(true)
  })
  it("authenticates observations before body parsing and forbids claims of provider-confirmed playback", async () => {
    const app = new Hono().route("/games", gameExtensionRoutes)
    const payload = {
      name: "phone.playback",
      callId: "PRIVATE_RAW_CALL",
      asset: "greeting",
      verification: "requested",
      dialedNumber: "+97239999999",
    }
    const send = (
      body: unknown,
      secret = "synthetic-protected-backend-secret-for-tests",
    ) =>
      app.request("/games/pilot-phone/activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-tada-pilot-secret": secret,
        },
        body: JSON.stringify(body),
      })
    expect((await send(payload, "wrong")).status).toBe(401)
    expect(events()).toHaveLength(0)
    expect(
      (await send({ ...payload, verification: "provider_confirmed" })).status,
    ).toBe(400)
    expect(events()).toHaveLength(0)
    expect((await send({ ...payload, phone: "+972500000000" })).status).toBe(
      400,
    )
    expect((await send(payload)).status).toBe(202)
    expect(events("phone.playback")).toHaveLength(1)
    expect(JSON.stringify(events())).not.toContain("PRIVATE_RAW_CALL")
    expect(JSON.stringify(events())).not.toContain("97239999999")
  })
  it("separates a verified joined room closure from genuine unknown-room rejection", async () => {
    const callId = "fixture-closed-room-call"
    recordPhoneActivity(context, { name: "phone.joined", callId })
    markPhoneRoomClosed(context.roomId)
    const app = new Hono().route("/games", gameExtensionRoutes)
    const send = (body: unknown) =>
      app.request("/games/pilot-phone", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-tada-pilot-secret": "synthetic-protected-backend-secret-for-tests",
        },
        body: JSON.stringify(body),
      })
    const closed = await send({
      action: "join_or_poll",
      callId,
      gameId: context.roomId,
    })
    expect(closed.status).toBe(404)
    expect(await closed.json()).toMatchObject({
      ok: false,
      reason: "room_closed",
    })
    const hangup = await send({
      action: "hangup",
      callId,
      gameId: context.roomId,
    })
    expect(hangup.status).toBe(404)
    expect(events("phone.room.closed")).toHaveLength(1)
    expect(events("phone.room.closed")[0]).toMatchObject({
      roomId: context.roomId,
      outcome: "observed",
      metadata: { reasonCode: "room_closed", operation: "join_or_poll" },
    })
    expect(events("phone.failed")).toHaveLength(0)
    const rejected = await send({
      action: "join_or_poll",
      callId: "fixture-never-joined",
      gameId: context.roomId,
    })
    expect(rejected.status).toBe(404)
    expect(await rejected.json()).not.toHaveProperty("reason", "room_closed")
    expect(events("phone.failed")[0]).toMatchObject({
      roomId: null,
      outcome: "failure",
      metadata: { reasonCode: "invalid_room", operation: "join_or_poll" },
    })
    expect(events("phone.room.closed")).toHaveLength(1)
    expect(JSON.stringify(events())).not.toContain(callId)
  })

  it("does not emit pseudonymous call facts when the dedicated HMAC key is absent", () => {
    vi.stubEnv("TADAZZ_ACTIVITY_HMAC_KEY", "")
    expect(
      recordPhoneActivity(context, {
        name: "phone.joined",
        callId: "PRIVATE_RAW_CALL",
      }),
    ).toBeUndefined()
    expect(events()).toHaveLength(0)
  })
  it("accepts a minimized shared-line welcome without assigning a default game, and records a measured gateway heartbeat", async () => {
    vi.stubEnv("TADA_ACTIVE_GAME_ID", "fixture-room")
    const app = new Hono().route("/games", gameExtensionRoutes)
    const send = (body: unknown) =>
      app.request("/games/pilot-phone/activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-tada-pilot-secret": "synthetic-protected-backend-secret-for-tests",
        },
        body: JSON.stringify(body),
      })
    expect(
      (
        await send({
          name: "phone.inbound",
          callId: "shared-line-before-room",
          provider: "sip",
          lineId: "sip-uk",
          language: "en",
        })
      ).status,
    ).toBe(202)
    expect(events("phone.inbound")[0]).toMatchObject({
      roomId: null,
      accountId: null,
      metadata: { provider: "sip", lineId: "sip-uk", language: "en" },
    })
    expect(
      (
        await send({
          name: "health.sample",
          provider: "yemot",
          available: false,
          statusCode: 503,
          latencyMs: 1000,
        })
      ).status,
    ).toBe(202)
    expect(events("health.sample")[0]).toMatchObject({
      outcome: "failure",
      correlationId: "phone:yemot",
      metadata: {
        component: "phone",
        available: false,
        statusCode: 503,
        latencyMs: 1000,
      },
    })
    expect(
      (
        await send({
          name: "health.sample",
          provider: "yemot",
          available: true,
          latencyMs: 1,
          callId: "forbidden-caller-data",
        })
      ).status,
    ).toBe(400)
  })
})
