import { describe, expect, it } from "vitest"
import {
  createDefaultQuizExtrasV2,
  createDefaultShowTheme,
  savedThemeScope,
  themeElementStyleSchema,
} from "@razzia/extensions/core"
import {
  applyStudioElementStyle,
  removeStudioAnswer,
  setStudioElementValue,
  studioElementField,
  studioElementStyle,
} from "./studio-element-model"
import {
  createStudioHistory,
  isStudioSnapshot,
  moveStudioHistory,
  recordStudioEdit,
  type StudioSnapshot,
} from "./studio-snapshot"
import { elementStyleCss } from "../../../../../../../extensions/src/presentation/show-themes/element-style"

const q1 = "00000000-0000-4000-8000-000000000001"
const q2 = "00000000-0000-4000-8000-000000000002"
const sceneId = "00000000-0000-4000-8000-000000000003"
function fixture(): StudioSnapshot {
  const extras = createDefaultQuizExtrasV2(
    "studio-review-test",
    [q1, q2],
    "0".repeat(64),
  )
  extras.defaults.showTheme = createDefaultShowTheme()

  return {
    values: {
      subject: "Review",
      gameMode: "quiz",
      questions: ["One", "Two"].map((question) => ({
        type: "single",
        question,
        answers: ["A", "B"],
        solutions: [0],
        time: 20,
        cooldown: 2,
      })),
    },
    questionIds: [q1, q2],
    extras,
    selectedTimelineId: extras.timeline[0].id,
    currentIndex: 0,
  }
}

