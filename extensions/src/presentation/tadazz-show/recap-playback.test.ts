import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createRecapPager,
  recapPageAt,
  type RecapPlayback,
} from "./recap-playback"
import {
  collapseForResume,
  planTransition,
  showSceneTransitionIdentity,
} from "./show-director"
import type { ShowScene } from "./presentation-scene"

const playback = (patch: Partial<RecapPlayback> = {}): RecapPlayback => ({
  key: "recap:1",
  durationMs: 8000,
  elapsedMs: 0,
  ...patch,
})
const fakeClock = () => {
  vi.useFakeTimers()
  vi.setSystemTime(10000)
}
afterEach(() => vi.useRealTimers())

describe("recap page lifetime", () => {
  it("shows the second page before the existing 8s scene ends and holds the last page", () => {
    fakeClock()
    const changed = vi.fn()
    const pager = createRecapPager(playback(), 2, changed)
    expect(pager.page).toBe(0)
    vi.advanceTimersByTime(3999)
    expect(changed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(changed).toHaveBeenCalledExactlyOnceWith(1)
    vi.advanceTimersByTime(16000)
    expect(pager.page).toBe(1)
    expect(changed).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    pager.dispose()
  })

  it("fits every page within even a short authored lifetime", () => {
    expect([0, 167, 334, 499].map((t) => recapPageAt(t, 3, { durationMs: 500 }))).toEqual([
      0, 1, 2, 2,
    ])
  })

  it("freezes on pause, then resumes from the frozen elapsed time", () => {
    fakeClock()
    const changed = vi.fn()
    const pager = createRecapPager(playback(), 2, changed)
    vi.advanceTimersByTime(3000)
    pager.pause()
    vi.advanceTimersByTime(6000)
    expect(pager.page).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    pager.resume()
    vi.advanceTimersByTime(999)
    expect(changed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(pager.page).toBe(1)
    pager.dispose()
  })

  it("reconstructs a paused page 2 reconnect and uses the resumed server anchor", () => {
    fakeClock()
    const changed = vi.fn()
    const pager = createRecapPager(
      playback({ startedAt: 0, elapsedMs: 4500, paused: true }),
      2,
      changed,
    )
    expect(pager.page).toBe(1)
    vi.advanceTimersByTime(15000)
    expect(pager.page).toBe(1)
    expect(changed).not.toHaveBeenCalled()
    pager.update(
      playback({
        startedAt: Date.now() - 2000,
        elapsedMs: 2000,
        paused: false,
      }),
    )
    expect(pager.page).toBe(0)
    vi.advanceTimersByTime(1999)
    expect(pager.page).toBe(0)
    vi.advanceTimersByTime(1)
    expect(pager.page).toBe(1)
    pager.dispose()
  })

  it("patches controlled preview seeks without replay and rejects a different scene key", () => {
    fakeClock()
    const changed = vi.fn()
    const pager = createRecapPager(playback({ paused: true }), 2, changed)
    pager.update(playback({ elapsedMs: 4200, paused: true }))
    expect(pager.page).toBe(1)
    pager.update(playback({ key: "stale:0", elapsedMs: 0, paused: false }))
    expect(pager.page).toBe(1)
    pager.update(playback({ elapsedMs: 100, paused: true }))
    expect(pager.page).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(changed.mock.calls).toEqual([[1], [0]])
    pager.dispose()
  })

  it("cancels old page timers and resets a fresh recap after a phase change", () => {
    fakeClock()
    const changed = vi.fn()
    const old = createRecapPager(playback(), 2, changed)
    vi.advanceTimersByTime(2000)
    old.dispose()
    old.resume()
    old.update(playback({ elapsedMs: 7000 }))
    vi.advanceTimersByTime(10000)
    expect(changed).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    const next = createRecapPager(playback({ key: "recap:2" }), 2, changed)
    expect(next.page).toBe(0)
    vi.advanceTimersByTime(3999)
    expect(changed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(changed).toHaveBeenCalledExactlyOnceWith(1)
    next.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("cycles manual recaps while leaving automatic recaps on the final page", () => {
    fakeClock()
    const changed = vi.fn()
    const pager = createRecapPager(playback({ repeat: true }), 2, changed)
    vi.advanceTimersByTime(12000)
    expect(changed.mock.calls).toEqual([[1], [0], [1]])
    pager.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

function recapScene(preset = false): Extract<ShowScene, { kind: "scene" }> {
  return {
    kind: "scene",
    key: "seven-winners",
    startedAt: 10000,
    elapsedMs: 0,
    paused: false,
    scene: {
      kind: preset ? "animation" : "answerRecap",
      ...(preset ? { preset: "round-recap" } : {}),
      title: "Real round winners",
      durationMs: 8000,
      advance: "auto",
      maxItemsPerPage: 5,
    },
    activeSceneData: {
      answerRecap: {
        mode: "mostSelected",
        maxItemsPerPage: 5,
        showCounts: true,
        showPercentages: true,
        totalQuestionsInRange: 7,
        completedQuestionsCount: 7,
        items: Array.from({ length: 7 }, (_, index) => ({
          questionId: `question-${index + 1}`,
          questionNumber: index + 1,
          questionText: `Question ${index + 1}`,
          playMode: "survey" as const,
          totalResponders: 10,
          winningOptions: [
            {
              answerIndex: 0,
              label: `Winner ${index + 1}`,
              count: 10,
              percentage: 100,
              imageUrl: `/winner-${index + 1}.png`,
            },
          ],
        })),
      },
    },
  }
}

describe("real director recap contract", () => {
  it.each([false, true])(
    "forwards seven authoritative winners and the exact scene clock (preset=%s)",
    (preset) => {
      const scene = recapScene(preset)
      const steps = planTransition(null, scene, {
        mode: "idle",
        questionKey: null,
      })
      expect(steps).toHaveLength(1)
      const [step] = steps
      expect(step.op).toBe("showRoundRecap")

      if (step.op !== "showRoundRecap") {
        throw new Error("Missing recap")
      }

      expect(step.winners).toHaveLength(7)
      expect(step.winners.slice(5).map((winner) => winner.label)).toEqual([
        "Winner 6",
        "Winner 7",
      ])
      expect(step.winners[6].image).toBe("/winner-7.png")
      expect(step.maxItemsPerPage).toBe(5)
      expect(step.playback).toEqual({
        key: "seven-winners",
        durationMs: 8000,
        startedAt: 10000,
        elapsedMs: 0,
        paused: false,
        repeat: false,
      })
      expect(collapseForResume(steps)).toEqual(steps)
    },
  )

  it("keeps scene identity stable at a page/pause boundary, while timing patches expose page 2", () => {
    const first = recapScene()
    const second = { ...first, elapsedMs: 4500, startedAt: 5500, paused: true }
    expect(showSceneTransitionIdentity(second)).toBe(
      showSceneTransitionIdentity(first),
    )
    const [step] = planTransition(null, second, {
      mode: "custom",
      questionKey: null,
    })

    if (step.op !== "showRoundRecap") {
      throw new Error("Missing recap")
    }

    const pager = createRecapPager(
      step.playback,
      Math.ceil(step.winners.length / 5),
      vi.fn(),
    )
    expect(pager.page).toBe(1)
    expect(
      step.winners.slice(pager.page * 5).map((winner) => winner.label),
    ).toEqual(["Winner 6", "Winner 7"])
    pager.dispose()
  })
})
