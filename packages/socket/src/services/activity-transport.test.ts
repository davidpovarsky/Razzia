import { createServer } from "node:http"
import { once } from "node:events"
import { Hono } from "hono"
import { getConnInfo } from "@hono/node-server/conninfo"
import { describe, expect, it } from "vitest"
import {
  nativeRequestEnvironment,
  runNativeNodeRequest,
} from "@razzia/extensions/mcp-app/native-host/node-bridge"
import { resolveActivityCountry } from "./activity-privacy"
describe("native production transport facts", () => {
  it("retains the actual socket peer across the native fetch bridge without trusting a public header", async () => {
    const app = new Hono().get("/api/probe", (c) => {
      const peer = getConnInfo(c).remote.address
      const country = resolveActivityCountry(
        { peerAddress: peer, headers: c.req.raw.headers },
        {
          trustedProxyAddresses: new Set(["127.0.0.1"]),
          trustedClientIpHeader: "X-Tadazz-Client-IP",
          geoLookup: (ip) => (ip === "8.8.8.8" ? "US" : null),
        },
      )

      return c.json({ peer, country })
    })
    const inFlight = new Set<Promise<void>>()
    const server = createServer((req, res) =>
      runNativeNodeRequest({
        req,
        res,
        inFlight,
        timeoutMs: 2000,
        dispatch: async (request) =>
          app.fetch(request, nativeRequestEnvironment(request)),
      }),
    )
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address() as {
      port: number
    }

    try {
      const normal = await fetch(`http://127.0.0.1:${address.port}/api/probe`, {
        headers: {
          "X-Tadazz-Client-IP": "8.8.8.8",
          "X-Forwarded-For": "1.1.1.1",
        },
      })
      expect(await normal.json()).toEqual({
        peer: "127.0.0.1",
        country: { countryCode: "US", countrySource: "local_geoip" },
      })
      const untrustedField = await fetch(
        `http://127.0.0.1:${address.port}/api/probe`,
        { headers: { "X-Forwarded-For": "8.8.8.8" } },
      )
      expect(
        ((await untrustedField.json()) as { country: unknown }).country,
      ).toEqual({
        countryCode: null,
        countrySource: "unknown",
      })
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  })
  it("gives synthetic fetches and copied requests no invented proxy privilege", () => {
    const request = new Request("https://tadazz.test/api/probe", {
      headers: { "X-Tadazz-Client-IP": "8.8.8.8" },
    })
    expect(nativeRequestEnvironment(request)).toBeUndefined()
    expect(nativeRequestEnvironment(new Request(request))).toBeUndefined()
    expect(
      resolveActivityCountry(
        { headers: request.headers },
        {
          trustedProxyAddresses: new Set(["127.0.0.1"]),
          trustedClientIpHeader: "X-Tadazz-Client-IP",
          geoLookup: () => "US",
        },
      ),
    ).toEqual({ countryCode: null, countrySource: "unknown" })
  })
})
