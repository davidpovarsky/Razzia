import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { normalizeApplicationPreviewDraft } from "../../core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../core/show-library/application-preview-resolve"
import { authoredFixture } from "../../core/show-library/preview-fixtures"
import { createApplicationPreviewSession } from "../components/game-preview/application-session"
import { createPreviewRequestOwner } from "../components/game-preview/request-owner"
import type { GamePreviewSession } from "../components/game-preview/contracts"

const sessions: GamePreviewSession[] = []
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
  })
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }))
})
afterEach(async () => {
  for (const session of sessions.splice(0)) {
    await session.dispose()
  }
  vi.clearAllTimers()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fixture() {
  const draft = normalizeApplicationPreviewDraft(
    {
      source: {
        kind: "published-demo",
        catalogueId: "navigation-race",
        immutableRevision: "a".repeat(64),
      },
      show: authoredFixture(4, 2),
      assets: [],
    },
    { locale: "en", reducedMotion: false, role: "spectator" },
  )
  let heldValidation: (() => Promise<void>) | undefined = undefined
  let heldRender: (() => Promise<void>) | undefined = undefined
  let nativeUnavailable: (() => void) | undefined = undefined
  const session = createApplicationPreviewSession({
    source: draft.source,
    show: draft.show,
    plan: resolveApplicationPreviewPlan(draft),
    preferences: { locale: "en", reducedMotion: false },
    revalidate: () => {
      const held = heldValidation
      heldValidation = undefined

      return held?.() ?? Promise.resolve()
    },
    authorizeMedia: () => Promise.resolve([]),
    runtime: {
      mount: (_element, unavailable) => {
        nativeUnavailable = unavailable

        return {
          update: () => {
            const held = heldRender
            heldRender = undefined

            return held?.() ?? Promise.resolve()
          },
          mediaElement: () => null,
          dispose: () => undefined,
        }
      },
      dispose: () => undefined,
    },
  })
  sessions.push(session)
  const holdValidation = () => {
    const entered = Promise.withResolvers<undefined>()
    const released = Promise.withResolvers<undefined>()
    heldValidation = () => {
      entered.resolve(undefined)

      return released.promise
    }

    return {
      entered: entered.promise,
      release: () => released.resolve(undefined),
    }
  }

  const holdRender = () => {
    const entered = Promise.withResolvers<undefined>()
    const released = Promise.withResolvers<undefined>()
    heldRender = () => {
      entered.resolve(undefined)

      return released.promise
    }

    return {
      entered: entered.promise,
      reject: () => released.reject(new Error("superseded native frame")),
    }
  }

  return {
    session,
    holdValidation,
    holdRender,
    nativeFailure: () => nativeUnavailable?.(),
  }
}

describe("preview navigation cancellation", () => {
  it("keeps the latest Play running after End is superseded by Home and resolves late", async () => {
    const { session, holdValidation } = fixture()
    const requests = createPreviewRequestOwner()
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    const first = session.chapters[0].id
    const last = session.chapters.at(-1)!.id

    // A playing timeline seeks End and intends to resume after its async check.
    const endCheck = holdValidation()
    const end = requests.run(async (signal) => {
      await session.seekChapter(last, signal)
      await session.play(signal)
    })
    await endCheck.entered

    // Home supersedes End, then the user explicitly presses Play.
    await requests.run((signal) => session.seekChapter(first, signal))
    expect(session.snapshot()).toMatchObject({
      chapterId: first,
      clock: { paused: true },
    })
    const playCheck = holdValidation()
    const play = requests.run(async (signal) => {
      await session.play(signal)
    })
    await playCheck.entered
    endCheck.release()
    expect((await end).status).toBe("superseded")
    playCheck.release()
    expect((await play).status).toBe("completed")
    expect(session.snapshot()).toMatchObject({
      chapterId: first,
      ended: false,
      clock: { paused: false },
    })
    await vi.advanceTimersByTimeAsync(250)
    expect(session.snapshot().clock.elapsedMs).toBe(250)
    requests.dispose()
  })

  it("does not destroy the new chapter when an older timer frame rejects", async () => {
    const { session, holdRender } = fixture()
    const { signal } = new AbortController()
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    const oldFrame = holdRender()
    await vi.advanceTimersByTimeAsync(100)
    await oldFrame.entered

    const last = session.chapters.at(-1)!.id
    await session.seekChapter(last, signal)
    oldFrame.reject()
    await vi.advanceTimersByTimeAsync(0)

    expect(session.snapshot()).toMatchObject({
      chapterId: last,
      clock: { paused: true },
    })
    await session.play()
    expect(session.snapshot().clock.paused).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
  })

  it("ignores a queued native failure superseded by navigation", async () => {
    const { session, nativeFailure } = fixture()
    await session.mount({} as HTMLElement, { muted: true })
    const last = session.chapters.at(-1)!.id
    nativeFailure()
    await session.seekChapter(last, new AbortController().signal)
    expect(session.snapshot().chapterId).toBe(last)
  })

  it("still fails closed when a current timer frame rejects", async () => {
    const { session, holdRender } = fixture()
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    const frame = holdRender()
    await vi.advanceTimersByTimeAsync(100)
    await frame.entered
    frame.reject()
    await vi.advanceTimersByTimeAsync(0)
    expect(() => session.snapshot()).toThrow("Preview disposed")
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(["play", "replay", "seekChapter"] as const)(
    "an already-cancelled %s cannot pause or invalidate active playback",
    async (operation) => {
      const { session } = fixture()
      await session.mount({} as HTMLElement, { muted: true })
      await session.play()
      const first = session.snapshot().chapterId
      const cancelled = AbortSignal.abort()
      const rejected =
        operation === "seekChapter"
          ? session.seekChapter(session.chapters.at(-1)!.id, cancelled)
          : session[operation](cancelled)
      await expect(rejected).rejects.toMatchObject({ name: "AbortError" })
      await vi.advanceTimersByTimeAsync(250)
      expect(session.snapshot()).toMatchObject({
        chapterId: first,
        ended: false,
        clock: { paused: false, elapsedMs: 250 },
      })
      expect(vi.getTimerCount()).toBe(1)
    },
  )
})
