import { describe, expect, it, vi } from "vitest"
import { readRuntimeArtifact } from "../components/game-preview/runtime-artifact"

const content = new TextEncoder().encode("verified preview")
const sha256 = Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", content)),
  (n) => n.toString(16).padStart(2, "0"),
).join("")
const file = { name: "renderer.css", bytes: content.byteLength, sha256 }
const signal = () => new AbortController().signal
const valid = () => new Response(content)

describe("preview runtime delivery", () => {
  it("recovers a mismatched deployment via the verified public static asset", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(valid())
    await expect(
      readRuntimeArtifact(file, signal(), {
        publicExample: false,
        token: "test-token",
        request,
      }),
    ).resolves.toEqual(content.buffer)
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1]?.[0]).toBe(
      "/tadazz-application-runtime/renderer.css",
    )
    expect(request.mock.calls[1]?.[1]?.headers).toBeUndefined()
    expect(request.mock.calls[1]?.[1]?.credentials).toBe("omit")
  })

  it("never falls back after an authentication or authorization denial", async () => {
    for (const status of [401, 403]) {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status }))
      await expect(
        readRuntimeArtifact(file, signal(), {
          publicExample: false,
          token: "token",
          request,
        }),
      ).rejects.toThrow()
      expect(request).toHaveBeenCalledTimes(1)
    }
  })

  it("rejects mismatched bytes from the fallback", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(new Uint8Array(content.byteLength)))
    await expect(
      readRuntimeArtifact(file, signal(), {
        publicExample: true,
        token: undefined,
        request,
      }),
    ).rejects.toThrow("Preview artifact changed")
  })

  it("recovers network errors but respects cancellation", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(valid())
    await expect(
      readRuntimeArtifact(file, signal(), {
        publicExample: true,
        token: undefined,
        request,
      }),
    ).resolves.toEqual(content.buffer)
    const controller = new AbortController()
    controller.abort()
    request.mockClear()
    await expect(
      readRuntimeArtifact(file, controller.signal, {
        publicExample: true,
        token: undefined,
        request,
      }),
    ).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })
  it("keeps managed-client requests on their authorized route and never falls back", async () => {
    const headers = { "x-tadazz-client": "synthetic-test" }
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(valid())
    await expect(
      readRuntimeArtifact(file, signal(), {
        publicExample: "managed-client",
        token: undefined,
        request,
        managedHeaders: headers,
      }),
    ).resolves.toEqual(content.buffer)
    expect(request.mock.calls[0]?.[0]).toBe(
      `/api/client-access/preview/runtime/${file.sha256}/${file.name}`,
    )
    expect(request.mock.calls[0]?.[1]?.headers).toEqual(headers)
    for (const status of [401, 403, 404, 503]) {
      request.mockReset().mockResolvedValueOnce(new Response(null, { status }))
      await expect(
        readRuntimeArtifact(file, signal(), {
          publicExample: "managed-client",
          token: undefined,
          request,
          managedHeaders: headers,
        }),
      ).rejects.toThrow()
      expect(request).toHaveBeenCalledTimes(1)
    }
  })
})
