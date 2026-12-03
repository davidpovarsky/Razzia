import { afterEach, describe, expect, it, vi } from "vitest"
import { app } from "@razzia/socket/app"

afterEach(() => vi.unstubAllEnvs())

const send = (body: string, secret?: string) =>
  app.request("/api/games/pilot-phone", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(secret ? { "x-tada-pilot-secret": secret } : {}),
    },
    body,
  })

describe("pilot backend authentication boundary", () => {
  it("rejects unauthenticated bodies before parsing their JSON", async () => {
    vi.stubEnv("TADA_PILOT_SECRET", "synthetic-existing-secret")
    expect((await send("{")).status).toBe(401)
    expect((await send("x".repeat(32 * 1024))).status).toBe(401)
    expect((await send("{}", "wrong-secret")).status).toBe(401)
  })

  it("preserves the existing secret and rejects invalid authenticated input", async () => {
    vi.stubEnv("TADA_PILOT_SECRET", "synthetic-existing-secret")
    expect((await send("{}", "synthetic-existing-secret")).status).toBe(400)
    expect(
      (
        await send(
          JSON.stringify({
            action: "join_or_poll",
            callId: "synthetic-call",
            gameId: "missing-room",
          }),
          "synthetic-existing-secret",
        )
      ).status,
    ).toBe(404)
  })

  it("uses an explicitly configured internal secret without accepting the public route secret", async () => {
    vi.stubEnv("TADA_PILOT_SECRET", "synthetic-public-route-secret")
    vi.stubEnv("TADA_PILOT_INTERNAL_SECRET", "synthetic-internal-secret")
    expect((await send("{}", "synthetic-public-route-secret")).status).toBe(401)
    expect((await send("{}", "synthetic-internal-secret")).status).toBe(400)
  })

  it("bounds the authenticated protocol payload and fails closed for an empty configured secret", async () => {
    vi.stubEnv("TADA_PILOT_SECRET", "synthetic-existing-secret")
    expect(
      (await send("x".repeat(32 * 1024), "synthetic-existing-secret")).status,
    ).toBe(413)
    vi.stubEnv("TADA_PILOT_INTERNAL_SECRET", "")
    expect((await send("{}", "synthetic-existing-secret")).status).toBe(401)
  })
})
