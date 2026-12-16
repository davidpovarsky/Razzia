import { describe, expect, it, vi } from "vitest"
import { preload } from "react-dom"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { loadApplicationPreviewRuntime } from "../components/game-preview/application-runtime"
import {
  createPublicPreviewProvider,
  readPublicPreviewResponse,
} from "../components/game-preview/public-provider"

vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  preload: vi.fn(),
}))
vi.mock("../components/game-preview/application-runtime", () => ({
  loadApplicationPreviewRuntime: vi.fn(),
}))

describe("public preview loading", () => {
  it("hints the admitted opening image before renderer download and skips an authored fill", async () => {
    const catalogueId = "through-the-years"
    const show = structuredClone(getPublicDemo(catalogueId)!.show)
    const payload = {
      source: {
        kind: "published-demo",
        catalogueId,
        immutableRevision: "a".repeat(64),
      },
      show,
      assets: [],
    }
    const request = vi.fn(() => Promise.resolve(Response.json(payload)))
    const renderer = vi.mocked(loadApplicationPreviewRuntime)
    // This test stops at the renderer handoff and leaves browser rendering to
    // the opening-cover acceptance suite.
    renderer.mockRejectedValue(new Error("End at renderer handoff"))
    vi.stubGlobal("fetch", request)

    try {
      const { signal } = new AbortController()
      const provider = createPublicPreviewProvider()
      const selection = { kind: "published-demo", catalogueId } as const
      await provider.open(selection, signal)
      expect(preload).toHaveBeenCalledExactlyOnceWith(
        "/tadazz-show/celebrations/through-the-years/1.1.0/opening.webp",
        { as: "image" },
      )
      expect(vi.mocked(preload).mock.invocationCallOrder[0]).toBeLessThan(
        renderer.mock.invocationCallOrder[0],
      )

      vi.mocked(preload).mockClear()
      show.cards[0].background = {
        fit: "cover",
        position: "center",
        overlayOpacity: 0,
        fill: { kind: "solid", color: "#123456" },
      }
      await provider.open(selection, signal)
      expect(renderer).toHaveBeenCalledTimes(2)
      expect(preload).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("retries a transient network or service failure once", async () => {
    for (const failure of [
      new TypeError("network"),
      new Response(null, { status: 503 }),
    ]) {
      const request = vi.fn<typeof fetch>()

      if (failure instanceof Error) {
        request.mockRejectedValueOnce(failure)
      } else {
        request.mockResolvedValueOnce(failure)
      }

      request.mockResolvedValueOnce(new Response("{}"))
      const response = await readPublicPreviewResponse(
        "the-big-12",
        new AbortController().signal,
        request,
      )
      expect(response.ok).toBe(true)
      expect(request).toHaveBeenCalledTimes(2)
      expect(request.mock.calls[1][1]?.credentials).toBe("omit")
    }
  })
  it("never retries an access denial, withdrawn template or cancelled request", async () => {
    for (const status of [401, 403, 404]) {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(null, { status }))
      expect(
        (
          await readPublicPreviewResponse(
            "retired",
            new AbortController().signal,
            request,
          )
        ).status,
      ).toBe(status)
      expect(request).toHaveBeenCalledTimes(1)
    }
    const controller = new AbortController()
    controller.abort()
    const request = vi.fn<typeof fetch>()
    await expect(
      readPublicPreviewResponse("the-big-12", controller.signal, request),
    ).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })
})
