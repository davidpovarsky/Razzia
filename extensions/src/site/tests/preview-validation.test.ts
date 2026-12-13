import { describe, expect, it, vi } from "vitest"
import { SiteApiError } from "../adapters/client"
import { retryPreviewValidation } from "../components/game-preview/preview-validation"

describe("bounded preview validation retry", () => {
  it.each([408, 429, 500, 502, 503])(
    "retries a transient HTTP %s only once",
    async (status) => {
      const read = vi
        .fn()
        .mockRejectedValueOnce(new SiteApiError(status, "temporary"))
        .mockResolvedValueOnce("verified")
      await expect(
        retryPreviewValidation(read, new AbortController().signal),
      ).resolves.toBe("verified")
      expect(read).toHaveBeenCalledTimes(2)
    },
  )
  it.each([401, 403, 404, 409])("never retries HTTP %s", async (status) => {
    const error = new SiteApiError(status, "permanent")
    const read = vi.fn().mockRejectedValue(error)
    await expect(
      retryPreviewValidation(read, new AbortController().signal),
    ).rejects.toBe(error)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it("retries a transient network failure, but never loops", async () => {
    const error = new TypeError("network")
    const read = vi.fn().mockRejectedValue(error)
    await expect(
      retryPreviewValidation(read, new AbortController().signal),
    ).rejects.toBe(error)
    expect(read).toHaveBeenCalledTimes(2)
  })
  it("does not retry a revoked session", async () => {
    const controller = new AbortController()
    const read = vi.fn(
      () =>
        new Promise<never>((_resolve, reject) => {
          controller.abort()
          reject(new TypeError("network"))
        }),
    )
    await expect(
      retryPreviewValidation(read, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(read).toHaveBeenCalledTimes(1)
  })

  it("rejects a successful retry if the session was revoked", async () => {
    const controller = new AbortController()
    const reason = new DOMException("revoked", "AbortError")
    const read = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockImplementationOnce(() => {
        controller.abort(reason)

        return Promise.resolve("stale")
      })
    await expect(retryPreviewValidation(read, controller.signal)).rejects.toBe(
      reason,
    )
    expect(read).toHaveBeenCalledTimes(2)
  })
  it("preserves a synchronous retry error without a third attempt", async () => {
    const error = new Error("retry failed")
    const read = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockImplementationOnce(() => {
        throw error
      })
    await expect(
      retryPreviewValidation(read, new AbortController().signal),
    ).rejects.toBe(error)
    expect(read).toHaveBeenCalledTimes(2)
  })
})