describe("authored Studio element transactions", () => {
  it("creates omitted text on imported animation and transition cards", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    const { scenes, timeline } = snapshot.extras
    snapshot.selectedTimelineId = sceneId
    const base = { id: sceneId, advance: "auto" as const, durationMs: 3000 }
    scenes[sceneId] = { ...base, kind: "animation", preset: "spotlight" }
    timeline.push({ id: sceneId, sceneId, kind: "animation" })
    expect(studioElementField(snapshot, "subtitle")).toMatchObject({
      value: "",
      maxLength: 200,
    })
    expect(setStudioElementValue(snapshot, "title", "Intro")).toBe(true)
    expect(setStudioElementValue(snapshot, "subtitle", "סבב ראשון")).toBe(true)
    expect(scenes[sceneId]).toMatchObject({
      title: "Intro",
      subtitle: "סבב ראשון",
    })
    expect(setStudioElementValue(snapshot, "subtitle", "x".repeat(201))).toBe(
      false,
    )
    scenes[sceneId] = { ...base, kind: "transition" }
    timeline.pop()
    timeline.push({ id: sceneId, sceneId, kind: "transition" })
    expect(setStudioElementValue(snapshot, "subtitle", "Between rounds")).toBe(
      true,
    )
    expect(scenes[sceneId]).toMatchObject({ description: "Between rounds" })
    expect(scenes[sceneId]).not.toHaveProperty("subtitle")
    expect(isStudioSnapshot(snapshot)).toBe(true)
  })
  it("updates the configured duration and restores it through shared undo/redo", () => {
    const before = fixture(),
      after = structuredClone(before)
    expect(setStudioElementValue(after, "timer", "30")).toBe(true)
    expect(after.values.questions.map((question) => question.time)).toEqual([
      30, 20,
    ])
    expect(isStudioSnapshot(after)).toBe(true)
    const history = recordStudioEdit(createStudioHistory(), before, after)
    const undo = moveStudioHistory(history, after, "undo")!
    expect(undo.snapshot.values.questions[0].time).toBe(20)
    expect(
      moveStudioHistory(undo.history, undo.snapshot, "redo")!.snapshot.values
        .questions[0].time,
    ).toBe(30)
  })
  it.each(["", "abc", "-1", "4", "5.5", "3601", "Infinity"])(
    "rejects invalid timer input %s without changing the draft",
    (value) => {
      const snapshot = fixture(),
        before = structuredClone(snapshot)
      expect(setStudioElementValue(snapshot, "timer", value)).toBe(false)
      expect(snapshot).toEqual(before)
    },
  )
  it("addresses authored answers and keeps calculated results read-only", () => {
    const snapshot = fixture()
    expect(setStudioElementValue(snapshot, "answer:1", "שלום")).toBe(true)
    expect(snapshot.values.questions[0].answers).toEqual(["A", "שלום"])
    expect(studioElementField(snapshot, "results")).toBe(null)
    expect(setStudioElementValue(snapshot, "leaderboard", "1000")).toBe(false)
  })
  it("validates the independent countdown range", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    snapshot.extras.scenes[sceneId] = {
      id: sceneId,
      kind: "countdown",
      durationSeconds: 10,
      advance: "auto",
    }
    snapshot.extras.timeline.push({ id: sceneId, sceneId, kind: "countdown" })
    snapshot.selectedTimelineId = sceneId
    expect(setStudioElementValue(snapshot, "timer", "120")).toBe(true)
    expect(setStudioElementValue(snapshot, "timer", "121")).toBe(false)
    expect(snapshot.extras.scenes[sceneId].durationSeconds).toBe(120)
    expect(snapshot.values.questions[0].time).toBe(20)
  })
  it("keeps local style and show style scopes independent and resets only the chosen element", () => {
    const snapshot = fixture()
    applyStudioElementStyle(snapshot, {
      id: "title",
      patch: { color: "#654321" },
      scope: "game",
    })
    applyStudioElementStyle(snapshot, {
      id: "title",
      patch: { color: "#123456", fontSize: 48, offsetX: 7 },
      scope: "card",
    })
    applyStudioElementStyle(snapshot, {
      id: "timer",
      patch: { color: "#ffffff" },
      scope: "card",
    })
    expect(studioElementStyle(snapshot, "title").color).toBe("#123456")
    applyStudioElementStyle(snapshot, {
      id: "title",
      patch: null,
      scope: "card",
    })
    expect(studioElementStyle(snapshot, "title")).toMatchObject({
      color: "#654321",
      offsetX: 7,
    })
    expect(studioElementStyle(snapshot, "timer").color).toBe("#ffffff")
    snapshot.selectedTimelineId =
      snapshot.extras.schemaVersion === 2
        ? snapshot.extras.timeline[1].id
        : null
    expect(studioElementStyle(snapshot, "timer").color).toBeUndefined()
  })
  it("limits alternate-theme game styling without changing the primary theme", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    const base = structuredClone(snapshot.extras.defaults.showTheme)
    const family = { id: "family-mixup", version: "1.1.0" }
    snapshot.extras.timeline[1].themeAssignment = { round: family }
    snapshot.selectedTimelineId = snapshot.extras.timeline[1].id
    applyStudioElementStyle(snapshot, {
      id: "timer",
      patch: { color: "#123456" },
      scope: "game",
    })
    expect(snapshot.extras.defaults.showTheme).toEqual(base)
    expect(studioElementStyle(snapshot, "timer").color).toBe("#123456")
    snapshot.selectedTimelineId = snapshot.extras.timeline[0].id
    expect(studioElementStyle(snapshot, "timer").color).toBeUndefined()
  })

  it("preserves local styles when switching themes and returning", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    const initial = createDefaultShowTheme()
    applyStudioElementStyle(snapshot, {
      id: "timer",
      patch: { color: "#112233" },
      scope: "card",
    })
    snapshot.extras.defaults.showTheme = {
      id: "royal-quiz",
      version: "1.1.0",
      overrides: {},
    }
    applyStudioElementStyle(snapshot, {
      id: "timer",
      patch: { color: "#445566" },
      scope: "card",
    })
    expect(
      savedThemeScope(snapshot.extras.perQuestion[q1].themeOverrides, initial)
        .elements?.timer.color,
    ).toBe("#112233")
  })
  it("applies to an explicit screen selection without touching others", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    applyStudioElementStyle(snapshot, {
      id: "timer",
      patch: { opacity: 0.5 },
      scope: "selected",
      selectedIds: [snapshot.extras.timeline[1].id],
    })
    expect(snapshot.extras.perQuestion[q1]?.themeOverrides).toBeUndefined()
    expect(
      snapshot.extras.perQuestion[q2]?.themeOverrides?.overrides.elements?.timer
        .opacity,
    ).toBe(0.5)
  })
  it("rejects raw CSS and selector injection at the render boundary", () => {
    expect(
      themeElementStyleSchema.safeParse({ color: "url(https://bad.example)" })
        .success,
    ).toBe(false)
    expect(
      themeElementStyleSchema.safeParse({ position: "fixed" }).success,
    ).toBe(false)
    expect(elementStyleCss('unsafe"]', { title: { color: "#ffffff" } })).toBe(
      "",
    )
    expect(
      elementStyleCss("safe", { 'title"]body': { color: "#ffffff" } }),
    ).toBe("")
    expect(elementStyleCss("safe", { timer: { color: "#112233" } })).toContain(
      '[data-studio-theme-scope="safe"] [data-studio-element="timer"]',
    )
  })
})

