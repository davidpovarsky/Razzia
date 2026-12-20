import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  PLATFORM_CURTAIN_DURATION_MS,
  PLATFORM_OPENING_DURATION_MS,
  PLATFORM_PREVIEW_LOBBY_MS,
} from "../../core/platform-opening"
import { normalizeApplicationPreviewDraft } from "../../core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../core/show-library/application-preview-resolve"
import { authoredFixture } from "../../core/show-library/preview-fixtures"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import { createApplicationPreviewSession } from "../components/game-preview/application-session"
import { setPreviewSound } from "../components/game-preview/quick-preview"
import { demoPlaybackDuration } from "../components/game-preview/demo-playback"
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

function fixture(
  published = true,
  fullPlayback = false,
  platformOpening = false,
) {
  const authored = authoredFixture(4, 2)
  const source = published
    ? {
        kind: "published-demo",
        catalogueId: "autoplay-fixture",
        immutableRevision: "a".repeat(64),
      }
    : {
        kind: "account-owned",
        quizId: "autoplay-fixture",
        immutableRevision: "a".repeat(64),
      }
  const draft = normalizeApplicationPreviewDraft(
    {
      source,
      show: {
        ...authored,
        cards: [
          {
            key: "intro",
            kind: "transition",
            durationMs: 500,
            advance: "manual",
          },
          ...authored.cards,
        ],
      },
      assets: [],
    },
    { locale: "en", reducedMotion: false, role: "spectator" },
  )
  const frames: ApplicationPreviewFrame[] = []
  const session = createApplicationPreviewSession({
    source: draft.source,
    fullPlayback,
    platformOpening,
    show: draft.show,
    plan: resolveApplicationPreviewPlan(draft),
    preferences: { locale: "en", reducedMotion: false },
    revalidate: () => Promise.resolve(),
    authorizeMedia: () => Promise.resolve([]),
    runtime: {
      mount: () => ({
        update: (frame) => {
          frames.push(frame)

          return Promise.resolve()
        },
        mediaElement: () => null,
        dispose: () => undefined,
      }),
      dispose: () => undefined,
    },
  })
  sessions.push(session)
  const phase = () =>
    session.chapters.find(
      (chapter) => chapter.id === session.snapshot().chapterId,
    )?.phase

  return { session, frames, phase }
}

