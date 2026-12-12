import { describe, expect, it } from "vitest"
import {
  createDefaultQuizExtrasV2,
  quizExtrasV2Schema,
} from "../studio-timeline-schema"
import { createDefaultShowTheme } from "./selection"
import {
  resolveSequenceTheme,
  resolveSequenceAppearance,
  validateThemeSequence,
  sequenceAppearanceReferences,
} from "./sequence"
import { createShowThemeRegistry, showThemeRegistry } from "./registry"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../show-authoring-convert"
import { exportTadaShowWorkbook, parseTadaShowWorkbook } from "../show-workbook"
import { StudioShowCoordinator } from "../../server/game/studio-show-coordinator"
import { ExtensionGameSession } from "../../server/game/session"
import { resolveShowTheme } from "./resolve"

const classic = createDefaultShowTheme()
const family = { id: "family-mixup", version: "1.1.0" }
const royal = { id: "royal-quiz", version: "1.1.0" }

function fixture() {
  const quizz = {
    gameMode: "quiz" as const,
    subject: "Mixed-theme game",
    questions: Array.from({ length: 5 }, (_, i) => ({
      type: "single" as const,
      question: `Question ${i + 1}`,
      answers: ["One", "Two"],
      solutions: [0],
      time: 20,
      cooldown: 3,
    })),
  }
  const extras = createDefaultQuizExtrasV2(
    "theme-sequence",
    quizz.questions.map(() => crypto.randomUUID()),
    "0".repeat(64),
  )
  extras.defaults.showTheme = classic
  extras.timeline[1].themeAssignment = { round: family }
  extras.timeline[2].themeAssignment = { card: royal }
  extras.timeline[4].themeAssignment = { round: "default" }

  return { quizz, extras }
}

