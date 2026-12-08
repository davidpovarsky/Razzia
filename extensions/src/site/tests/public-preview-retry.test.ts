import { describe, expect, it, vi } from "vitest"
import { readPublicPreviewResponse } from "../components/game-preview/public-provider"
describe("public preview loading", () => {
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
