import assert from "node:assert/strict"
import test from "node:test"
import {
  inspectSchoolSurface,
  type SchoolObservationRecord,
} from "./browser-observation"

interface FakeNode {
  tagName: string
  nodeType: number
  isConnected: boolean
  parentElement: FakeNode | null
  ownerDocument: unknown
  textContent: string
  classList: string[]
  attrs: Record<string, string>
  style: {
    display: string
    visibility: string
    opacity: string
    transform: string
  }
  matches: Map<string, FakeNode[]>
  getAttribute: (name: string) => string | null
  getBoundingClientRect: () => {
    x: number
    y: number
    width: number
    height: number
    left: number
    top: number
    right: number
    bottom: number
  }
  getRootNode: () => unknown
  querySelector: (selector: string) => FakeNode | null
  querySelectorAll: (selector: string) => FakeNode[]
  closest: (selector: string) => FakeNode | null
  contains: (node: FakeNode) => boolean
  getAnimations: () => unknown[]
  addEventListener: (name: string, callback: (event: Event) => void) => void
  removeEventListener: (name: string, callback: (event: Event) => void) => void
}

function withDOM(run: (fixture: ReturnType<typeof setupDOM>) => void) {
  const fixture = setupDOM()

  try {
    run(fixture)
  } finally {
    fixture.restore()
  }
}