describe("universal theme sequences", () => {
  it("inherits a round, applies a single-screen override, resets, and seeks backwards", () => {
    const { extras } = fixture()
    const at = (i: number) =>
      resolveSequenceTheme(extras.defaults, extras.timeline, i)?.id
    expect([-1, 0, 1, 2, 3, 4, 1].map(at)).toEqual([
      classic.id,
      classic.id,
      family.id,
      royal.id,
      family.id,
      classic.id,
      family.id,
    ])
    expect(
      validateThemeSequence(
        extras.defaults,
        extras.timeline,
        showThemeRegistry,
      ),
    ).toEqual([])
    expect(resolveSequenceTheme(extras.defaults, extras.timeline, 4)).toEqual(
      classic,
    )
  })

  it("projects the effective theme to both roles without mutating the saved game", () => {
    const { extras } = fixture()
    const before = structuredClone(extras)
    const session = new ExtensionGameSession("theme-sequence", extras)
    const at = (role: "manager" | "player") => {
      const selection = session.getStateSnapshot(role, []).extras.defaults as {
        showTheme: typeof classic
      }

      return resolveShowTheme({ selection: selection.showTheme, role })
        .definition.id
    }
    expect(at("manager")).toBe(classic.id)
    for (const index of [1, 2, 3, 4, 1]) {
      session.onQuestionStart(index)
      for (const role of ["manager", "player"] as const) {
        expect(at(role)).toBe(
          [classic.id, family.id, royal.id, family.id, classic.id][index],
        )
      }
    }
    expect(extras).toEqual(before)
  })

  it("switches real coordinator scenes and preserves cumulative leaderboard data", () => {
    const { extras } = fixture()
    const sceneId = crypto.randomUUID()
    const leaderboardId = crypto.randomUUID()
    extras.scenes[sceneId] = {
      id: sceneId,
      kind: "transition",
      title: "Family round",
      durationMs: 2000,
      advance: "manual",
    }
    extras.scenes[leaderboardId] = {
      id: leaderboardId,
      kind: "leaderboard",
      title: "Points",
      durationMs: 2000,
      advance: "manual",
    }
    delete extras.timeline[1].themeAssignment
    extras.timeline.splice(1, 0, {
      id: crypto.randomUUID(),
      kind: "transition",
      sceneId,
      themeAssignment: { round: family },
    })
    extras.timeline.splice(5, 0, {
      id: crypto.randomUUID(),
      kind: "leaderboard",
      sceneId: leaderboardId,
    })
    const session = new ExtensionGameSession("theme-sequence", extras)
    const scores = [
      { displayName: "Player one", points: 350 },
      { displayName: "Player two", points: 200 },
    ]
    const coordinator = new StudioShowCoordinator({
      timeline: extras.timeline,
      scenes: extras.scenes,
      defaults: extras.defaults,
      questionIds: extras.questionIds,
      callbacks: {
        onStartQuestion: (index) => session.onQuestionStart(index),
        onFinish: () => undefined,
        onBroadcastState: () => undefined,
      },
    })
    session.setShowCoordinator(coordinator)
    session.setDelegate({ getLeaderboard: () => scores })
    const at = (role: "manager" | "player") =>
      session.getStateSnapshot(role, []).extras
    coordinator.start()
    expect(at("manager").defaults).toMatchObject({ showTheme: classic })
    expect(coordinator.jumpToStep(1, 0, () => undefined)).toBe(true)
    expect(at("player").defaults).toMatchObject({ showTheme: family })
    expect(coordinator.advanceScene()).toBe(true)
    expect(at("manager").defaults).toMatchObject({ showTheme: family })
    expect(coordinator.jumpToStep(5, 2, () => undefined)).toBe(true)
    expect(at("manager").activeSceneData).toMatchObject({
      leaderboard: {
        entries: scores.map((entry, index) => ({ ...entry, rank: index + 1 })),
      },
    })
    expect(at("player").defaults).toMatchObject({ showTheme: family })
    expect(coordinator.jumpToStep(6, 5, () => undefined)).toBe(true)
    expect(at("manager").defaults).toMatchObject({ showTheme: classic })
    expect(coordinator.jumpToStep(2, 6, () => undefined)).toBe(true)
    expect(at("player").defaults).toMatchObject({ showTheme: family })
  })

  it("round trips native, friendly JSON and XLSX assignments", () => {
    const { quizz, extras } = fixture()
    const wanted = extras.timeline.map((card) => card.themeAssignment)
    expect(
      quizExtrasV2Schema
        .parse(extras)
        .timeline.map((card) => card.themeAssignment),
    ).toEqual(wanted)
    const show = nativeBundleToAuthoredShow({ quizz, extras })
    expect(show.cards.map((card) => card.themeAssignment)).toEqual(wanted)
    for (const source of [
      JSON.parse(JSON.stringify(show)),
      parseTadaShowWorkbook(exportTadaShowWorkbook({ quizz, extras })),
    ]) {
      const result = authoredShowToNativeBundleDraft(source)
      expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
      expect(
        result.bundleDraft?.extras.timeline.map((card) => card.themeAssignment),
      ).toEqual(wanted)
    }
  })

  it("preserves portable future pins, checks the supplied account registry, and never changes the global catalogue", () => {
    const { extras } = fixture()
    const id = "future-installed-theme"
    const future: unknown = JSON.parse(
      JSON.stringify(showThemeRegistry.classic()).replaceAll(
        "tadazz-classic.",
        `${id}.`,
      ),
    )

    if (
      future === null ||
      typeof future !== "object" ||
      Array.isArray(future) ||
      !("version" in future) ||
      typeof future.version !== "string"
    ) {
      throw new Error("Invalid portable future theme fixture")
    }

    const definition = { ...future, id, kind: "declarative" }
    const selection = { id, version: future.version }
    extras.timeline[1].themeAssignment = { round: selection }
    expect(quizExtrasV2Schema.safeParse(extras).success).toBe(true)
    expect(
      validateThemeSequence(
        extras.defaults,
        extras.timeline,
        showThemeRegistry,
      ),
    ).toHaveLength(1)
    const registry = createShowThemeRegistry([definition])
    expect(
      validateThemeSequence(extras.defaults, extras.timeline, registry),
    ).toEqual([])
    expect(
      resolveSequenceTheme(extras.defaults, extras.timeline, 3),
    ).toMatchObject(selection)
    expect(showThemeRegistry.get(id, future.version)).toBeUndefined()
  })

  it("inherits published composition pins and drops them on an explicit plain theme", () => {
    const { quizz, extras } = fixture()
    const pin = {
      workspaceId: "00000000-0000-4000-8000-000000000099",
      documentId: "explicit-composition",
      version: "1.0.0",
      digest: "1".repeat(64),
      rendererBuildSha256: "2".repeat(64),
    }
    extras.defaults.showComposition = pin
    extras.timeline[1].themeAssignment = {
      round: {
        ...family,
        composition: { ...pin, documentId: "family-composition" },
      },
    }
    expect(quizExtrasV2Schema.safeParse(extras).success).toBe(true)
    expect(
      resolveSequenceAppearance(extras.defaults, extras.timeline, 0)
        .composition,
    ).toEqual(pin)
    expect(
      resolveSequenceAppearance(extras.defaults, extras.timeline, 1).composition
        ?.documentId,
    ).toBe("family-composition")
    expect(
      resolveSequenceAppearance(extras.defaults, extras.timeline, 2)
        .composition,
    ).toBeUndefined()
    expect(
      resolveSequenceAppearance(extras.defaults, extras.timeline, 3).composition
        ?.documentId,
    ).toBe("family-composition")
    expect(
      resolveSequenceAppearance(extras.defaults, extras.timeline, 4)
        .composition,
    ).toEqual(pin)
    expect(
      sequenceAppearanceReferences(extras.defaults, extras.timeline),
    ).toHaveLength(3)
    const portable = nativeBundleToAuthoredShow({ quizz, extras })
    const workbook = parseTadaShowWorkbook(
      exportTadaShowWorkbook({ quizz, extras }),
    )
    for (const source of [portable, workbook]) {
      expect(source.defaults?.showComposition).toEqual(pin)
      expect(source.cards[1].themeAssignment).toEqual(
        extras.timeline[1].themeAssignment,
      )
      const restored = authoredShowToNativeBundleDraft(source)
      expect(restored.ok, JSON.stringify(restored.diagnostics)).toBe(true)
      expect(restored.bundleDraft?.extras.defaults.showComposition).toEqual(pin)
      expect(restored.bundleDraft?.extras.timeline[1].themeAssignment).toEqual(
        extras.timeline[1].themeAssignment,
      )
      expect(
        restored.bundleDraft?.extras.defaults.showCompositionScopeAliases,
      ).toBeDefined()
    }
  })
})
