import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TadazzV4Motion } from "./motion"
import type { TadazzV4Cue, TadazzV4Data } from "./types"
import {
  AUTHORITATIVE_HOLD,
  RECORDED_NATIVE_HOLD,
  SyntheticAnimation,
} from "./paused-result-label-animation.test-support"

// These unit adapters inject the exact recorded native hold. They do not emulate
// a browser compositor or establish which historical DOM paint produced 26%.
const frames = new Map<number, FrameRequestCallback>()
const owners = new Set<TadazzV4Motion>()
let nextFrame = 0

class SyntheticElement {
  textContent = ""
  readonly style: Record<string, string> = {}
  readonly attributes = new Map<string, string>()
  readonly elements = new Map<string, SyntheticElement>()
  readonly lists = new Map<string, SyntheticElement[]>()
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

  private readonly animations: SyntheticAnimation[]
  private readonly approximate1060: boolean

  constructor(animations: SyntheticAnimation[], approximate1060: boolean) {
    this.animations = animations
    this.approximate1060 = approximate1060
  }

  // The fixture indexes simple selectors in its declared element order.
  // A selector list is a union, as in DOM queries; it is not one map key.
  querySelector(selector: string) {
    const alternatives = new Set(
      selector.split(",").map((value) => value.trim()),
    )

    for (const [indexed, element] of this.elements) {
      if (alternatives.has(indexed)) {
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
      .filter(([indexed]) => alternatives.has(indexed))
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

  animate(_keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = new SyntheticAnimation(options, this.approximate1060)
    this.animations.push(animation)

    return animation as unknown as Animation
  }
}

interface SceneOptions {
  photo?: boolean
  approximate1060?: boolean
  reducedMotion?: boolean
  quiz?: boolean
  showPercentages?: boolean
  counts?: number[]
}

function createScene(options: SceneOptions = {}) {
  const animations: SyntheticAnimation[] = []
  const root = new SyntheticElement(animations, options.approximate1060 ?? true)
  const cards = Array.from({ length: 5 }, (_, index) => {
    const card = new SyntheticElement(
      animations,
      options.approximate1060 ?? true,
    )
    card.setAttribute("aria-label", String(index))

    for (const selector of [
      options.photo ? ".photo-choice-result" : ".result-percentage",
      ".result-track",
      ".result-track-fill",
      ".answer-result-badge",
    ]) {
      card.elements.set(
        selector,
        new SyntheticElement(animations, options.approximate1060 ?? true),
      )
    }

    return card
  })
  root.lists.set(
    options.photo ? ".photo-option[data-v4-choice]" : ".choice-slot",
    cards,
  )
  root.elements.set('[data-v4="answer-cards"]', root)
  const cues: TadazzV4Cue[] = []
  const engine = new TadazzV4Motion(root as unknown as HTMLElement, {
    reducedMotion: options.reducedMotion ?? false,
    onCue: (cue) => cues.push(cue),
  })
  owners.add(engine)

  const start = (resultElapsedMs = AUTHORITATIVE_HOLD) => {
    const data: TadazzV4Data = {
      mode: options.quiz ? "quiz" : "survey",
      counts: options.counts ?? [1, 0, 0, 3, 0],
      solutions: options.quiz ? [3] : undefined,
      showPercentages: options.showPercentages,
      resultElapsedMs,
    }

    return engine.play("survey-results", data)
  }

  const clock = () => {
    const result = animations.find(
      (animation) =>
        animation.id === "tadazz-result-clock" &&
        animation.playState !== "idle",
    )
    assert(result)

    return result
  }

  const element = (selector: string) => {
    const result = cards[3].elements.get(selector)
    assert(result)

    return result
  }

  return { engine, start, clock, element, cues, card: cards[3] }
}

function paintNextFrame() {
  const batch = Array.from(frames.values())
  frames.clear()
  batch.forEach((callback) => {
    callback(0)
  })
}

beforeEach(() => {
  frames.clear()
  nextFrame = 0
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    nextFrame += 1
    frames.set(nextFrame, callback)

    return nextFrame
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

describe("photo result labels through the original Motion paint path", () => {
  it("keeps the authoritative paused label and the original verdict boundary", () => {
    const view = createScene({ photo: true, quiz: true })
    void view.start(0)
    view.engine.syncResults(AUTHORITATIVE_HOLD)
    const nativeFill = view.element(".result-track-fill").style.transform
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)

    expect(view.element(".photo-choice-result").textContent).toBe("27%")
    expect(view.element(".result-track-fill").style.transform).toBe(nativeFill)
    expect(view.card.classes.has("is-correct")).toBe(false)
    view.engine.resume()
    view.clock().currentTime = 2999
    paintNextFrame()
    expect(view.card.classes.has("is-correct")).toBe(false)

    view.clock().currentTime = 3000
    paintNextFrame()
    expect(view.element(".photo-choice-result").textContent).toBe("75%")
    expect(view.card.classes.has("is-correct")).toBe(true)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(1)
  })

  it("keeps photo percentages hidden without exposing an early verdict", () => {
    const view = createScene({
      photo: true,
      quiz: true,
      showPercentages: false,
    })
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    paintNextFrame()

    expect(view.element(".photo-choice-result").textContent).toBe("")
    expect(view.element(".photo-choice-result").style.visibility).toBe("hidden")
    expect(view.card.classes.has("is-correct")).toBe(false)
    expect(
      view.element(".answer-result-badge").getAttribute("aria-hidden"),
    ).toBe("true")
  })
})

describe("authoritative paused result labels through the original Motion paint path", () => {
  it("conceals a restored verdict when the authoritative pause is before the reveal", () => {
    const view = createScene({ quiz: true })
    void view.start()
    const badge = view.element(".answer-result-badge")
    view.card.classes.add("is-incorrect")
    badge.setAttribute("aria-hidden", "false")
    badge.style.visibility = "visible"
    view.clock().currentTime = 3069

    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(view.card.classes.has("is-incorrect")).toBe(false)
    expect(view.card.classes.has("is-correct")).toBe(false)
    expect(badge.getAttribute("aria-hidden")).toBe("true")
    expect(badge.style.visibility).toBe("hidden")
    expect(view.cues.filter((cue) => cue.name === "top-pick-reveal")).toEqual(
      [],
    )
  })

  it("uses the exact server anchor at the observed 26 versus 27 boundary", () => {
    const view = createScene()
    void view.start()
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
    expect(view.element(".result-percentage").textContent).toBe("26%")
    const nativeFill = view.element(".result-track-fill").style.transform

    // JavaScript permits this extra argument on the original one-argument method.
    // The unchanged old paint path therefore runs and fails the 27% oracle.
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)

    expect(view.element(".result-percentage").textContent).toBe("27%")
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
    expect(view.clock().playState).toBe("paused")
    expect(view.element(".result-track-fill").style.transform).toBe(nativeFill)
    expect(view.card.classes.has("is-favourite")).toBe(false)
    expect(
      view.element(".answer-result-badge").getAttribute("aria-hidden"),
    ).toBe("true")
  })

  it("matches a reconstructed display and remains frozen on further paints", () => {
    const host = createScene()
    const display = createScene({ approximate1060: false })
    void host.start()
    void display.start()
    host.engine.pause(undefined, AUTHORITATIVE_HOLD)
    display.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(host.element(".result-percentage").textContent).toBe("27%")
    expect(display.element(".result-percentage").textContent).toBe("27%")

    paintNextFrame()
    paintNextFrame()

    expect(host.element(".result-percentage").textContent).toBe("27%")
    expect(display.element(".result-percentage").textContent).toBe("27%")
    expect(host.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
    expect(display.clock().currentTime).toBe(AUTHORITATIVE_HOLD)
  })

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "keeps the original native calculation without a valid authority (%s)",
    (anchor) => {
      const view = createScene()
      void view.start()
      view.engine.pause(undefined, anchor)
      paintNextFrame()

      expect(view.element(".result-percentage").textContent).toBe("26%")
      expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
    },
  )

  it("accepts a zero authoritative anchor without changing the native bar", () => {
    const view = createScene()
    void view.start()
    const nativeFill = view.element(".result-track-fill").style.transform
    view.engine.pause(undefined, 0)

    expect(view.element(".result-percentage").textContent).toBe("0%")
    expect(view.element(".result-track-fill").style.transform).toBe(nativeFill)
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
  })

  it("leaves unpaused native rendering and time unchanged", () => {
    const view = createScene()
    void view.start()
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("26%")
    expect(view.clock().playState).toBe("running")
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
  })

  it("releases the label anchor on resume without quantizing animation time", () => {
    const view = createScene()
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(view.element(".result-percentage").textContent).toBe("27%")
    view.engine.resume()
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("26%")
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
    expect(view.clock().playState).toBe("running")
  })

  it("discards the prior anchor on stop and a new result scene", () => {
    const view = createScene()
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(view.element(".result-percentage").textContent).toBe("27%")
    view.engine.stop()
    void view.start(900)
    view.engine.pause()
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("23%")
    expect(view.clock().currentTime).toBe(900)
  })

  it("does not repaint a different scene with the previous result anchor", () => {
    const view = createScene()
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    const label = view.element(".result-percentage").textContent
    void view.engine.play("interlude")
    view.engine.pause(undefined, 2000)
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe(label)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(0)
    void view.start(900)
    expect(view.element(".result-percentage").textContent).toBe("23%")
  })

  it("retains the original explicit finish behavior", async () => {
    const view = createScene({ quiz: true })
    const playing = view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(view.element(".result-percentage").textContent).toBe("27%")
    view.engine.finishAll()
    await playing

    expect(view.element(".result-percentage").textContent).toBe("75%")
    expect(view.card.classes.has("is-correct")).toBe(true)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(0)
  })

  it("preserves the reveal milestone and exactly one normal correctness cue", () => {
    const view = createScene({ quiz: true })
    void view.start(0)
    view.engine.syncResults(AUTHORITATIVE_HOLD)
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    expect(view.element(".result-percentage").textContent).toBe("27%")
    expect(view.card.classes.has("is-correct")).toBe(false)
    view.engine.resume()
    view.clock().currentTime = 2999
    paintNextFrame()
    expect(view.card.classes.has("is-correct")).toBe(false)
    expect(
      view.element(".answer-result-badge").getAttribute("aria-hidden"),
    ).toBe("true")
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(0)

    view.clock().currentTime = 3000
    paintNextFrame()
    expect(view.card.classes.has("is-correct")).toBe(true)
    expect(
      view.element(".answer-result-badge").getAttribute("aria-hidden"),
    ).toBe("false")
    paintNextFrame()
    view.engine.syncResults(3000)
    expect(
      view.cues.filter((cue) => cue.name === "top-pick-reveal"),
    ).toHaveLength(1)
  })

  it("retains reduced-motion labels while keeping the information embargo", () => {
    const view = createScene({ quiz: true, reducedMotion: true })
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("75%")
    expect(view.card.classes.has("is-correct")).toBe(false)
    expect(view.clock().currentTime).toBe(RECORDED_NATIVE_HOLD)
  })

  it("does not expose disabled percentages", () => {
    const view = createScene({ showPercentages: false })
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("")
    expect(view.element(".result-percentage").style.visibility).toBe("hidden")
  })

  it("preserves a zero-vote result", () => {
    const view = createScene({ counts: [0, 0, 0, 0, 0] })
    void view.start()
    view.engine.pause(undefined, AUTHORITATIVE_HOLD)
    paintNextFrame()

    expect(view.element(".result-percentage").textContent).toBe("0%")
    expect(view.card.classes.has("is-favourite")).toBe(false)
  })
})