function setupDOM() {
  let now = 0
  let next = 1
  let introActive = false
  let clockTime = 500
  const listeners = new Set<(event: Event) => void>()
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, { callback: () => void; at: number }>()
  const owner: {
    __schoolFinitePhaseObservation?: {
      record: SchoolObservationRecord
      dispose: () => void
    }
  } = {}
  const doc: Record<string, unknown> = {
    nodeType: 9,
    visibilityState: "visible",
  }
  let html: FakeNode | undefined = undefined
  function node(tag = "DIV", parent: FakeNode | null = html ?? null): FakeNode {
    const value: FakeNode = {
      tagName: tag,
      nodeType: 1,
      isConnected: true,
      parentElement: parent,
      ownerDocument: doc,
      textContent: "",
      classList: [],
      attrs: {},
      style: {
        display: "block",
        visibility: "visible",
        opacity: "1",
        transform: "none",
      },
      matches: new Map(),
      getAttribute: (name) => value.attrs[name] ?? null,
      getBoundingClientRect: () => ({
        x: 10,
        y: 10,
        width: 300,
        height: 100,
        left: 10,
        top: 10,
        right: 310,
        bottom: 110,
      }),
      getRootNode: () => doc,
      querySelector: (selector) => value.querySelectorAll(selector)[0] ?? null,
      querySelectorAll: (selector) => value.matches.get(selector) ?? [],
      closest: () => null,
      contains: (child) => child.parentElement === value,
      getAnimations: () => [],
      addEventListener: (name, callback) => {
        if (name === "click") {
          listeners.add(callback)
        }
      },
      removeEventListener: (name, callback) => {
        if (name === "click") {
          listeners.delete(callback)
        }
      },
    }

    return value
  }
  html = node("HTML", null)
  const show = node()
  const stage = node("DIV", show)
  const school = node("DIV", stage)
  school.attrs["data-original-layout"] = "school-files-original-archive"
  const quiz = node("DIV", school)
  quiz.closest = () => school
  const question = node("H1", school)
  question.textContent = "What is 8 × 6?"
  stage.matches.set('[data-testid="tadazz-question-panel"] .q-text', [question])
  stage.matches.set(".bms-quiz", [quiz])
  stage.attrs["data-question-key"] = "What is 8 × 6?#1"
  stage.attrs["data-v4-scene"] = "countdown"
  show.matches.set('[data-testid="tadazz-stage"]', [stage])
  Object.assign(show.attrs, {
    "data-show-theme": "school-files",
    "data-show-theme-version": "1.1.0",
    "data-role": "manager",
    "data-show-scene": "voting",
    "data-game-paused": "false",
  })
  const screen = node("DIV", show)
  screen.attrs["data-testid"] = "tadazz-intro-screen"
  const opening = node("SECTION", screen)
  opening.attrs["aria-label"] = "Class Files"
  const heading = node("H1", opening)
  heading.textContent = "THE MOSTQUIZZICALQUIZEVER!"
  const folder = node("SPAN", opening)
  folder.textContent = "Class Files"
  const subtitle = node("P", opening)
  subtitle.textContent = "Choose your answer. Share the moment."
  screen.matches.set(".bms-opening", [opening])
  screen.matches.set(".bms-opening h1", [heading])
  screen.matches.set("h1, h2", [heading])
  screen.matches.set(".bms-folder-stamp", [folder])
  screen.matches.set(".bms-opening-sub", [subtitle])
  const showQuery = show.querySelectorAll
  show.querySelectorAll = (selector) => {
    if (selector.includes('[data-testid="tadazz-intro-screen"].is-visible')) {
      return introActive ? [screen] : []
    }

    return showQuery(selector)
  }
  function targetPercentage(index: number) {
    if (index === 0) {
      return "67"
    }

    if (index === 2) {
      return "33"
    }

    return "0"
  }
  const cards = ["42", "46", "48", "56"].map((text, index) => {
    const card = node("DIV", school)
    card.attrs["data-index"] = String(index)
    const title = node("SPAN", card)
    title.textContent = text
    const layer = node("DIV", card)
    const fill = node("DIV", layer)
    const label = node("SPAN", layer)
    label.textContent = index === 0 ? "15%" : "0%"
    label.attrs["data-target-percentage"] = targetPercentage(index)
    layer.matches.set(".result-track-fill", [fill])
    card.matches.set("[data-full-card-result-fill]", [layer])
    card.matches.set(".answer-title", [title])
    card.matches.set(".tz-result-number", [label])

    return card
  })
  stage.matches.set('[data-v4="answer-cards"] [data-v4-choice]', cards)
  show.getAnimations = () =>
    stage.attrs["data-v4-scene"] === "survey-results"
      ? [
          {
            id: "tadazz-result-clock",
            playState: "running",
            currentTime: clockTime,
          },
        ]
      : []
  const button = node("BUTTON")
  doc.documentElement = html
  doc.defaultView = {
    innerWidth: 1280,
    innerHeight: 720,
    getComputedStyle: (value: FakeNode) => value.style,
    DOMMatrixReadOnly: class {
      a = 1
    },
  }
  doc.querySelector = (selector: string) => {
    if (selector === '[data-testid="tadazz-show"]') {
      return show
    }

    if (
      selector === '[data-testid="tadazz-show"] [data-testid="tadazz-stage"]'
    ) {
      return stage
    }

    return null
  }
  const globals = {
    document: doc,
    window: owner,
    performance: { now: () => now },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = next
      next += 1
      frames.set(id, callback)

      return id
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id)
    },
    setTimeout: (callback: () => void, delay: number) => {
      const id = next
      next += 1
      timers.set(id, { callback, at: now + delay })

      return id
    },
    clearTimeout: (id: number) => {
      timers.delete(id)
    },
  }
  const original = new Map<string, PropertyDescriptor | undefined>()
  for (const [name, value] of Object.entries(globals)) {
    original.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    })
  }
  const originalDate = Date.now
  Date.now = () => 1_700_000_000_000 + now

  return {
    show,
    stage,
    opening,
    heading,
    folder,
    subtitle,
    screen,
    button,
    cards,
    activateIntro: () => {
      introActive = true
      show.attrs["data-show-scene"] = "scene"
    },
    hideIntro: () => {
      introActive = false
    },
    results: (elapsed: number, integer: number) => {
      stage.attrs["data-v4-scene"] = "survey-results"
      show.attrs["data-show-scene"] = "results"
      clockTime = elapsed
      cards[0].querySelector(".tz-result-number")!.textContent = `${integer}%`
    },
    click: (trusted = true) => {
      for (const callback of [...listeners]) {
        callback({ isTrusted: trusted } as Event)
      }
    },
    tick: (milliseconds = 16) => {
      now += milliseconds
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id)
          timer.callback()
        }
      }
      const pending = [...frames]
      frames.clear()
      for (const [, callback] of pending) {
        callback(now)
      }
    },
    record: () => {
      const value = owner.__schoolFinitePhaseObservation?.record
      assert(value)

      return value
    },
    restore: () => {
      owner.__schoolFinitePhaseObservation?.dispose()
      Date.now = originalDate
      for (const [name, descriptor] of original) {
        if (descriptor) {
          Object.defineProperty(globalThis, name, descriptor)
        } else {
          Reflect.deleteProperty(globalThis, name)
        }
      }
    },
  }
}

const partial = {
  kind: "partial-reveal" as const,
  expectedKey: "What is 8 × 6?#1",
  targetIndex: 0,
  maximum: 67,
}

test("School question capture requires the painted matching card before voting", () =>
  withDOM((f) => {
    const query = { questionKey: "What is 8 × 6?#1" }
    assert.equal(inspectSchoolSurface(query), false)
    f.stage.attrs["data-v4-scene"] = "question"
    assert.equal(inspectSchoolSurface(query), false)
    f.stage.matches.set('[data-v4="answer-cards"] [data-v4-choice]', [])
    f.stage.style.opacity = "0"
    assert.equal(inspectSchoolSurface(query), false)
    f.stage.style.opacity = "1"
    assert.equal(inspectSchoolSurface({ questionKey: "Other#1" }), false)
    const captured = inspectSchoolSurface(query)
    assert(captured && !(captured instanceof Promise))
    f.stage.attrs["data-v4-scene"] = "countdown"
    assert.equal(inspectSchoolSurface(query), false)
    assert.equal(captured.scene, "question")
    assert.equal(captured.headingPaint.presented, true)
  }))