describe("published gallery playback through presenter-controlled milestones", () => {
  it("starts a whole-show preview with the product ident, then the themed lobby and actual first authored card", async () => {
    const { session, frames } = fixture(true, false, true)
    await session.mount({} as HTMLElement, { muted: true })
    expect(frames.at(-1)?.platformOpening).toBeUndefined()
    await session.play()
    expect(frames.at(-1)?.platformOpening).toBe("active")

    await vi.advanceTimersByTimeAsync(1200)
    await session.pause()
    const paused = session.snapshot().clock.elapsedMs
    await vi.advanceTimersByTimeAsync(5000)
    expect(session.snapshot().clock.elapsedMs).toBe(paused)
    expect(frames.at(-1)?.platformOpening).toBe("active")
    await session.play()
    await vi.advanceTimersByTimeAsync(
      PLATFORM_OPENING_DURATION_MS - paused + 100,
    )
    expect(frames.at(-1)?.platformOpening).toBeUndefined()
    expect(frames.at(-1)?.stagePhase).toBe("lobby")
    await vi.advanceTimersByTimeAsync(PLATFORM_PREVIEW_LOBBY_MS)
    expect(frames.at(-1)?.stagePhase).toBeUndefined()
    expect(session.snapshot().chapterId).toBe("intro:transition")

    await session.seekChapter("question-2:voting", new AbortController().signal)
    await session.play()
    expect(frames.at(-1)?.platformOpening).toBeUndefined()
    expect(session.snapshot().chapterId).toBe("question-2:voting")
    expect(
      session.chapters.some((chapter) => chapter.phase === "platformOpening"),
    ).toBe(false)
  })

  it("keeps direct chapter and lobby previews out of the opening prelude", async () => {
    const signal = new AbortController().signal
    const { session, frames } = fixture(false, true, true)
    await session.mount({} as HTMLElement, { muted: true })
    await session.seekChapter("question-1:question", signal)
    await session.play()
    expect(frames.at(-1)?.platformOpening).toBeUndefined()

    await session.previewLobby?.(signal)
    expect(frames.at(-1)?.stagePhase).toBe("lobby")
    expect(frames.at(-1)?.platformOpening).toBeUndefined()
  })

  it("plays a manual intro, both questions, their timers and results to the end with one start", async () => {
    const { session, frames, phase } = fixture()
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(phase()).toBe("transition")
    await vi.advanceTimersByTimeAsync(1)
    expect(phase()).toBe("question")
    await vi.advanceTimersByTimeAsync(2_000)
    expect(phase()).toBe("voting")
    await vi.advanceTimersByTimeAsync(20_000)
    expect(phase()).toBe("results")
    await vi.advanceTimersByTimeAsync(5_000)
    expect(session.snapshot().chapterId).toBe("question-2:question")
    await vi.advanceTimersByTimeAsync(27_000 + PLATFORM_CURTAIN_DURATION_MS)
    expect(session.snapshot()).toMatchObject({
      ended: true,
      clock: { paused: true },
    })
    expect(
      new Set(frames.map((frame) => session.chapters[frame.chapterIndex].id)),
    ).toEqual(
      new Set([
        "intro:transition",
        "question-1:question",
        "question-1:voting",
        "question-1:results",
        "question-2:question",
        "question-2:voting",
        "question-2:results",
      ]),
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([true, false])(
    "jumps to the held branded screen and can leave or replay it (published=%s)",
    async (published) => {
      const { session, frames } = fixture(published, true)
      const signal = new AbortController().signal
      await session.mount({} as HTMLElement, { muted: true })
      await session.play(signal)
      await session.seekChapter("tadazz:platformClosing", signal)
      expect(session.snapshot()).toMatchObject({
        chapterId: "tadazz:platformClosing",
        ended: true,
        clock: { paused: true, elapsedMs: PLATFORM_CURTAIN_DURATION_MS },
      })
      expect(frames.at(-1)?.platformClosing).toBe("active")
      expect(vi.getTimerCount()).toBe(0)
      await session.seekChapter("question-1:results", signal)
      expect(frames.at(-1)?.platformClosing).toBeUndefined()
      expect(session.snapshot().chapterId).toBe("question-1:results")
      await session.replay(signal)
      expect(session.snapshot().chapterId).toBe("intro:transition")
    },
  )

  it.each([true, false])(
    "keeps the complete result reveal before automatic advance (published=%s)",
    async (published) => {
      const { session } = fixture(published, true)
      const { signal } = new AbortController()
      await session.mount({} as HTMLElement, { muted: true })
      await session.seekChapter("question-1:results", signal)
      await session.play()
      await vi.advanceTimersByTimeAsync(2_999)
      expect(session.snapshot().chapterId).toBe("question-1:results")
      await vi.advanceTimersByTimeAsync(2_000)
      expect(session.snapshot().chapterId).toBe("question-1:results")
      await vi.advanceTimersByTimeAsync(1)
      expect(session.snapshot().chapterId).toBe("question-2:question")
    },
  )

  it("preserves authored manual timing for an account-owned editor preview", async () => {
    const { session, phase } = fixture(false)
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(phase()).toBe("transition")
    await session.seekChapter(
      "question-1:question",
      new AbortController().signal,
    )
    await session.play()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(phase()).toBe("results")
    expect(session.snapshot().ended).toBe(false)
  })

  it("rehearses every phase for an account-owned game without changing the source", async () => {
    const { session, frames, phase } = fixture(false, true)
    await session.mount({} as HTMLElement, { muted: true })
    await session.play()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(phase()).toBe("question")
    await vi.advanceTimersByTimeAsync(2_000)
    expect(phase()).toBe("answerCards")
    await vi.advanceTimersByTimeAsync(750)
    expect(phase()).toBe("voting")
    await vi.advanceTimersByTimeAsync(20_000)
    expect(phase()).toBe("voteLocked")
    await vi.advanceTimersByTimeAsync(750)
    expect(phase()).toBe("results")
    await vi.advanceTimersByTimeAsync(5_000)
    expect(session.snapshot().chapterId).toBe("question-2:question")
    await vi.advanceTimersByTimeAsync(28_500 + PLATFORM_CURTAIN_DURATION_MS)
    expect(session.snapshot()).toMatchObject({
      ended: true,
      clock: { paused: true },
    })
    expect(
      new Set(
        frames.map((frame) => session.chapters[frame.chapterIndex].phase),
      ),
    ).toEqual(
      new Set([
        "transition",
        "question",
        "answerCards",
        "voting",
        "voteLocked",
        "results",
      ]),
    )
  })

  it("pauses and resumes a result without consuming time while paused", async () => {
    const { session } = fixture()
    await session.mount({} as HTMLElement, { muted: true })
    await session.seekChapter(
      "question-1:results",
      new AbortController().signal,
    )
    await session.play()
    await vi.advanceTimersByTimeAsync(2_000)
    await session.pause()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(session.snapshot()).toMatchObject({
      chapterId: "question-1:results",
      clock: { elapsedMs: 2_000, paused: true },
    })
    await session.play()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(session.snapshot().chapterId).toBe("question-1:results")
    await vi.advanceTimersByTimeAsync(1)
    expect(session.snapshot().chapterId).toBe("question-2:question")
  })

  it("keeps a full editor rehearsal on the same question when its tab is hidden and automatically resumes", async () => {
    const { session } = fixture(false, true)
    await session.mount({} as HTMLElement, { muted: true })
    await session.seekChapter("question-1:voting", new AbortController().signal)
    await session.play()
    await vi.advanceTimersByTimeAsync(3000)
    const before = session.snapshot()
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(30000)
    expect(session.snapshot()).toMatchObject({
      chapterId: before.chapterId,
      clock: { elapsedMs: 3000, paused: true },
    })
    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(session.snapshot()).toMatchObject({
      chapterId: before.chapterId,
      clock: { elapsedMs: 4000, paused: false },
    })
    await session.pause()
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event("visibilitychange"))
    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(session.snapshot()).toMatchObject({
      chapterId: before.chapterId,
      clock: { elapsedMs: 4000, paused: true },
    })
  })

  it("holds a short automatic result for both phases without shortening authored dwell time", () => {
    for (const kind of ["published-demo", "account-owned"] as const) {
      expect(
        demoPlaybackDuration(
          { kind },
          {
            phase: "results",
            duration: { kind: "known", milliseconds: 1_000 },
          },
          { hasMedia: false, fullPlayback: true },
        ),
      ).toBe(5_000)
      expect(
        demoPlaybackDuration(
          { kind },
          {
            phase: "results",
            duration: { kind: "known", milliseconds: 10_000 },
          },
          { hasMedia: false, fullPlayback: true },
        ),
      ).toBe(10_000)
    }
    expect(
      demoPlaybackDuration(
        { kind: "account-owned" },
        { phase: "results", duration: { kind: "manual" } },
        { hasMedia: false, fullPlayback: undefined },
      ),
    ).toBeNull()
  })

  it("keeps authored video end and known durations authoritative", () => {
    const published = { kind: "published-demo" } as const
    expect(
      demoPlaybackDuration(
        published,
        { phase: "media", duration: { kind: "unknown" } },
        { hasMedia: true, fullPlayback: undefined },
      ),
    ).toBeNull()
    expect(
      demoPlaybackDuration(
        published,
        { phase: "media", duration: { kind: "unknown" } },
        { hasMedia: false, fullPlayback: undefined },
      ),
    ).toBe(5_000)
    expect(
      demoPlaybackDuration(
        published,
        { phase: "voting", duration: { kind: "known", milliseconds: 20_000 } },
        { hasMedia: false, fullPlayback: undefined },
      ),
    ).toBe(20_000)
    expect(
      demoPlaybackDuration(
        published,
        { phase: "voting", duration: { kind: "infinite" } },
        { hasMedia: false, fullPlayback: undefined },
      ),
    ).toBe(12_000)
  })
})

describe("preview audio context", () => {
  it.each([true, false])(
    "retains context through sound, role and replay changes (published=%s)",
    async (published) => {
      const { session, frames } = fixture(published, true)
      const { signal } = new AbortController()
      await session.mount({} as HTMLElement, { muted: true })
      expect(frames.at(-1)?.soundEnabled).toBe(false)
      await session.setSoundEnabled!(true, signal)

      if (published) {
        await expect(session.setRole!("manager", signal)).rejects.toThrow(
          "Preview role unavailable",
        )
      }

      if (!published) {
        await session.setRole!("manager", signal)
      }

      await session.play()
      await vi.advanceTimersByTimeAsync(1000)
      await session.pause()
      await session.replay(signal)
      await session.setSoundEnabled!(false, signal)
      expect(frames.length).toBeGreaterThan(4)
      expect(
        frames.every(
          (frame) =>
            frame.audioContext === (published ? "gallery-preview" : "gameplay"),
        ),
      ).toBe(true)
      expect(frames.at(-1)?.soundEnabled).toBe(false)
    },
  )
})

describe("deliberate sound gestures in the quick gallery tour", () => {
  it("cancels the next tour seek before enabling sound and plays the current chapter with its real timer", async () => {
    const { session, frames, phase } = fixture()
    const { signal } = new AbortController()
    await session.mount({} as HTMLElement, { muted: true })
    await session.seekChapter("question-2:question", signal)

    const quickSeek = vi.fn(() => {
      void session.seekChapter("question-2:results", signal)
    })
    const timer = setTimeout(quickSeek, 2500)
    const stopQuickTour = vi.fn(() => clearTimeout(timer))
    const setSound = session.setSoundEnabled!.bind(session)
    let releaseSound: () => void = () => undefined
    session.setSoundEnabled = async (enabled, soundSignal) => {
      await new Promise<void>((resolve) => {
        releaseSound = resolve
      })
      await setSound(enabled, soundSignal)
    }
    const enabling = setPreviewSound({
      session,
      enabled: true,
      signal,
      quickTour: true,
      stopQuickTour,
    })
    expect(stopQuickTour).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(3000)
    expect(quickSeek).not.toHaveBeenCalled()
    expect(session.snapshot()).toMatchObject({
      chapterId: "question-2:question",
      clock: { elapsedMs: 0, paused: true },
    })
    releaseSound()
    await enabling
    expect(frames.at(-1)).toMatchObject({
      soundEnabled: true,
      audioContext: "gallery-preview",
      clock: { elapsedMs: 0, paused: false },
    })
    expect(session.snapshot().chapterId).toBe("question-2:question")
    await vi.advanceTimersByTimeAsync(2000)
    expect(phase()).toBe("voting")
    await vi.advanceTimersByTimeAsync(19_999)
    expect(phase()).toBe("voting")
    await vi.advanceTimersByTimeAsync(1)
    expect(phase()).toBe("results")
  })

  it.each([true, false])(
    "keeps ordinary paused previews paused through mute and unmute (published=%s)",
    async (published) => {
      const { session, frames } = fixture(published)
      const { signal } = new AbortController()
      await session.mount({} as HTMLElement, { muted: true })
      await session.seekChapter("question-1:voting", signal)
      await session.play(signal)
      await vi.advanceTimersByTimeAsync(3470)
      await session.pause()
      const before = session.snapshot()
      const stopQuickTour = vi.fn()
      for (const enabled of [true, false, true]) {
        await setPreviewSound({
          session,
          enabled,
          signal,
          quickTour: false,
          stopQuickTour,
        })
        await vi.advanceTimersByTimeAsync(1000)
        expect(session.snapshot()).toEqual(before)
        expect(frames.at(-1)?.soundEnabled).toBe(enabled)
      }
      expect(stopQuickTour).not.toHaveBeenCalled()
    },
  )

  it("does not promote a muted tour or a hover playback", async () => {
    const { session, frames } = fixture()
    const { signal } = new AbortController()
    await session.mount({} as HTMLElement, { muted: true })
    const stopQuickTour = vi.fn()
    await setPreviewSound({
      session,
      enabled: false,
      signal,
      quickTour: true,
      stopQuickTour,
    })
    expect(session.snapshot().clock.paused).toBe(true)
    expect(frames.at(-1)?.soundEnabled).toBe(false)
    expect(stopQuickTour).not.toHaveBeenCalled()
    await session.play(signal)
    const before = session.snapshot()
    await setPreviewSound({
      session,
      enabled: false,
      signal,
      quickTour: false,
      stopQuickTour,
    })
    expect(session.snapshot()).toEqual(before)
    expect(frames.at(-1)?.soundEnabled).toBe(false)
    expect(stopQuickTour).not.toHaveBeenCalled()
  })
})
