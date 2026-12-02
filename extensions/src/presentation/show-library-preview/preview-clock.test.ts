import { afterEach, describe, expect, it, vi } from "vitest"
import { TadazzV4Motion } from "../tadazz-v4/motion"
import {
  previewCountdownRemainingMs,
  previewVotingDeadline,
} from "./preview-clock"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("Studio preview countdown projection", () => {
  it("shows the authored duration at elapsed zero, including an unstarted frame", () => {
    expect(
      previewCountdownRemainingMs({ elapsedMs: 0, deadlineMs: 30000 }, 30),
    ).toBe(30000)
    expect(
      previewCountdownRemainingMs({ elapsedMs: 0, deadlineMs: null }, 30),
    ).toBe(30000)
  })

  it("derives the frozen remainder and preserves an expired zero", () => {
    expect(
      previewCountdownRemainingMs({ elapsedMs: 7250, deadlineMs: 30000 }, 30),
    ).toBe(22750)
    expect(
      previewCountdownRemainingMs({ elapsedMs: 31000, deadlineMs: 30000 }, 30),
    ).toBe(0)
  })

  it("keeps the reading lead-in outside the displayed voting duration", () => {
    expect(
      previewCountdownRemainingMs({ elapsedMs: 0, deadlineMs: 35000 }, 30),
    ).toBe(30000)
    expect(
      previewCountdownRemainingMs({ elapsedMs: 15000, deadlineMs: 35000 }, 30),
    ).toBe(20000)
  })

  it("retains untimed questions without inventing a zero countdown", () => {
    for (const seconds of [null, 0, -1]) {
      expect(
        previewCountdownRemainingMs(
          { elapsedMs: 0, deadlineMs: null },
          seconds,
        ),
      ).toBeUndefined()
    }
  })

  it("uses the same existing relative clock to re-anchor running playback", () => {
    const clock = { elapsedMs: 7250, deadlineMs: 30000 }
    expect(previewVotingDeadline(clock, 100000)).toEqual({
      remainingMs: 22750,
      wallDeadlineMs: 122750,
    })
    expect(previewCountdownRemainingMs(clock, 30)).toBe(22750)
  })
})

function nativeCountdown(seconds = 30, clockFormat = false) {
  let now = 1000
  let duration = seconds * 1000
  let currentTime = 0
  let state: AnimationPlayState = "running"
  let frame: FrameRequestCallback | undefined = undefined
  let complete: () => void = () => undefined
  const finished = new Promise<void>((resolve) => {
    complete = resolve
  })
  const animation = {
    finished,
    effect: {
      getTiming: () => ({ iterations: 1 }),
      getComputedTiming: () => ({ progress: currentTime / duration }),
      updateTiming: (timing: OptionalEffectTiming) => {
        if (typeof timing.duration === "number") {
          ;({ duration } = timing)
        }
      },
    },
    get currentTime() {
      return currentTime
    },
    set currentTime(value: number) {
      currentTime = value
    },
    get playState() {
      return state
    },
    pause() {
      state = "paused"
    },
    play() {
      state = "running"
    },
    finish() {
      currentTime = duration
      state = "finished"
      complete()
    },
    cancel() {
      state = "idle"
      complete()
    },
  }
  const value = {
    textContent: "",
    classList: { add: vi.fn(), toggle: vi.fn() },
    closest: (selector: string) =>
      clockFormat && selector === '[data-clock-format="mm:ss"]' ? {} : null,
  }
  const ring = { style: {}, animate: vi.fn(() => animation) }
  const root = {
    querySelector: (selector: string) => {
      if (selector === ".countdown-ring .timer-progress") {
        return ring
      }

      return selector === ".countdown-value" ? value : null
    },
    querySelectorAll: () => [],
    getAnimations: () => [animation],
  } as unknown as HTMLElement
  vi.spyOn(Date, "now").mockImplementation(() => now)
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback

    return 1
  })
  vi.stubGlobal("cancelAnimationFrame", () => {
    frame = undefined
  })
  const motion = new TadazzV4Motion(root, { reducedMotion: true })
  void motion.play("countdown", {
    seconds,
    deadlineMs: now + seconds * 1000,
    cardsAlreadyOnStage: true,
  })

  return {
    motion,
    value,
    ring,
    advance(milliseconds: number) {
      now += milliseconds

      if (state === "running") {
        currentTime += milliseconds
      }

      frame?.(now)
    },
    wallNow: () => now,
  }
}

describe("Studio snapshot with the native countdown motion", () => {
  it("holds 30 through paused reconstruction and same-question patches", () => {
    const native = nativeCountdown()
    const clock = { elapsedMs: 0, deadlineMs: 30000 }

    try {
      native.motion.pause(previewCountdownRemainingMs(clock, 30))
      expect(native.value.textContent).toBe("30")
      native.advance(5000)
      native.motion.syncCountdown({ deadlineMs: native.wallNow() + 30000 })
      native.motion.pause(previewCountdownRemainingMs(clock, 30))
      native.advance(5000)
      expect(native.value.textContent).toBe("30")
      expect(native.ring.animate).toHaveBeenCalledTimes(1)
    } finally {
      native.motion.dispose()
    }
  })

  it("seeks a frozen remainder and resumes the existing native clock", () => {
    const native = nativeCountdown()
    const clock = { elapsedMs: 7250, deadlineMs: 30000 }

    try {
      native.motion.pause(previewCountdownRemainingMs(clock, 30))
      expect(native.value.textContent).toBe("23")
      native.advance(10000)
      expect(native.value.textContent).toBe("23")
      native.motion.resume()
      native.motion.syncCountdown({
        deadlineMs: previewVotingDeadline(clock, native.wallNow())
          ?.wallDeadlineMs,
      })
      native.advance(1000)
      expect(native.value.textContent).toBe("22")
      expect(native.ring.animate).toHaveBeenCalledTimes(1)
    } finally {
      native.motion.dispose()
    }
  })

  it("documents why finishing a paused preview destroys its visible duration", async () => {
    const native = nativeCountdown()

    try {
      native.motion.pause(30000)
      expect(native.value.textContent).toBe("30")
      native.motion.finishAll()
      await Promise.resolve()
      native.motion.syncCountdown({ deadlineMs: native.wallNow() + 30000 })
      native.motion.pause()
      expect(native.value.textContent).toBe("00")
    } finally {
      native.motion.dispose()
    }
  })
})

describe("readable stopwatch with the shared native clock", () => {
  it("crosses the minute boundary and holds the same paused remainder", () => {
    const native = nativeCountdown(65, true)

    try {
      expect(native.value.textContent).toBe("01:05")
      native.advance(6000)
      expect(native.value.textContent).toBe("00:59")
      native.motion.pause(42000)
      native.advance(10000)
      expect(native.value.textContent).toBe("00:42")
      native.motion.resume()
      native.advance(1000)
      expect(native.value.textContent).toBe("00:41")
      expect(native.ring.animate).toHaveBeenCalledTimes(1)
    } finally {
      native.motion.dispose()
    }
  })

  it("settles the minute-second display to zero without a second timer", async () => {
    const native = nativeCountdown(65, true)

    try {
      native.motion.finishAll()
      await Promise.resolve()
      expect(native.value.textContent).toBe("00:00")
      expect(native.ring.animate).toHaveBeenCalledTimes(1)
    } finally {
      native.motion.dispose()
    }
  })
})