describe("single-editor indexed answer removal", () => {
  it("deletes precisely the requested answer and remaps local visuals, active and archived styles and solution indices", () => {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    const [q] = snapshot.values.questions
    q.answers = ["A", "B", "C", "D"]
    q.solutions = [2]
    snapshot.extras.perQuestion[q1] = {
      answerVisuals: [
        { answerIndex: 1, display: "both", url: "/media/b.png", alt: "B" },
        { answerIndex: 2, display: "image", url: "/media/c.png", alt: "C" },
      ],
    }
    const initial = createDefaultShowTheme()
    applyStudioElementStyle(snapshot, {
      id: "answer:2",
      patch: { color: "#112233", offsetX: 6 },
      scope: "card",
    })
    snapshot.extras.defaults.showTheme = {
      id: "royal-quiz",
      version: "1.1.0",
      overrides: {},
    }
    applyStudioElementStyle(snapshot, {
      id: "answer:1",
      patch: { color: "#123456" },
      scope: "card",
    })
    applyStudioElementStyle(snapshot, {
      id: "answer:2",
      patch: { color: "#445566" },
      scope: "card",
    })
    applyStudioElementStyle(snapshot, {
      id: "answer-badge:3",
      patch: { color: "#abcdef" },
      scope: "card",
    })
    const before = structuredClone(snapshot)
    expect(removeStudioAnswer(snapshot, 1)).toBe(true)
    expect(q.answers).toEqual(["A", "C", "D"])
    expect(q.solutions).toEqual([1])
    expect(snapshot.extras.perQuestion[q1].answerVisuals).toEqual([
      { answerIndex: 1, display: "image", url: "/media/c.png", alt: "C" },
    ])
    expect(studioElementStyle(snapshot, "answer:1").color).toBe("#445566")
    expect(studioElementStyle(snapshot, "answer-badge:2").color).toBe("#abcdef")
    expect(
      savedThemeScope(snapshot.extras.perQuestion[q1].themeOverrides, initial)
        .elements?.["answer:1"],
    ).toEqual({ color: "#112233", offsetX: 6 })
    expect(snapshot.values.questions[1].answers).toEqual(["A", "B"])
    expect(isStudioSnapshot(snapshot)).toBe(true)
    const history = recordStudioEdit(createStudioHistory(), before, snapshot)
    const undone = moveStudioHistory(history, snapshot, "undo")!
    expect(undone.snapshot.values.questions[0].answers).toEqual([
      "A",
      "B",
      "C",
      "D",
    ])
    expect(
      moveStudioHistory(undone.history, undone.snapshot, "redo")!.snapshot
        .values.questions[0].answers,
    ).toEqual(["A", "C", "D"])
  })
  it("does not silently select a different correct answer after deletion", () => {
    const snapshot = fixture()
    snapshot.values.questions[0].answers = ["A", "B", "C"]
    snapshot.values.questions[0].solutions = [1]
    expect(removeStudioAnswer(snapshot, 1)).toBe(true)
    expect(snapshot.values.questions[0].solutions).toEqual([])
  })
  it("protects minimum answer count and invalid indices and preserves survey behavior", () => {
    const snapshot = fixture()
    const before = structuredClone(snapshot)
    expect(removeStudioAnswer(snapshot, 0)).toBe(false)
    expect(snapshot).toEqual(before)
    snapshot.values.questions[0].answers = ["A", "B", "C"]
    snapshot.values.questions[0].playMode = "survey"
    expect(removeStudioAnswer(snapshot, 8)).toBe(false)
    expect(removeStudioAnswer(snapshot, 1)).toBe(true)
    expect(snapshot.values.questions[0].solutions).toEqual([])
  })
})

