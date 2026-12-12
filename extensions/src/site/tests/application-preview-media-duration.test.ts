import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { normalizeApplicationPreviewDraft } from "../../core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../core/show-library/application-preview-resolve"
import { authoredFixture } from "../../core/show-library/preview-fixtures"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import { createApplicationPreviewSession } from "../components/game-preview/application-session"
import type { GamePreviewSession } from "../components/game-preview/contracts"

const sessions: GamePreviewSession[] = []
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
  })
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }))
})
afterEach(() => {
  for (const session of sessions.splice(0)) {
    session.dispose()
  }
  vi.clearAllTimers()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fixture({
  durationMs = 49_016,
  mediaType = "video",
  kind = "media",
  advance = "manual",
  loop = false,
  fullPlayback = true,
  published = false,
}: {
  durationMs?: number
  mediaType?: "video" | "audio"
  kind?: "media" | "opening" | "closing"
  advance?: "manual" | "auto" | "onMediaEnd"
  loop?: boolean
  fullPlayback?: boolean
  published?: boolean
} = {}) {
  const authored = authoredFixture(4, 1)
  const source = published
    ? {
        kind: "published-demo" as const,
        catalogueId: "media-fixture",
        immutableRevision: "a".repeat(64),
      }
    : {
        kind: "account-owned" as const,
        quizId: "media-fixture",
        immutableRevision: "a".repeat(64),
      }
  const mediaUrl =
    mediaType === "video" ? "/media/fixture.mp4" : "/media/fixture.mp3"
  const draft = normalizeApplicationPreviewDraft(
    {
      source,
      show: {
        ...authored,
        cards: [
          {
            key: "clip",
            kind,
            title: "Clip",
            mediaUrl,
            mediaType,
            durationMs,
            advance,
            loop,
          },
          ...authored.cards,
        ],
      },
      assets: [{ url: mediaUrl, sha256: "b".repeat(64), bytes: 100 }],
    },
    { locale: "en", reducedMotion: false, role: "spectator" },
  )
  const media = Object.assign(new EventTarget(), {
    currentTime: 0,
    duration: durationMs / 1000,
    ended: false,
    loop,
    paused: false,
    error: null,
    seekable: { length: 0 },
  })
  const background = Object.assign(new EventTarget(), {
    currentTime: 1,
    duration: 1,
    ended: true,
    loop: false,
    paused: true,
    error: null,
    seekable: { length: 0 },
  })
  let current = 0
  let available = true
  const frames: ApplicationPreviewFrame[] = []
  const session = createApplicationPreviewSession({
    source: draft.source,
    fullPlayback,
    show: draft.show,
    plan: resolveApplicationPreviewPlan(draft),
    preferences: { locale: "en", reducedMotion: false },
    revalidate: () => Promise.resolve(),
    authorizeMedia: () => Promise.resolve([]),
    runtime: {
      mount: () => ({
        update: (frame) => {
          current = frame.chapterIndex
          frames.push(frame)

          return Promise.resolve()
        },
        mediaElement: (foreground?: boolean) => {
          if (current !== 0) {
            return null
          }

          if (foreground) {
            return (available
              ? media
              : null) as unknown as HTMLMediaElement | null
          }

          return background as unknown as HTMLMediaElement | null
        },
        dispose: () => undefined,
      }),
      dispose: () => undefined,
    },
  })
  sessions.push(session)

  return {
    session,
    media,
    frames,
    setAvailable: (value: boolean) => {
      available = value
    },
  }
}

async function start(session: GamePreviewSession) {
  await session.mount({} as HTMLElement, { muted: true })
  await session.play()
}

describe("shared foreground media rehearsal timing", () => {
  it.each([9_600, 49_016])(
    "plays an authored manual %sms clip through its actual end, not the five-second fallback",
    async (durationMs) => {
      const { session, media } = fixture({ durationMs })
      await start(session)
      media.currentTime = 5
      await vi.advanceTimersByTimeAsync(5_000)
      expect(session.snapshot().chapterId).toBe("clip:media")
      media.currentTime = durationMs / 1000 - 0.1
      await vi.advanceTimersByTimeAsync(1_000)
      expect(session.snapshot().chapterId).toBe("clip:media")
      media.currentTime = durationMs / 1000
      media.ended = true
      await vi.advanceTimersByTimeAsync(100)
      expect(session.snapshot().chapterId).toBe("question-1:question")
    },
  )

  it("does not consume media time before foreground metadata or during a buffer stall", async () => {
    const { session, media, frames, setAvailable } = fixture()
    setAvailable(false)
    await start(session)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(session.snapshot().chapterId).toBe("clip:media")
    setAvailable(true)
    media.currentTime = 0.3
    await vi.advanceTimersByTimeAsync(100)
    media.currentTime = 0.4
    await vi.advanceTimersByTimeAsync(8_000)
    expect(session.snapshot().chapterId).toBe("clip:media")
    expect(frames.at(-1)?.clock.elapsedMs).toBeLessThan(600)
  })

  it.each(["opening", "media", "closing"] as const)(
    "honors a manually controlled %s until explicit navigation",
    async (kind) => {
      const { session, media } = fixture({ kind, fullPlayback: false })
      await start(session)
      media.ended = true
      media.currentTime = media.duration
      await vi.advanceTimersByTimeAsync(20_000)
      expect(session.snapshot().chapterId).toBe(`clip:${kind}`)
      expect(session.snapshot().clock).toMatchObject({
        paused: true,
        elapsedMs: 49_016,
      })
      await session.seekChapter(
        "question-1:question",
        new AbortController().signal,
      )
      expect(session.snapshot().chapterId).toBe("question-1:question")
    },
  )

  it("waits for foreground audio onMediaEnd, not a completed background", async () => {
    const { session, media } = fixture({
      mediaType: "audio",
      advance: "onMediaEnd",
      fullPlayback: false,
    })
    await start(session)
    media.currentTime = 10
    await vi.advanceTimersByTimeAsync(10_000)
    expect(session.snapshot().chapterId).toBe("clip:media")
    media.currentTime = media.duration
    media.ended = true
    await vi.advanceTimersByTimeAsync(100)
    expect(session.snapshot().chapterId).toBe("question-1:question")
  })

  it("pauses without consuming clip time and resumes the same position", async () => {
    const { session, media } = fixture()
    await start(session)
    media.currentTime = 2
    await vi.advanceTimersByTimeAsync(100)
    await session.pause()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(session.snapshot().clock).toMatchObject({
      paused: true,
      elapsedMs: 2_000,
    })
    await session.play()
    media.currentTime = 2.1
    await vi.advanceTimersByTimeAsync(100)
    expect(session.snapshot().chapterId).toBe("clip:media")
    expect(session.snapshot().clock.elapsedMs).toBeGreaterThanOrEqual(2_100)
  })

  it("reports missing media instead of silently advancing or hanging", async () => {
    const { session, setAvailable } = fixture()
    setAvailable(false)
    await start(session)
    await vi.advanceTimersByTimeAsync(29_900)
    expect(session.snapshot().chapterId).toBe("clip:media")
    await vi.advanceTimersByTimeAsync(100)
    expect(() => session.snapshot()).toThrow("Preview disposed")
    expect(vi.getTimerCount()).toBe(0)
  })

  it("preserves explicit fixed-time auto advance", async () => {
    const { session } = fixture({ advance: "auto", durationMs: 9_600 })
    await start(session)
    await vi.advanceTimersByTimeAsync(9_500)
    expect(session.snapshot().chapterId).toBe("clip:media")
    await vi.advanceTimersByTimeAsync(100)
    expect(session.snapshot().chapterId).toBe("question-1:question")
  })

  it("keeps a looping manual clip in full rehearsal for its authored duration", async () => {
    const { session } = fixture({ loop: true, durationMs: 9_600 })
    await start(session)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(session.snapshot().chapterId).toBe("clip:media")
    await vi.advanceTimersByTimeAsync(4_600)
    expect(session.snapshot().chapterId).toBe("question-1:question")
  })
})
