import { afterEach, describe, expect, it, vi } from "vitest"
import {
  beginBackgroundFade,
  canContinueBackgroundBed,
} from "./background-music-fade"

afterEach(() => vi.useRealTimers())

describe("background music mix", () => {
  it("keeps the timed crossfade when the mix changes and finishes at silence", () => {
    vi.useFakeTimers()
    let master = 1
    let gains: number[] = []
    const finish = vi.fn()
    const fade = beginBackgroundFade(
      400,
      (progress) => {
        gains = [master * (1 - progress), master * progress]
      },
      finish,
    )
    vi.advanceTimersByTime(100)
    expect(gains).toEqual([0.75, 0.25])
    master = 0
    fade.refresh()
    expect(gains).toEqual([0, 0])
    master = 0.4
    vi.advanceTimersByTime(100)
    expect(gains).toEqual([0.2, 0.2])
    vi.advanceTimersByTime(200)
    expect(gains).toEqual([0, 0.4])
    expect(finish).toHaveBeenCalledOnce()
    fade.refresh()
    vi.advanceTimersByTime(300)
    expect(finish).toHaveBeenCalledOnce()
  })

  it("cancels an abandoned ramp without touching the next owner's playback", () => {
    vi.useFakeTimers()
    const mix = vi.fn()
    const finish = vi.fn()
    const fade = beginBackgroundFade(400, mix, finish)
    vi.advanceTimersByTime(50)
    fade.cancel()
    const priorCalls = mix.mock.calls.length
    fade.refresh()
    vi.advanceTimersByTime(500)
    expect(mix).toHaveBeenCalledTimes(priorCalls)
    expect(finish).not.toHaveBeenCalled()
  })

  it("continues only an ordinary loop of the same recording and offset", () => {
    const loop = {
      url: "/media/reception.mp3",
      loop: true,
      startOffsetSeconds: 0,
    }
    expect(canContinueBackgroundBed(loop, { ...loop })).toBe(true)
    for (const override of [
      { url: "/media/round.mp3" },
      { loop: false },
      { startOffsetSeconds: 10 },
      { maxDurationMs: 2000 },
      { sceneOwned: true },
      { timed: true },
    ]) {
      expect(canContinueBackgroundBed(loop, { ...loop, ...override })).toBe(
        false,
      )
      expect(canContinueBackgroundBed({ ...loop, ...override }, loop)).toBe(
        false,
      )
    }
  })
})
