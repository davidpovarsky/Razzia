import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { captureGamePoster } from "./capture-poster"
import type { GamePreviewProvider, GamePreviewSession } from "./contracts"

const { rasterizePreview } = vi.hoisted(() => ({
  rasterizePreview: vi.fn<() => Promise<Blob>>(),
}))
vi.mock("../../../presentation/package-runtime/capture-raster", () => ({
  rasterizePreview,
}))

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

function readyPoster() {
  const frame = {}
  const host = {
    style: { cssText: "" },
    setAttribute: vi.fn(),
    remove: vi.fn(),
    shadowRoot: { querySelector: vi.fn(() => frame) },
  }
  vi.stubGlobal("document", {
    createElement: vi.fn(() => host),
    body: { append: vi.fn() },
  })
  const mount = vi.fn<GamePreviewSession["mount"]>(() => Promise.resolve())
  const dispose = vi.fn<GamePreviewSession["dispose"]>()
  const seekChapter = vi.fn<GamePreviewSession["seekChapter"]>(() =>
    Promise.resolve(),
  )
  const session = {
    source: {
      kind: "account-owned",
      quizId: "poster-fixture",
      immutableRevision: "1",
    },
    plan: {
      resolution: { kind: "exact" },
      capabilities: { seek: "deterministic" },
    },
    coverage: "full-show",
    chapters: [{ id: "voting", phase: "voting", seek: "chapter-only" }],
    mount,
    dispose,
    seekChapter,
  } as unknown as GamePreviewSession
  const provider = {
    open: vi.fn<GamePreviewProvider["open"]>(() =>
      Promise.resolve({ status: "ready", session }),
    ),
  }

  return { provider, mount, dispose, seekChapter, host, frame, session }
}

beforeEach(() => {
  rasterizePreview.mockReset()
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

  it.each(["beforeunload", "pagehide", "caller"])(
    "disposes a pending mount immediately on %s before readiness settles",
    async (event) => {
      const { provider, mount, dispose, seekChapter, host } = readyPoster()
      const pending = Promise.withResolvers<undefined>()
      mount.mockReturnValue(pending.promise)
      dispose.mockImplementation(() => pending.resolve(undefined))
      const remove = vi.spyOn(window, "removeEventListener")
      const caller = new AbortController()
      const result = captureGamePoster(request(provider), caller.signal)
      const cancelled = expect(result).rejects.toMatchObject({
        name: "AbortError",
      })
      await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce())

      if (event === "caller") {
        caller.abort()
      } else {
        window.dispatchEvent(new Event(event))
      }

      try {
        expect(dispose).toHaveBeenCalledOnce()
      } finally {
        // A failing implementation must still release the shared poster queue.
        pending.resolve(undefined)
        await cancelled
      }

      expect(dispose).toHaveBeenCalledOnce()
      expect(host.remove).toHaveBeenCalledOnce()
      expect(seekChapter).not.toHaveBeenCalled()
      expect(rasterizePreview).not.toHaveBeenCalled()
      expect(remove).toHaveBeenCalledWith("beforeunload", expect.any(Function))
      expect(remove).toHaveBeenCalledWith("pagehide", expect.any(Function))
    },
  )

  it.each(["synchronous", "asynchronous"])(
    "observes %s disposal failure during pending mount cancellation",
    async (mode) => {
      const { provider, mount, dispose, seekChapter, host } = readyPoster()
      const pending = Promise.withResolvers<undefined>()
      const failure = new Error("Poster teardown failed")
      mount.mockReturnValue(pending.promise)
      dispose.mockImplementation(() => {
        pending.resolve(undefined)

        if (mode === "synchronous") {
          throw failure
        }

        return Promise.reject(failure)
      })
      const caller = new AbortController()
      const result = captureGamePoster(request(provider), caller.signal)
      const failed = expect(result).rejects.toBe(failure)
      await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce())

      expect(() => caller.abort()).not.toThrow()
      await failed

      expect(dispose).toHaveBeenCalledOnce()
      expect(host.remove).toHaveBeenCalledOnce()
      expect(seekChapter).not.toHaveBeenCalled()
      expect(rasterizePreview).not.toHaveBeenCalled()
    },
  )

  it("captures a ready frame and disposes it once without retaining departure listeners", async () => {
    const { provider, mount, dispose, seekChapter, host, frame } = readyPoster()
    const image = new Blob(["poster"], { type: "image/webp" })
    rasterizePreview.mockResolvedValue(image)
    const caller = new AbortController()
    const remove = vi.spyOn(window, "removeEventListener")

    await expect(
      captureGamePoster(request(provider), caller.signal),
    ).resolves.toBe(image)

    expect(mount).toHaveBeenCalledWith(host, { muted: true })
    expect(seekChapter).toHaveBeenCalledWith("voting", expect.any(AbortSignal))
    expect(rasterizePreview).toHaveBeenCalledWith(
      frame,
      expect.objectContaining({ type: "image/webp" }),
      expect.any(AbortSignal),
    )
    expect(dispose).toHaveBeenCalledOnce()
    expect(host.remove).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledWith("beforeunload", expect.any(Function))
    expect(remove).toHaveBeenCalledWith("pagehide", expect.any(Function))

    caller.abort()
    window.dispatchEvent(new Event("pagehide"))
    expect(dispose).toHaveBeenCalledOnce()
    expect(host.remove).toHaveBeenCalledOnce()
  })

  it("uses the original renderer's composed poster without cloning a foreign document", async () => {
    const { provider, session, dispose, host } = readyPoster()
    const image = new Blob(["composed-theme-and-media"], { type: "image/webp" })
    const capture = vi.fn(() => Promise.resolve(image))
    session.capturePoster = capture

    await expect(
      captureGamePoster(request(provider), new AbortController().signal),
    ).resolves.toBe(image)

    expect(capture).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(rasterizePreview).not.toHaveBeenCalled()
    expect(dispose).toHaveBeenCalledOnce()
    expect(host.remove).toHaveBeenCalledOnce()
  })
})