describe("theme-declared dynamic elements", () => {
  function family() {
    const snapshot = fixture()

    if (snapshot.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    snapshot.extras.defaults.showTheme = {
      id: "family-mixup",
      version: "1.1.0",
      overrides: {},
    }

    return snapshot
  }
  const id = "theme:family-emblem"
  it("applies image, effect, geometry and visibility as scoped undoable transactions", () => {
    const before = family()
    const after = structuredClone(before)
    applyStudioElementStyle(after, {
      id,
      patch: {
        imageUrl: "/media/new.png",
        effect: "float",
        rotation: 15,
        hidden: true,
      },
      scope: "game",
    })
    applyStudioElementStyle(after, {
      id,
      patch: { hidden: false, effect: "fade" },
      scope: "card",
    })
    expect(isStudioSnapshot(after)).toBe(true)
    expect(studioElementStyle(after, id)).toMatchObject({
      imageUrl: "/media/new.png",
      effect: "fade",
      rotation: 15,
      hidden: false,
    })
    const history = recordStudioEdit(createStudioHistory(), before, after)
    const undo = moveStudioHistory(history, after, "undo")!
    expect(studioElementStyle(undo.snapshot, id)).toEqual({})
    expect(
      studioElementStyle(
        moveStudioHistory(undo.history, undo.snapshot, "redo")!.snapshot,
        id,
      ).effect,
    ).toBe("fade")
    applyStudioElementStyle(after, { id, patch: null, scope: "card" })
    expect(studioElementStyle(after, id)).toMatchObject({
      effect: "float",
      hidden: true,
    })
    applyStudioElementStyle(after, { id, patch: null, scope: "game" })
    expect(studioElementStyle(after, id)).toEqual({})
  })
  it("keeps protected and undeclared values unchanged", () => {
    const after = family()
    const before = structuredClone(after)
    applyStudioElementStyle(after, {
      id,
      patch: { color: "#123456" },
      scope: "game",
    })
    applyStudioElementStyle(after, {
      id: "theme:unknown",
      patch: { effect: "float" },
      scope: "card",
    })
    applyStudioElementStyle(after, {
      id,
      patch: { imageUrl: "javascript:alert(1)" },
      scope: "card",
    })
    expect(after).toEqual(before)
  })
  it("supports screen type and explicit selection without modifying unrelated scope", () => {
    const after = family()

    if (after.extras.schemaVersion !== 2) {
      throw Error("fixture")
    }

    applyStudioElementStyle(after, {
      id,
      patch: { opacity: 0.6 },
      scope: "selected",
      selectedIds: [after.extras.timeline[1].id],
    })
    expect(studioElementStyle(after, id)).toEqual({})
    after.selectedTimelineId = after.extras.timeline[1].id
    expect(studioElementStyle(after, id).opacity).toBe(0.6)
    applyStudioElementStyle(after, {
      id,
      patch: { rotation: 20 },
      scope: "type",
    })
    expect(studioElementStyle(after, id).rotation).toBe(20)
    after.selectedTimelineId = after.extras.timeline[0].id
    expect(studioElementStyle(after, id)).toEqual({ rotation: 20 })
  })
})