test("School result history captures the native clock and the renderer's queued labels together", async () => {
  const f = setupDOM()

  try {
    f.results(2999, 61)
    requestAnimationFrame(() => f.results(3000, 67))
    const captured = inspectSchoolSurface({ frameWaitMs: 100 })
    assert(captured instanceof Promise)
    f.tick()
    assert.equal((await captured).clocks[0].currentTime, 3000)
    assert.equal((await captured).cards[0].percentage, "67%")

    const missed = inspectSchoolSurface({ frameWaitMs: 10 })
    assert(missed instanceof Promise)
    f.tick(10)
    await assert.rejects(missed, /exceeded its bounded evidence window/)
  } finally {
    f.restore()
  }
})

test("School intro records all original painted content after the genuine button event", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" })
    f.activateIntro()
    f.tick()
    assert.equal(f.record().completed, null)
    f.click()
    f.tick()
    assert(f.record().completed)
    f.hideIntro()
    f.tick(4000)
    assert.equal(
      f.record().completed?.screens[0].opening.subtitle,
      "Choose your answer. Share the moment.",
    )
    assert.equal(f.record().error, null)
  }))

test("School intro refuses a matching pre-Start active surface", () =>
  withDOM((f) => {
    f.activateIntro()
    assert.throws(
      () =>
        inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" }),
      /already active/,
    )
  }))

test("School observer refuses synthetic clicks rather than accepting hidden setup", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" })
    f.activateIntro()
    f.click(false)
    f.tick()
    assert.match(f.record().error ?? "", /untrusted/)
    assert.equal(f.record().completed, null)
  }))

test("School intro rejects every altered or duplicated original content predicate", () => {
  const mutations = [
    (f: ReturnType<typeof setupDOM>) => {
      f.folder.textContent = "Wrong title"
    },
    (f: ReturnType<typeof setupDOM>) => {
      f.opening.attrs["aria-label"] = "Wrong title"
    },
    (f: ReturnType<typeof setupDOM>) => {
      f.heading.textContent = "Wrong heading"
    },
    (f: ReturnType<typeof setupDOM>) => {
      f.subtitle.textContent = "Wrong subtitle"
    },
    (f: ReturnType<typeof setupDOM>) => {
      f.screen.matches.set(".bms-opening-sub", [f.subtitle, f.subtitle])
    },
    (f: ReturnType<typeof setupDOM>) => {
      f.show.attrs["data-show-theme-version"] = "1.0.0"
    },
  ]
  for (const mutate of mutations) {
    withDOM((f) => {
      inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" })
      mutate(f)
      f.activateIntro()
      f.click()
      f.tick()
      assert.equal(f.record().completed, null)
      f.tick(20_000)
      assert.match(f.record().error ?? "", /20000ms/)
    })
  }
})

test("School intro requires actual composed paint and permits recovery within the original bound", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" })
    f.activateIntro()
    f.opening.style.opacity = "0"
    f.click()
    f.tick()
    assert.equal(f.record().completed, null)
    f.opening.style.opacity = "1"
    f.subtitle.style.visibility = "collapse"
    f.tick()
    assert.equal(f.record().completed, null)
    f.subtitle.style.visibility = "visible"
    f.tick()
    assert(f.record().completed)
  }))

test("School observer refuses an unpainted original control before arming", () =>
  withDOM((f) => {
    f.button.style.opacity = "0"
    assert.throws(
      () =>
        inspectSchoolSurface(f.button as unknown as Element, { kind: "intro" }),
      /painted original button/,
    )
  }))

test("School partial observer retains two genuinely changing original native frames", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, partial)
    f.click()
    f.results(700, 15)
    f.tick()
    assert(f.record().first)
    assert.equal(f.record().completed, null)
    f.results(900, 19)
    f.tick()
    assert.equal(f.record().first?.clocks[0].currentTime, 700)
    assert.equal(f.record().completed?.clocks[0].currentTime, 900)
  }))

test("School partial observer never admits a stationary or non-changing percentage", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, partial)
    f.click()
    f.results(700, 15)
    f.tick()
    f.results(900, 15)
    f.tick()
    assert.equal(f.record().completed, null)
    f.results(700, 19)
    f.tick()
    assert.equal(f.record().completed, null)
  }))

test("School partial observer rejects another authored question", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, partial)
    f.click()
    f.stage.attrs["data-question-key"] = "Another question#1"
    f.tick()
    assert.match(f.record().error ?? "", /authored card changed/)
    assert.equal(f.record().completed, null)
  }))

test("School partial observer rejects a missed 3000ms embargo without extending it", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, partial)
    f.click()
    f.results(2900, 15)
    f.tick()
    f.results(3000, 19)
    f.tick()
    assert.match(f.record().error ?? "", /3000ms embargo/)
    assert.equal(f.record().completed, null)
  }))

test("School finite observer stops at the original 20000ms even before a native commit", () =>
  withDOM((f) => {
    inspectSchoolSurface(f.button as unknown as Element, partial)
    f.click()
    f.tick(20_000)
    assert.match(f.record().error ?? "", /20000ms/)
    assert.equal(f.record().completed, null)
  }))
