import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { captureGamePoster } from "./capture-poster"
import type { GamePreviewProvider, GamePreviewSession } from "./contracts"

const unavailable = {
  status: "unavailable",
  reason: "source-unavailable",
} as const

function abortReasonAsError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason

  if (reason instanceof Error) {
    return reason
  }

  return new DOMException(
    typeof reason === "string" ? reason : "Aborted",
    "AbortError",
  )
}

function request(provider: GamePreviewProvider) {
  return {
    provider,
    selection: { kind: "account-owned", quizId: "poster-fixture" } as const,
    preferences: { locale: "en", reducedMotion: true } as const,
  }
}

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget())
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("poster capture document lifecycle", () => {
  it.each(["beforeunload", "pagehide"])(
    "cancels active and queued captures on %s, then permits a fresh capture",
    async (event) => {
      const activeSignals: AbortSignal[] = []
      const active = {
        open: vi.fn<GamePreviewProvider["open"]>((_selection, signal) => {
          activeSignals.push(signal)

          return new Promise((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(abortReasonAsError(signal)),
              {
                once: true,
              },
            )
          })
        }),
      }
      const queued = {
        open: vi.fn<GamePreviewProvider["open"]>(() =>
          Promise.resolve(unavailable),
        ),
      }
      const caller = new AbortController()
      const first = captureGamePoster(request(active), caller.signal)
      const second = captureGamePoster(request(queued), caller.signal)
      const cancelled = Promise.all([
        expect(first).rejects.toMatchObject({ name: "AbortError" }),
        expect(second).rejects.toMatchObject({ name: "AbortError" }),
      ])
      await vi.waitFor(() => expect(active.open).toHaveBeenCalledOnce())

      window.dispatchEvent(new Event(event))
      await cancelled

      expect(activeSignals[0]?.aborted).toBe(true)
      expect(caller.signal.aborted).toBe(false)
      expect(queued.open).not.toHaveBeenCalled()

      const fresh = {
        open: vi.fn<GamePreviewProvider["open"]>(() =>
          Promise.resolve(unavailable),
        ),
      }
      await expect(
        captureGamePoster(request(fresh), caller.signal),
      ).resolves.toBeNull()
      expect(fresh.open).toHaveBeenCalledOnce()
    },
  )

  it("keeps an aborted unavailable provider from resolving into a fallback", async () => {
    let finish: (value: typeof unavailable) => void = () => {
      throw new Error("Provider has not started")
    }
    const provider = {
      open: vi.fn<GamePreviewProvider["open"]>(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      ),
    }
    const result = captureGamePoster(
      request(provider),
      new AbortController().signal,
    )
    const cancelled = expect(result).rejects.toMatchObject({
      name: "AbortError",
    })
    await vi.waitFor(() => expect(provider.open).toHaveBeenCalledOnce())
    window.dispatchEvent(new Event("beforeunload"))
    finish(unavailable)
    await cancelled
  })

  it("disposes a ready session that arrives after departure without mounting it", async () => {
    let finish: (
      value: Extract<
        Awaited<ReturnType<GamePreviewProvider["open"]>>,
        { status: "ready" }
      >,
    ) => void = () => {
      throw new Error("Provider has not started")
    }
    const provider = {
      open: vi.fn<GamePreviewProvider["open"]>(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      ),
    }
    const host = {
      style: { cssText: "" },
      setAttribute: vi.fn(),
      remove: vi.fn(),
    }
    const append = vi.fn()
    vi.stubGlobal("document", {
      createElement: vi.fn(() => host),
      body: { append },
    })
    const dispose = vi.fn()
    const mount = vi.fn()
    const result = captureGamePoster(
      request(provider),
      new AbortController().signal,
    )
    const cancelled = expect(result).rejects.toMatchObject({
      name: "AbortError",
    })
    await vi.waitFor(() => expect(provider.open).toHaveBeenCalledOnce())
    window.dispatchEvent(new Event("pagehide"))
    finish({
      status: "ready",
      session: { dispose, mount } as unknown as GamePreviewSession,
    })
    await cancelled
    expect(dispose).toHaveBeenCalledOnce()
    expect(host.remove).toHaveBeenCalledOnce()
    expect(mount).not.toHaveBeenCalled()
    expect(append).not.toHaveBeenCalled()
  })

  it("preserves caller cancellation and removes completed lifecycle listeners", async () => {
    const remove = vi.spyOn(window, "removeEventListener")
    const caller = new AbortController()
    const provider = {
      open: vi.fn<GamePreviewProvider["open"]>(() =>
        Promise.resolve(unavailable),
      ),
    }
    caller.abort()
    await expect(
      captureGamePoster(request(provider), caller.signal),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(provider.open).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledWith("beforeunload", expect.any(Function))
    expect(remove).toHaveBeenCalledWith("pagehide", expect.any(Function))
  })
})
