/** Synthetic DOM controls only. No browser, application, clock or provider runs. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import {
  OPACITY_FLOOR,
  READINESS_MS,
  authoredPaintExpectation,
  beginFirstQuestionPaint,
  firstQuestionIsPresented,
  remainingFirstQuestionBudget,
  requireFirstQuestionPaint,
  samplePublicPreviewPaint,
} from "./public-preview-paint.mjs"

function fixture({ phase = "question", answers = 4, seconds = 20 } = {}) {
  function ShadowRoot(host) {
    this.host = host
  }

  const document = { visibilityState: "visible" }
  const view = {
    innerWidth: 1440,
    innerHeight: 1000,
    ShadowRoot,
    getComputedStyle: (element) => element.style,
  }
  document.defaultView = view

  class Element {
    constructor(tag, attributes = {}, parent = null) {
      this.tagName = tag
      this.attributes = attributes
      this.parentElement = parent
      this.ownerDocument = document
      this.children = []
      this.isConnected = true
      this.animations = [{ playState: "running", currentTime: 250 }]
      this.textContent = ""
      this.style = { display: "block", visibility: "visible", opacity: "1" }
      this.rect = {
        x: 10,
        y: 10,
        left: 10,
        top: 10,
        width: 800,
        height: 50,
        right: 810,
        bottom: 60,
      }

      if (parent) {
        parent.children.push(this)
      }
    }
    getAttribute(name) {
      return this.attributes[name] ?? null
    }
    getBoundingClientRect() {
      return this.rect
    }
    getRootNode() {
      return this.shadowRoot ?? this.parentElement?.getRootNode() ?? document
    }
    getAnimations() {
      return this.animations
    }
    contains(child) {
      return (
        child === this || this.children.some((item) => item.contains(child))
      )
    }
    matches(selector) {
      if (selector === '[data-testid="tadazz-stage"]') {
        return this.attributes["data-testid"] === "tadazz-stage"
      }

      if (selector === '[data-testid="tadazz-question-panel"] .q-text') {
        return (
          this.attributes.class === "q-text" &&
          this.parentElement?.attributes["data-testid"] ===
            "tadazz-question-panel"
        )
      }

      if (selector === "[data-v4-choice]") {
        return Object.hasOwn(this.attributes, "data-v4-choice")
      }

      if (selector === '[data-v4="countdown-floater"]') {
        return this.attributes["data-v4"] === "countdown-floater"
      }

      if (selector === '[data-testid="tadazz-timer"]') {
        return this.attributes["data-testid"] === "tadazz-timer"
      }

      if (selector === "[data-preview-engine]") {
        return Object.hasOwn(this.attributes, "data-preview-engine")
      }

      throw new Error(`Unexpected test selector: ${selector}`)
    }
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector),
      ])
    }
    closest(selector) {
      return this.matches(selector)
        ? this
        : (this.parentElement?.closest(selector) ?? null)
    }
  }

  const html = new Element("HTML")
  document.documentElement = html
  const body = new Element("BODY", {}, html)
  const host = new Element("DIV", {}, body)
  const wrapper = new Element("DIV", {
    "data-preview-theme": "tadazz-classic",
    "data-preview-engine": "tadazz-classic-stage",
  })
  wrapper.shadowRoot = new ShadowRoot(host)
  const root = new Element(
    "DIV",
    {
      "data-preview-ready": "true",
      "data-preview-phase": phase,
      "data-preview-chapter-index": "1",
    },
    wrapper,
  )
  const native = new Element(
    "DIV",
    {
      "data-testid": "tadazz-stage",
      "data-question-key": "authored-first",
      "data-v4-scene": "question",
    },
    root,
  )
  const scene = new Element("DIV", {}, native)
  const panel = new Element(
    "DIV",
    { "data-testid": "tadazz-question-panel" },
    scene,
  )
  const heading = new Element("H2", { class: "q-text" }, panel)
  heading.textContent = "The actual authored question?"
  const cards = []

  if (phase === "voting") {
    for (let index = 0; index < answers; index += 1) {
      cards.push(new Element("DIV", { "data-v4-choice": String(index) }, scene))
    }
  }

  const frame =
    phase === "voting" && seconds > 0
      ? new Element("DIV", { "data-v4": "countdown-floater" }, scene)
      : null
  const digits = frame
    ? new Element("DIV", { "data-testid": "tadazz-timer" }, frame)
    : null

  if (digits) {
    digits.textContent = "00:20"
  }

  const card = {
    key: "authored-first",
    kind: "survey",
    questionType: "single",
    question: heading.textContent,
    answers: Array.from({ length: answers }, () => ({ text: "Choice" })),
    timeSeconds: seconds,
  }
  const theme = { id: "tadazz-classic", version: "1.0.0" }
  const expected = authoredPaintExpectation("great-guessoff", card, theme)
  const initial = samplePublicPreviewPaint(root, expected)
  const sample = () => samplePublicPreviewPaint(root, expected)
  const ready = () => firstQuestionIsPresented(initial, sample(), expected)

  return {
    Element,
    root,
    native,
    wrapper,
    host,
    scene,
    panel,
    heading,
    cards,
    frame,
    digits,
    card,
    theme,
    expected,
    initial,
    sample,
    ready,
  }
}

test("question reading admits only the exact authored heading while voting remains unproved", () => {
  const f = fixture()
  assert.equal(f.ready(), true)
  assert.equal(f.sample().choices.length, 0)
  assert.equal(f.sample().timerFrames.length, 0)
})

test("ongoing native animation is observed without requiring finish or seek", () => {
  const f = fixture()
  assert.equal(f.sample().animations[0].playState, "running")
  assert.equal(f.ready(), true)
})

test("zero-opacity foreground passes dimensions but is rejected by composed paint", () => {
  const f = fixture()
  f.scene.style.opacity = "0"
  assert.ok(f.heading.getBoundingClientRect().width > 0)
  assert.equal(f.heading.style.visibility, "visible")
  assert.equal(f.ready(), false)
})

test("three individually positive ancestors below the product floor are rejected", () => {
  const f = fixture()
  for (const item of [f.heading, f.panel, f.scene]) {
    item.style.opacity = "0.1"
  }
  assert.ok(
    [f.heading, f.panel, f.scene].every(
      (item) => Number(item.style.opacity) > OPACITY_FLOOR,
    ),
  )
  assert.equal(f.ready(), false)
})

test("opacity on the actual shadow host cannot be skipped", () => {
  const f = fixture()
  f.host.style.opacity = "0"
  assert.ok(
    f.sample().heading[0].ancestry.some((node) => node.shadowHostBoundary),
  )
  assert.equal(f.ready(), false)
})

test("visibility collapse is not a painted heading", () => {
  const f = fixture()
  f.panel.style.visibility = "collapse"
  assert.equal(f.ready(), false)
})

test("display none and hidden ancestor both reject foreground", () => {
  for (const style of [{ display: "none" }, { visibility: "hidden" }]) {
    const f = fixture()
    Object.assign(f.scene.style, style)
    assert.equal(f.ready(), false)
  }
})

test("nonfinite computed opacity is not promoted to ready", () => {
  const f = fixture()
  f.scene.style.opacity = "NaN"
  assert.equal(f.ready(), false)
})

test("detached and zero-size authored headings are rejected", () => {
  const f = fixture()
  f.heading.isConnected = false
  assert.equal(f.ready(), false)
  f.heading.isConnected = true
  f.heading.rect.width = 0
  assert.equal(f.ready(), false)
})

test("a heading entirely outside the viewport is rejected", () => {
  const f = fixture()
  Object.assign(f.heading.rect, { y: 1100, top: 1100, bottom: 1150 })
  assert.equal(f.ready(), false)
})

test("duplicate or missing heading cannot supply an authored match", () => {
  const f = fixture()
  const duplicate = new f.Element("H2", { class: "q-text" }, f.panel)
  duplicate.textContent = f.card.question
  assert.equal(f.ready(), false)
  f.panel.children = []
  assert.equal(f.ready(), false)
})

test("a different question text or native key rejects the checkpoint", () => {
  const f = fixture()
  f.heading.textContent = "Another question"
  assert.equal(f.ready(), false)
  f.heading.textContent = f.card.question
  f.native.attributes["data-question-key"] = "another-card"
  assert.equal(f.ready(), false)
})

test("an unready root or hidden document is not foreground readiness", () => {
  const f = fixture()
  f.root.attributes["data-preview-ready"] = "false"
  assert.equal(f.ready(), false)
  f.root.attributes["data-preview-ready"] = "true"
  f.root.ownerDocument.visibilityState = "hidden"
  assert.equal(f.ready(), false)
})

test("native engine or theme substitution is rejected", () => {
  const f = fixture()
  f.wrapper.attributes["data-preview-engine"] = "razzia-native-stage"
  assert.equal(f.ready(), false)
  f.wrapper.attributes["data-preview-engine"] = f.expected.engine
  f.wrapper.attributes["data-preview-theme"] = "unrelated-theme"
  assert.equal(f.ready(), false)
})

test("a duplicate native stage cannot provide the key", () => {
  const f = fixture()
  const duplicate = new f.Element(
    "DIV",
    { "data-testid": "tadazz-stage", "data-question-key": f.card.key },
    f.root,
  )
  assert.equal(f.root.contains(duplicate), true)
  assert.equal(f.ready(), false)
})

test("an initially unmounted native surface can paint within the same authored checkpoint", () => {
  for (const phase of ["question", "voting"]) {
    const f = fixture({ phase })
    f.root.attributes["data-preview-phase"] = "question"
    f.root.children = []
    const initial = f.sample()
    assert.equal(initial.nativeCount, 0)
    assert.equal(initial.nativeQuestionKey, null)
    f.root.children = [f.native]
    f.root.attributes["data-preview-phase"] = phase
    const current = f.sample()
    assert.equal(firstQuestionIsPresented(initial, current, f.expected), true)
    current.chapter = "2"
    assert.equal(firstQuestionIsPresented(initial, current, f.expected), false)
    current.chapter = initial.chapter
    current.nativeQuestionKey = "another-card"
    assert.equal(firstQuestionIsPresented(initial, current, f.expected), false)
  }
})

test("a conflicting or ambiguous initial native identity cannot be replaced", () => {
  const f = fixture()

  for (const [nativeCount, nativeQuestionKey] of [
    [1, "another-card"],
    [1, null],
    [2, f.card.key],
    [0, f.card.key],
    [0, undefined],
    [false, null],
  ]) {
    const initial = { ...f.initial, nativeCount, nativeQuestionKey }
    assert.equal(
      firstQuestionIsPresented(initial, f.sample(), f.expected),
      false,
    )
  }
})

test("same-card question-to-voting is allowed only within its original chapter", () => {
  const f = fixture({ phase: "voting" })
  const reading = { ...f.initial, phase: "question" }
  assert.equal(firstQuestionIsPresented(reading, f.sample(), f.expected), true)
  f.root.attributes["data-preview-chapter-index"] = "2"
  assert.equal(firstQuestionIsPresented(reading, f.sample(), f.expected), false)
})

test("reverse phase or unrelated result phase is rejected", () => {
  const f = fixture({ phase: "voting" })
  f.root.attributes["data-preview-phase"] = "question"
  assert.equal(f.ready(), false)
  f.root.attributes["data-preview-phase"] = "results"
  assert.equal(f.ready(), false)
})

test("voting derives the actual answer count instead of a fixed four", () => {
  const f = fixture({ phase: "voting", answers: 2 })
  assert.equal(f.ready(), true)
  f.cards[1].attributes["data-v4-choice"] = "0"
  assert.equal(f.ready(), false)
})

test("missing or unpainted answer card rejects voting readiness", () => {
  const f = fixture({ phase: "voting" })
  f.cards[3].style.opacity = "0"
  assert.equal(f.ready(), false)
  f.scene.children = f.scene.children.filter((item) => item !== f.cards[3])
  assert.equal(f.ready(), false)
})

test("one countdown frame containing one digits element qualifies the actual timer shape", () => {
  const f = fixture({ phase: "voting" })
  const sample = f.sample()
  assert.equal(sample.timerFrames.length, 1)
  assert.equal(sample.timerDigits.length, 1)
  assert.equal(sample.timerDigitsOwnedByFrame, true)
  assert.equal(f.ready(), true)
})

test("missing digits or both timer elements absent reject timed voting", () => {
  const f = fixture({ phase: "voting" })
  f.frame.children = []
  assert.equal(f.ready(), false)
  f.scene.children = f.scene.children.filter((item) => item !== f.frame)
  assert.equal(f.ready(), false)
})

test("duplicate countdown frame or digits reject timed voting", () => {
  const f = fixture({ phase: "voting" })
  const duplicate = new f.Element(
    "DIV",
    { "data-testid": "tadazz-timer" },
    f.frame,
  )
  duplicate.textContent = "00:20"
  assert.equal(f.ready(), false)
  f.frame.children = [f.digits]
  const duplicateFrame = new f.Element(
    "DIV",
    { "data-v4": "countdown-floater" },
    f.scene,
  )
  assert.equal(f.scene.contains(duplicateFrame), true)
  assert.equal(f.ready(), false)
})

test("digits outside the sole frame do not qualify a timer", () => {
  const f = fixture({ phase: "voting" })
  f.frame.children = []
  f.digits.parentElement = f.scene
  f.scene.children.push(f.digits)
  assert.equal(f.ready(), false)
})

test("unpainted or empty countdown digits reject timed voting", () => {
  const f = fixture({ phase: "voting" })
  f.digits.style.opacity = "0"
  assert.equal(f.ready(), false)
  f.digits.style.opacity = "1"
  f.digits.textContent = ""
  assert.equal(f.ready(), false)
})

test("an authored unlimited voting card does not invent a countdown", () => {
  const f = fixture({ phase: "voting", seconds: 0 })
  assert.equal(f.sample().timerFrames.length, 0)
  assert.equal(f.ready(), true)
})

test("unsupported source identity, revision and question kind are rejected", () => {
  const f = fixture()
  assert.throws(() => authoredPaintExpectation("not-original", f.card, f.theme))
  assert.throws(() =>
    authoredPaintExpectation("great-guessoff", f.card, {
      ...f.theme,
      version: "9.0.0",
    }),
  )
  assert.throws(() =>
    authoredPaintExpectation(
      "great-guessoff",
      { ...f.card, questionType: "estimation" },
      f.theme,
    ),
  )
})

test("family original and classic gallery contracts remain explicit", () => {
  const f = fixture()
  const family = authoredPaintExpectation("family-mixup", f.card, {
    id: "family-mixup",
    version: "1.1.0",
  })
  assert.equal(family.engine, "tadazz-original-stage")
  const school = authoredPaintExpectation("classroom", f.card, {
    id: "school-files",
    version: "1.0.0",
  })
  assert.equal(school.engine, "tadazz-classic-stage")
})

test("School1.1 uses the reviewed original-family native children and exact family/version", () => {
  const f = fixture({ phase: "voting" })
  const card = {
    ...f.card,
    key: "maths",
    question: "What is 8 × 6?",
    timeSeconds: 25,
  }
  const expected = authoredPaintExpectation("classroom", card, {
    id: "school-files",
    version: "1.1.0",
  })
  f.wrapper.attributes["data-preview-theme"] = "school-files"
  f.wrapper.attributes["data-preview-engine"] = "tadazz-original-stage"
  f.native.attributes["data-question-key"] = "maths"
  f.native.attributes["data-original-family"] = "school-files"
  f.native.attributes["data-original-version"] = "1.1.0"
  f.heading.textContent = card.question
  const current = samplePublicPreviewPaint(f.root, expected)
  assert.equal(firstQuestionIsPresented(current, current, expected), true)
  f.native.attributes["data-original-family"] = "family-mixup"
  assert.equal(
    firstQuestionIsPresented(
      current,
      samplePublicPreviewPaint(f.root, expected),
      expected,
    ),
    false,
  )
})

test("expired shared readiness budget throws instead of Playwright timeout-zero unlimited", () => {
  assert.throws(() =>
    remainingFirstQuestionBudget({ deadlineAt: Date.now() - 1 }),
  )
  assert.equal(READINESS_MS, 15000)
})

test("original heading assertion keeps its five-second cap within the shared budget", () => {
  assert.equal(
    remainingFirstQuestionBudget({ deadlineAt: Date.now() + 15000 }, 5000),
    5000,
  )
  const shorter = remainingFirstQuestionBudget(
    { deadlineAt: Date.now() + 2000 },
    5000,
  )
  assert.ok(shorter > 0 && shorter <= 2000)
  assert.throws(() =>
    remainingFirstQuestionBudget({ deadlineAt: Date.now() + 15000 }, 0),
  )
  assert.throws(() =>
    remainingFirstQuestionBudget({ deadlineAt: Date.now() + 15000 }, 20000),
  )
})

test("guard uses the remainder of the original budget and records voting as unproved", async () => {
  const f = fixture()
  const stage = {
    evaluate: (fn, expected) => Promise.resolve(fn(f.root, expected)),
  }
  const observation = await beginFirstQuestionPaint(stage, {
    firstQuestion: f.card,
    theme: f.theme,
    id: "great-guessoff",
  })
  observation.deadlineAt = Date.now() + 12000
  let timeout = null
  const expect = {
    poll: (check, { timeout: observedTimeout }) => {
      timeout = observedTimeout

      return { toBe: async (value) => assert.equal(await check(), value) }
    },
  }
  await requireFirstQuestionPaint(stage, observation, expect)
  assert.ok(timeout > 0 && timeout <= 12000)
  assert.equal(observation.status, "COMPOSED_FOREGROUND_READY")
  assert.equal(observation.votingPaint, "NOT_RUN")
  assert.equal(observation.actualRasterPaintClaim, false)
})

test("failed guard keeps failure metadata and throws without clock or style mutation", async () => {
  const f = fixture()
  const stage = {
    evaluate: (fn, expected) => Promise.resolve(fn(f.root, expected)),
  }
  const observation = await beginFirstQuestionPaint(stage, {
    firstQuestion: f.card,
    theme: f.theme,
    id: "great-guessoff",
  })
  f.scene.style.opacity = "0"
  const expect = {
    poll: (check) => ({
      toBe: async (value) => assert.equal(await check(), value),
    }),
  }
  await assert.rejects(requireFirstQuestionPaint(stage, observation, expect))
  assert.equal(observation.status, "COMPOSED_FOREGROUND_NOT_READY")
  assert.equal(f.scene.style.opacity, "0")
  assert.equal(observation.nativeClockMutated, false)
})

test("deliberate aggregate-opacity bypass is caught by the independent nested-opacity oracle", async () => {
  const source = readFileSync(
    new URL("./public-preview-paint.mjs", import.meta.url),
    "utf8",
  )
  const original = "opacityProduct > expected.opacityFloor"
  assert.equal(source.split(original).length, 2)
  const mutated = source.replace(original, "true")
  const broken = await import(
    `data:text/javascript;base64,${Buffer.from(mutated).toString("base64")}`
  )
  const f = fixture()
  for (const item of [f.heading, f.panel, f.scene]) {
    item.style.opacity = "0.1"
  }
  const sample = broken.samplePublicPreviewPaint(f.root, f.expected)
  assert.throws(() =>
    assert.equal(
      broken.firstQuestionIsPresented(f.initial, sample, f.expected),
      false,
    ),
  )
  assert.equal(f.ready(), false)
})

const classicCoverQuestions = Object.freeze({
  "perfect-pair": "Which of these adorable children is our chosson?",
  "birthday-spotlight":
    "Which of these children grew up to become our birthday star?",
  "through-the-years": "In which year did our family's story begin?",
  "the-big-12": "Which of these adorable little girls is our Bas Mitzvah girl?",
  "number-quest": "What is 7 × 8?",
})

function classicCoverFixture(id, phase = "voting") {
  const f = fixture({ phase })
  const card = {
    ...f.card,
    key: "question-1",
    kind: "quiz",
    question: classicCoverQuestions[id],
  }
  const expected = authoredPaintExpectation(id, card, {
    id,
    version: "1.1.0",
  })
  f.wrapper.attributes["data-preview-theme"] = id
  f.native.attributes["data-question-key"] = card.key
  f.heading.textContent = card.question
  const initial = samplePublicPreviewPaint(f.root, expected)
  const sample = () => samplePublicPreviewPaint(f.root, expected)
  const ready = () => firstQuestionIsPresented(initial, sample(), expected)

  return { ...f, card, expected, initial, sample, ready }
}

for (const id of Object.keys(classicCoverQuestions)) {
  test(`${id} 1.1 retains the exact classic authored reading and voting contract`, () => {
    for (const phase of ["question", "voting"]) {
      const f = classicCoverFixture(id, phase)
      const current = f.sample()
      assert.equal(f.expected.engine, "tadazz-classic-stage")
      assert.equal(f.expected.originalFamily, null)
      assert.equal(f.expected.themeId, id)
      assert.equal(f.expected.themeVersion, "1.1.0")
      assert.equal(current.nativeFamily, null)
      assert.equal(current.nativeVersion, null)
      assert.equal(current.heading[0].text, classicCoverQuestions[id])
      assert.equal(f.ready(), true)
      assert.equal(current.choices.length, phase === "voting" ? 4 : 0)
      assert.equal(current.timerDigitsOwnedByFrame, phase === "voting")
    }
  })
}

test("classic cover revision admission preserves legacy and rejects unreviewed versions", () => {
  const f = fixture()

  for (const id of Object.keys(classicCoverQuestions)) {
    const legacy = authoredPaintExpectation(id, f.card, {
      id,
      version: "1.0.0",
    })
    assert.equal(legacy.engine, "tadazz-classic-stage")
    assert.equal(legacy.originalFamily, null)

    for (const version of ["0.9.0", "1.1.1", "1.2.0", "2.0.0", "1.1.0 "]) {
      assert.throws(
        () => authoredPaintExpectation(id, f.card, { id, version }),
        /Public theme revision has no reviewed native paint contract/u,
      )
    }
  }

  for (const [id, themeId] of [
    ["great-guessoff", "tadazz-classic"],
    ["story", "story-builder"],
    ["time-travellers", "time-travellers"],
    ["around-the-world", "around-the-world"],
  ]) {
    assert.throws(
      () =>
        authoredPaintExpectation(id, f.card, {
          id: themeId,
          version: "1.1.0",
        }),
      /Public theme revision has no reviewed native paint contract/u,
    )
  }
})

test("all five classic cover revisions keep composed paint, identity, answer and timer guards", () => {
  const faults = [
    (f) => {
      f.heading.textContent = "A different authored question"
    },
    (f) => {
      f.panel.children = []
    },
    (f) => {
      f.host.style.opacity = "0"
    },
    (f) => {
      for (const element of [f.heading, f.panel, f.scene]) {
        element.style.opacity = "0.1"
      }
    },
    (f) => {
      f.cards[3].style.opacity = "0"
    },
    (f) => {
      f.scene.children = f.scene.children.filter((item) => item !== f.cards[3])
    },
    (f) => {
      f.frame.children = []
    },
    (f) => {
      f.frame.children = []
      f.digits.parentElement = f.scene
      f.scene.children.push(f.digits)
    },
    (f) => {
      f.wrapper.attributes["data-preview-engine"] = "tadazz-original-stage"
      f.native.attributes["data-original-family"] = f.expected.themeId
      f.native.attributes["data-original-version"] = "1.1.0"
    },
  ]

  for (const id of Object.keys(classicCoverQuestions)) {
    for (const fault of faults) {
      const f = classicCoverFixture(id)
      assert.equal(f.ready(), true)
      fault(f)
      assert.equal(f.ready(), false)
    }
  }
})

test("a deliberate cover-version equality bypass is rejected by the unknown-version control", async () => {
  const source = readFileSync(
    new URL("./public-preview-paint.mjs", import.meta.url),
    "utf8",
  )
  const original = "theme.version === classicCoverRevisions[id]"
  assert.equal(source.split(original).length, 2)
  const mutated = source.replace(original, "true")
  const broken = await import(
    `data:text/javascript;base64,${Buffer.from(mutated).toString("base64")}`
  )
  const f = fixture()

  for (const id of Object.keys(classicCoverQuestions)) {
    const unknown = { id, version: "9.0.0" }
    assert.throws(() =>
      assert.throws(
        () => broken.authoredPaintExpectation(id, f.card, unknown),
        /Public theme revision has no reviewed native paint contract/u,
      ),
    )
    assert.throws(
      () => authoredPaintExpectation(id, f.card, unknown),
      /Public theme revision has no reviewed native paint contract/u,
    )
  }
})

test("native first questions require the published version, key, copy, choices and time", () => {
  for (const [id, themeId, version, key, question] of [
    [
      "story",
      "story-builder",
      "1.2.0",
      "hero",
      "Our story needs a hero. Who will it be?",
    ],
    [
      "number-quest",
      "number-quest",
      "1.1.1",
      "number-quest-addition",
      "What is 48 + 27?",
    ],
    [
      "time-travellers",
      "time-travellers",
      "1.1.0",
      "movable-type",
      "Who developed a movable-type printing press in 15th-century Europe?",
    ],
    [
      "around-the-world",
      "around-the-world",
      "1.2.0",
      "continent",
      "On which continent is Kenya?",
    ],
  ]) {
    const card = {
      ...fixture().card,
      key,
      question,
      timeSeconds: 25,
      answers: [1, 2, 3, 4],
    }
    const theme = { id: themeId, version }
    assert.equal(authoredPaintExpectation(id, card, theme).cardKey, key)
    for (const change of [
      { key: "other" },
      { question: "other" },
      { answers: [1] },
      { timeSeconds: 20 },
    ]) {
      assert.throws(
        () => authoredPaintExpectation(id, { ...card, ...change }, theme),
        /no reviewed native paint contract/u,
      )
    }
  }
})
