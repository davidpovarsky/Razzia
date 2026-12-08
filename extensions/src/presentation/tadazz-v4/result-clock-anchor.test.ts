import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TadazzV4Motion } from "./motion"
import { SampledTimelineAnimation } from "./result-clock-anchor-fixture"
import type { TadazzV4Cue } from "./types"

class ResultElement {
  textContent = ""
  readonly style: Record<string, string> = {}
  readonly attributes = new Map<string, string>()
  readonly elements = new Map<string, ResultElement>()
  readonly lists = new Map<string, ResultElement[]>()
  readonly classes = new Set<string>()
  readonly classList = {
    remove: (...names: string[]) => {
      names.forEach((name) => {
        this.classes.delete(name)
      })
    },
    toggle: (name: string, force: boolean) => {
      if (force) {
        this.classes.add(name)
      } else {
        this.classes.delete(name)
      }

      return force
    },
  }

  constructor(
    private readonly animations: SampledTimelineAnimation[],
    private readonly timeline: { currentTime: number | null },
  ) {}

  querySelector(selector: string) {
    const alternatives = new Set(
      selector.split(",").map((value) => value.trim()),
    )

    for (const [name, element] of this.elements) {
      if (alternatives.has(name)) {
        return element
      }
    }

    return null
  }

  querySelectorAll(selector: string) {
    const alternatives = new Set(
      selector.split(",").map((value) => value.trim()),
    )
    const matched = Array.from(this.lists)
      .filter(([name]) => alternatives.has(name))
      .flatMap(([, elements]) => elements)

    return Array.from(new Set(matched))
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value)
  }

  getAnimations() {
    return this.animations.filter((animation) => animation.playState !== "idle")
  }

  animate(_frames: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = new SampledTimelineAnimation(this.timeline, options)
    this.animations.push(animation)

    return animation as unknown as Animation
  }
}

const frames = new Map<number, FrameRequestCallback>()
const owners = new Set<TadazzV4Motion>()
let frameId = 0

function scene(quiz = true, timelineTime: number | null = 5090) {
  const timeline = { currentTime: timelineTime }
  const animations: SampledTimelineAnimation[] = []
  const root = new ResultElement(animations, timeline)
  const cards = Array.from({ length: 2 }, (_, index) => {
    const card = new ResultElement(animations, timeline)
    card.setAttribute("aria-label", String(index))

    for (const selector of [
      ".result-percentage",
      ".result-track",
      ".result-track-fill",
      ".answer-result-badge",
    ]) {
      card.elements.set(selector, new ResultElement(animations, timeline))
    }

    return card
  })
  root.lists.set(".choice-slot", cards)
  root.elements.set('[data-v4="answer-cards"]', root)
  const cues: TadazzV4Cue[] = []
  const engine = new TadazzV4Motion(root as unknown as HTMLElement, {
    originalFamily: "school-files",
    onCue: (cue) => cues.push(cue),
  })
  owners.add(engine)

  return {
    engine,
    animations,
    cards,
    cues,
    start(elapsedMs: number, resultStartTime?: number) {
      return engine.play(
        "survey-results",
        {
          mode: quiz ? "quiz" : "survey",
          counts: [2, 1],
          solutions: quiz ? [0] : undefined,
          resultElapsedMs: elapsedMs,
        },
        resultStartTime,
      )
    },
    clock() {
      const clock = animations.find(
        (animation) => animation.id === "tadazz-result-clock",
      )
      assert(clock)

      return clock
    },
    sample(time: number) {
      timeline.currentTime = time
      animations.forEach((animation) => {
        animation.resolveInitialPlay()
      })
      const callbacks = Array.from(frames.values())
      frames.clear()
      callbacks.forEach((callback) => {
        callback(time)
      })
    },
  }
}

beforeEach(() => {
  frames.clear()
  frameId = 0
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frameId += 1
    frames.set(frameId, callback)

    return frameId
  })
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id))
})

afterEach(() => {
  owners.forEach((engine) => {
    engine.dispose()
  })
  owners.clear()
  frames.clear()
  vi.unstubAllGlobals()
})

describe("running live result authority on a sampled document timeline", () => {
  it("does not add the stale timeline lag to the fresh live result clock", () => {
    const view = scene()
    // Original failure: authority 1909 at 5268; frame 5431 must be 2072.
    // The 5090 timeline value is a controlled counterexample, not a recorded
    // historical assignment sample. Seeking 1909 there yields 2250 instead.
    void view.start(1909, 5268 - 1909)
    view.sample(5431)
    expect(view.clock().currentTime).toBe(2072)
    expect(view.clock().startTime).toBe(3359)
  })

  it("keeps a running authoritative reconnect aligned without restarting the scene", () => {
    const view = scene()
    void view.start(0)
    const originalClock = view.clock()
    const originalCues = [...view.cues]
    view.engine.syncResults(1909, 3359)
    view.sample(5431)
    expect(view.clock().currentTime).toBe(2072)
    expect(view.clock()).toBe(originalClock)
    expect(view.cues).toEqual(originalCues)
    expect(view.animations.map((animation) => animation.startTime)).toEqual([
      3359, 3359,
    ])
  })

  it("aligns a paused-to-running authority while keeping imperative resume separate", () => {
    const view = scene()
    void view.start(1000)
    view.engine.pause(undefined, 1000)
    expect(view.clock().playState).toBe("paused")
    view.engine.syncResults(1909, 3359)
    view.engine.resume()
    view.sample(5431)
    expect(view.clock().currentTime).toBe(2072)
    expect(view.clock().playState).toBe("running")
    expect(view.animations.map((animation) => animation.startTime)).toEqual([
      3359, 3359,
    ])
  })

  it("gives the clock and correctness effects one shared authoritative start", () => {
    const view = scene()
    void view.start(1909, 3359)
    view.sample(5431)
    expect(view.animations).toHaveLength(2)
    expect(view.animations.map((animation) => animation.startTime)).toEqual([
      3359, 3359,
    ])
    expect(view.animations.map((animation) => animation.currentTime)).toEqual([
      2072, 2072,
    ])
    expect(view.clock().effect.getTiming().duration).toBe(5000)
    expect(view.animations[1].effect.getTiming().duration).toBe(2000)
    expect(view.animations[1].effect.getTiming().delay).toBe(3000)
  })

  it("preserves the original quiz embargo and emits one verdict at 3000", () => {
    const view = scene()
    void view.start(1909, 3359)
    view.sample(6358)
    expect(view.clock().currentTime).toBe(2999)
    expect(view.cards[0].classes.has("is-correct")).toBe(false)
    expect(view.cards[1].classes.has("is-incorrect")).toBe(false)
    view.sample(6359)
    expect(view.cards[0].classes.has("is-correct")).toBe(true)
    expect(view.cards[1].classes.has("is-incorrect")).toBe(true)
    view.sample(6360)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(1)
  })

  it("keeps the survey duration 3000 without a quiz correctness effect", () => {
    const view = scene(false)
    void view.start(1909, 3359)
    view.sample(6359)
    expect(view.clock().effect.getTiming().duration).toBe(3000)
    expect(view.animations).toHaveLength(1)
    expect(
      view.cards.every(
        (card) =>
          !card.classes.has("is-correct") && !card.classes.has("is-incorrect"),
      ),
    ).toBe(true)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(0)
  })

  it("keeps a paused snapshot on the original native hold path", () => {
    const view = scene()
    void view.start(1909)
    expect(view.clock().currentTime).toBe(1909)
    view.engine.pause(undefined, 1909)
    view.sample(5431)
    expect(view.clock().playState).toBe("paused")
    expect(view.clock().currentTime).toBe(1909)
    view.engine.resume()
    view.sample(5531)
    expect(view.clock().currentTime).toBe(2009)
    expect(view.clock().playState).toBe("running")
  })

  it("keeps an imperative preview on its existing local timeline", () => {
    const view = scene(true, 4890)
    void view.start(0)
    // Original WebKit: results cue 5072, first timeline 5213, sample at 5216.
    // Here 5213 is an explicitly controlled native-ready frame. The original
    // forced-start run had no pending-ready observation; it produced 323 ms.
    view.sample(5213)
    const elapsed = view.clock().currentTime
    assert(
      typeof elapsed === "number" && elapsed <= 5216 - 5072 + 150,
      "A zero-seed native result cannot consume pre-commit timeline time",
    )
    expect(view.clock().startTime).toBe(5213)
    expect(view.clock().currentTime).toBe(0)
    view.sample(5313)
    expect(view.clock().currentTime).toBe(100)
  })

  it("retains the original seek when the native timeline is unresolved", () => {
    const view = scene(true, null)
    void view.start(1909, 3359)
    expect(view.clock().startTime).toBeNull()
    expect(view.clock().currentTime).toBe(1909)
    view.engine.pause(undefined, 1909)
    view.sample(5431)
    expect(view.clock().currentTime).toBe(1909)
  })

  it("accepts a finite negative start when live elapsed predates page time", () => {
    const view = scene(true, 180)
    void view.start(1000, -800)
    view.sample(250)
    expect(view.clock().currentTime).toBe(1050)
    expect(view.clock().startTime).toBe(-800)
  })

  it("holds a zero-seed result at zero when paused before native readiness", () => {
    for (const timelineTime of [4890, null]) {
      const view = scene(true, timelineTime)
      void view.start(0)
      view.engine.pause(undefined, 0)
      view.sample(5213)
      expect(view.clock().playState).toBe("paused")
      expect(view.clock().currentTime).toBe(0)
      expect(view.animations.map((animation) => animation.currentTime)).toEqual(
        [0, 0],
      )
      view.engine.resume()
      view.sample(5313)
      expect(view.clock().playState).toBe("running")
      expect(view.clock().currentTime).toBe(100)
    }
  })

  it("keeps zero-seed clock and verdict effects on one native-ready frame", () => {
    const view = scene(true, 4890)
    void view.start(0)
    expect(view.animations.map((animation) => animation.startTime)).toEqual([
      null,
      null,
    ])
    view.sample(5213)
    expect(view.animations.map((animation) => animation.startTime)).toEqual([
      5213, 5213,
    ])
    expect(view.clock().effect.getTiming().duration).toBe(5000)
    expect(view.animations[1].effect.getTiming().delay).toBe(3000)
    expect(view.animations[1].effect.getTiming().duration).toBe(2000)
    view.sample(8212)
    expect(view.clock().currentTime).toBe(2999)
    expect(view.cards[0].classes.has("is-correct")).toBe(false)
    expect(view.cards[1].classes.has("is-incorrect")).toBe(false)
    view.sample(8213)
    expect(view.cards[0].classes.has("is-correct")).toBe(true)
    expect(view.cards[1].classes.has("is-incorrect")).toBe(true)
    view.sample(8214)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(1)
  })

  it("keeps a zero-seed survey on the 3000 ms reveal without a verdict", () => {
    const view = scene(false, 4890)
    void view.start(0)
    expect(view.clock().startTime).toBeNull()
    view.sample(5213)
    expect(view.clock().effect.getTiming().duration).toBe(3000)
    expect(view.animations).toHaveLength(1)
    view.sample(8213)
    expect(view.clock().currentTime).toBe(3000)
    expect(
      view.cards.every(
        (card) =>
          !card.classes.has("is-correct") && !card.classes.has("is-incorrect"),
      ),
    ).toBe(true)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(0)
  })
})
